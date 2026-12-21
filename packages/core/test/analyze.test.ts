import { describe, expect, test } from 'bun:test'

import {
  analyzeBlueprint,
  boundedLevenshtein,
  findClosest,
  parseEndpointRaw,
} from '#src/analyze/index.ts'
import { compileBlueprint } from '#src/compile.ts'
import { parseBlueprint } from '#src/dsl/index.ts'
import { applyFix, hasErrors } from '#src/ir/index.ts'
import type {
  BlueprintSpec,
  ResolvedContainerNode,
  ResolvedShapeNode,
  StateKind,
  WireCurve,
} from '#src/ir/index.ts'

describe('levenshtein and endpoint utilities', () => {
  test('computes bounded Levenshtein and finds closest matches', () => {
    expect(boundedLevenshtein('api', 'api', 2)).toBe(0)
    expect(boundedLevenshtein('api', 'app', 2)).toBe(1)
    expect(boundedLevenshtein('abcdef', 'z', 2)).toBe(3)

    const candidates = ['gateway', 'auth', 'database', 'cache']
    expect(findClosest('gatway', candidates)).toBe('gateway')
    expect(findClosest('databas', candidates)).toBe('database')
    expect(findClosest('completely-different', candidates)).toBeUndefined()
  })

  test('parses endpoint raw string with optional along suffix', () => {
    expect(parseEndpointRaw('edge.api.s:0.25')).toEqual({
      base: 'edge.api.s',
      along: 0.25,
      alongText: ':0.25',
    })
    expect(parseEndpointRaw('edge.waf')).toEqual({ base: 'edge.waf' })
  })
})

describe('analyzeBlueprint — scoping, resolution, and diagnostics', () => {
  test('resolves scoped IDs, unique short IDs, ports, and hoisted wires', () => {
    const src = `
layer obs "Observability"
row {
  group edge "Edge" {
    box waf "WAF" [ports=[{ id: "out", side: "e", along: 0.5 }]]
    box gw "GW"
    waf.out -> gw
  }
  box api "API" [layer=obs, detail="Core API", href="https://example.com"]
}
gw -> api.w:0.25 [style=signal]
step "Flow" [focus=[waf, api], wires=[waf->gw, gw->api], layers=[obs]]
`
    const parsed = parseBlueprint(src)
    const analyzed = analyzeBlueprint(parsed.spec, parsed.diagnostics)

    expect(hasErrors(analyzed.diagnostics)).toBe(false)
    expect(analyzed.nodeIndex.has('edge.waf')).toBe(true)
    expect(analyzed.shortIdIndex.get('waf')).toEqual(['edge.waf'])
    expect(analyzed.wires).toHaveLength(2)
    expect(analyzed.wires[0]?.from).toEqual({
      raw: 'waf.out',
      nodeId: 'edge.waf',
      portId: 'out',
      side: 'e',
      along: 0.5,
    })
    expect(analyzed.wires[1]?.to).toEqual({
      raw: 'api.w:0.25',
      nodeId: 'api',
      side: 'w',
      along: 0.25,
    })
    expect(analyzed.steps[0]?.focus).toEqual(['edge.waf', 'api'])
    expect(analyzed.steps[0]?.wires).toEqual(['w1', 'w2'])
  })

  test('reports BP2001 duplicate node id with related first declaration', () => {
    const src = 'row {\n  box api "A"\n  box api "B"\n}'
    const parsed = parseBlueprint(src, 'dup.bp')
    const analyzed = analyzeBlueprint(parsed.spec, parsed.diagnostics)

    const dup = analyzed.diagnostics.find((d) => d.code === 'BP2001')!
    expect(dup).toBeDefined()
    expect(dup.span!.start.line).toBe(3)
    expect(dup.related![0]!.span.start.line).toBe(2)
  })

  test('reports BP2002 ambiguous short ID with working scoped fix', () => {
    const src = [
      'group a { box svc "A" }',
      'group b { box svc "B" }',
      'box client "Client"',
      'client -> svc',
    ].join('\n')
    const parsed = parseBlueprint(src)
    const analyzed = analyzeBlueprint(parsed.spec, parsed.diagnostics)

    const amb = analyzed.diagnostics.find((d) => d.code === 'BP2002')
    expect(amb).toBeDefined()
    expect(amb?.fix?.replacement).toBe('a.svc')
    expect(applyFix(src, amb!.fix!)).toContain('client -> a.svc')
  })

  test('reports BP2003 unknown node and BP2004 unknown port with fixes', () => {
    const src = [
      'box app "App" [ports=[ingress, egress]]',
      'box client "Client"',
      'client -> ap',
      'client -> app.ingres',
    ].join('\n')
    const parsed = parseBlueprint(src)
    const analyzed = analyzeBlueprint(parsed.spec, parsed.diagnostics)

    const unknownNode = analyzed.diagnostics.find(
      (d) => d.code === 'BP2003',
    )
    expect(unknownNode?.hint).toBe("did you mean 'app'?")
    expect(applyFix(src, unknownNode!.fix!)).toContain('client -> app')

    const unknownPort = analyzed.diagnostics.find(
      (d) => d.code === 'BP2004',
    )
    expect(unknownPort?.hint).toBe("did you mean 'ingress'?")
    expect(applyFix(src, unknownPort!.fix!)).toContain(
      'client -> app.ingress',
    )
  })

  test('reports BP2005 unknown layer with Levenshtein fix', () => {
    const src = [
      'layer security "Security"',
      'box api "API" [layer=securty]',
    ].join('\n')
    const parsed = parseBlueprint(src)
    const analyzed = analyzeBlueprint(parsed.spec, parsed.diagnostics)

    const diag = analyzed.diagnostics.find((d) => d.code === 'BP2005')
    expect(diag?.hint).toBe("did you mean 'security'?")
    expect(applyFix(src, diag!.fix!)).toContain('[layer=security]')
  })

  test('detects BP2006 anchor cycles and BP2007 unknown anchor targets', () => {
    const src = [
      'box a "A" [right_of=b]',
      'box b "B" [right_of=c]',
      'box c "C" [right_of=a]',
      'box d "D" [below=missing_box]',
    ].join('\n')
    const parsed = parseBlueprint(src)
    const analyzed = analyzeBlueprint(parsed.spec, parsed.diagnostics)

    const cycle = analyzed.diagnostics.find((d) => d.code === 'BP2006')
    expect(cycle).toBeDefined()
    expect(cycle?.message).toContain('->')

    const unknownAnchor = analyzed.diagnostics.find(
      (d) => d.code === 'BP2007',
    )
    expect(unknownAnchor).toBeDefined()
  })
})

describe('analyzeBlueprint — lint warnings and IR optimization hints', () => {
  test('emits BP3001, BP3002, BP3003, and BP3005 warnings', () => {
    const src = `
layer unused "Unused"
row {
  box a "A"
  box b "B"
  box orphan "Orphan"
  group empty {}
}
a -> b
a -> b
`
    const parsed = parseBlueprint(src)
    const analyzed = analyzeBlueprint(parsed.spec, parsed.diagnostics)

    const codes = analyzed.diagnostics.map((d) => d.code)
    expect(codes).toContain('BP3001')
    expect(codes).toContain('BP3002')
    expect(codes).toContain('BP3003')
    expect(codes).toContain('BP3005')
    expect(hasErrors(analyzed.diagnostics)).toBe(false)
  })

  test('computes staticOnly vs interactive BlueprintAnalysis hints accurately', () => {
    const staticSrc = `
row {
  box a "A" [fill=hatch]
  store b "B"
}
a -> b [accent]
`
    const staticParsed = parseBlueprint(staticSrc)
    const staticRes = analyzeBlueprint(staticParsed.spec)

    expect(staticRes.analysis.staticOnly).toBe(true)
    expect(staticRes.analysis.hasAnimations).toBe(false)
    expect(staticRes.analysis.hasIso).toBe(false)
    expect(staticRes.analysis.usedPatterns).toEqual(['hatch'])
    expect(staticRes.analysis.usedMarkers).toEqual(['arrow-accent'])
    expect(staticRes.analysis.usedShapes).toEqual(['box', 'store'])
    expect(staticRes.analysis.nodeCount).toBe(2)
    expect(staticRes.analysis.wireCount).toBe(1)
    expect(staticRes.analysis.routingComplexity).toBe('trivial')

    const richSrc = `
projection iso
layer net "Network"
stack s [dz=2] {
  plate p1 "P1" [z=0] {
    group g1 "G1" [fill=grid] {
      box n1 "N1" [href="https://a", detail="Info", layer=net]
      box n2 "N2"
      box n3 "N3"
      box n4 "N4"
      box n5 "N5"
      n1 -> n2 [style=signal]
      n2 -> n3
      n3 -> n4
      n4 -> n5
      n1 -> n3
      n2 -> n4
      n3 -> n5
      n1 -> n4
      n2 -> n5
      n1 -> n5
    }
  }
}
note n1 "Entry"
step "One" [focus=[n1], layers=[net]]
`
    const richParsed = parseBlueprint(richSrc)
    const richRes = analyzeBlueprint(richParsed.spec)
    expect(richRes.analysis.staticOnly).toBe(false)
    expect(richRes.analysis.hasAnimations).toBe(true)
    expect(richRes.analysis.hasSignals).toBe(true)
    expect(richRes.analysis.hasIso).toBe(true)
    expect(richRes.analysis.hasSteps).toBe(true)
    expect(richRes.analysis.hasLayers).toBe(true)
    expect(richRes.analysis.hasLinks).toBe(true)
    expect(richRes.analysis.hasDetails).toBe(true)
    expect(richRes.analysis.groupCount).toBe(1)
    expect(richRes.analysis.usedMarkers).toContain('dot')
    expect(richRes.analysis.usedMarkers).toContain('arrow')
    expect(richRes.analysis.routingComplexity).toBe('dense')

    const modParsed = parseBlueprint(
      'row {\n  box a\n  box b\n  box c\n  box d\n  box e\n  box f\n}\na -> b\nb -> c\nc -> d\nd -> e\ne -> f',
    )
    const modRes = analyzeBlueprint(modParsed.spec)
    expect(modRes.analysis.routingComplexity).toBe('moderate')
  })

  test('resolves local scope wires without ambiguity and rewrites anchor targets', () => {
    const src = `
group g1 {
  box x "X1"
  box y "Y1"
  x -> y
}
group g2 {
  box x "X2"
  box y "Y2"
  box mid "Mid" [between=[x, y]]
  x -> mid -> y
}
`
    const parsed = parseBlueprint(src)
    const analyzed = analyzeBlueprint(parsed.spec, parsed.diagnostics)
    expect(hasErrors(analyzed.diagnostics)).toBe(false)
    expect(analyzed.wires[0]?.from.nodeId).toBe('g1.x')
    expect(analyzed.wires[0]?.to.nodeId).toBe('g1.y')
    expect(analyzed.nodeIndex.get('g2.mid')?.anchor?.between).toEqual([
      'g2.x',
      'g2.y',
    ])
  })
})

describe('analyzeBlueprint — Wave A records, packets, sequences & colors', () => {
  test('parses record fields and auto-registers per-field named ports with BP2004 fixes', () => {
    const src = `
row {
  record user "User" ["id: uuid", "email: text", "created_at"]
  record session "Session" [fields=["id: uuid", "user_id: uuid"]]
}
user.id -> session.user_id "1:N"
`
    const parsed = parseBlueprint(src)
    const analyzed = analyzeBlueprint(parsed.spec, parsed.diagnostics)
    expect(hasErrors(analyzed.diagnostics)).toBe(false)

    const user = analyzed.nodeIndex.get('user') as ResolvedShapeNode
    expect(user.parsedFields).toEqual([
      { name: 'id', type: 'uuid' },
      { name: 'email', type: 'text' },
      { name: 'created_at' },
    ])
    expect(user.ports.map((p) => p.id)).toEqual([
      'id',
      'email',
      'created_at',
    ])
    expect(analyzed.wires[0]!.from.portId).toBe('id')
    expect(analyzed.wires[0]!.to.portId).toBe('user_id')

    const badSrc = [
      'record user "User" ["id: uuid", "email: text"]',
      'record session "Session" ["user_id: uuid"]',
      'user.emial -> session.user_id',
    ].join('\n')
    const badParsed = parseBlueprint(badSrc)
    const badAnalyzed = analyzeBlueprint(
      badParsed.spec,
      badParsed.diagnostics,
    )
    const portErr = badAnalyzed.diagnostics.find((d) => d.code === 'BP2004')
    expect(portErr?.hint).toBe("did you mean 'email'?")
    expect(applyFix(badSrc, portErr!.fix!)).toContain(
      'user.email -> session.user_id',
    )
  })

  test('parses packet bitfields and rejects non-positive or malformed bit counts with BP2009', () => {
    const okSrc =
      'packet hdr "ETCHFRM2" ["magic:16", "ver:8", "flags:8", "len:32"]'
    const okParsed = parseBlueprint(okSrc)
    const okAnalyzed = analyzeBlueprint(okParsed.spec, okParsed.diagnostics)
    expect(hasErrors(okAnalyzed.diagnostics)).toBe(false)

    const hdr = okAnalyzed.nodeIndex.get('hdr') as ResolvedShapeNode
    expect(hdr.parsedFields).toEqual([
      { name: 'magic', bits: 16 },
      { name: 'ver', bits: 8 },
      { name: 'flags', bits: 8 },
      { name: 'len', bits: 32 },
    ])

    const badSrc = 'packet bad "Bad" ["a:0", "b:-4", "c:1.5", "missing"]'
    const badParsed = parseBlueprint(badSrc)
    const badAnalyzed = analyzeBlueprint(
      badParsed.spec,
      badParsed.diagnostics,
    )
    const fieldErrs = badAnalyzed.diagnostics.filter(
      (d) => d.code === 'BP2009',
    )
    expect(fieldErrs).toHaveLength(4)
  })

  test('resolves sequence containers, nested frames, chronological wires & participant BP2003 fixes', () => {
    const src = `
sequence frame {
  ui:  participant "UI Tree"
  l1:  participant "L1 Layout" [color=blue]
  rdg: participant "RDG" [accent]

  ui -> l1 "measure()"
  l1 -> l1 "resolve flex"
  alt "dirty" {
    l1 -> rdg "compile pass" [style=signal]
    rdg -> ui "frame ready" [style=dashed]
  } else "cached" {
    l1 -> ui "reuse list" [style=dashed]
  }
  ui -> l1 "next frame"
}
`
    const parsed = parseBlueprint(src)
    const analyzed = analyzeBlueprint(parsed.spec, parsed.diagnostics)
    expect(analyzed.diagnostics).toHaveLength(0)
    expect(analyzed.analysis.hasSequence).toBe(true)
    expect(analyzed.wires.map((w) => w.label)).toEqual([
      'measure()',
      'resolve flex',
      'compile pass',
      'frame ready',
      'reuse list',
      'next frame',
    ])

    const seq = analyzed.nodeIndex.get('frame') as ResolvedContainerNode
    expect(seq.frames).toHaveLength(2)
    expect(seq.frames![0]!.wireIds).toEqual(['w3', 'w4'])
    expect(seq.frames![1]!.wireIds).toEqual(['w5'])

    const typoSrc = [
      'box outside "Outside"',
      'sequence s {',
      '  ui: participant "UI"',
      '  rdg: participant "RDG"',
      '  alt "dirty" {',
      '    ui -> rdgx "compile"',
      '    ui -> outside "leak"',
      '  }',
      '}',
    ].join('\n')
    const typoParsed = parseBlueprint(typoSrc)
    const typoAnalyzed = analyzeBlueprint(
      typoParsed.spec,
      typoParsed.diagnostics,
    )
    const errs = typoAnalyzed.diagnostics.filter((d) => d.code === 'BP2003')
    expect(errs).toHaveLength(2)
    expect(errs[0]!.hint).toBe("did you mean 'rdg'?")
    expect(applyFix(typoSrc, errs[0]!.fix!)).toContain(
      'ui -> rdg "compile"',
    )
  })

  test('normalizes accent/color, validates programmatic colors & themes (BP2008), and computes hints', () => {
    const src = `
theme nord
accent "#C88DA5"
port_labels false
row {
  s: start [color=green]
  box active "Active" [accent]
  region idle "Idle" [color=black]
  e: end [color=red]
}
s -> active "begin" [curve=smooth, color=cyan]
active -> e "done" [curve=smooth, color="#e06c75"]
dim s .. e "Total" [color=yellow]
`
    const parsed = parseBlueprint(src)
    const analyzed = analyzeBlueprint(parsed.spec, parsed.diagnostics)
    expect(analyzed.diagnostics).toHaveLength(0)
    expect(analyzed.theme).toBe('nord')
    expect(analyzed.accent).toBe('#C88DA5')
    expect(analyzed.portLabels).toBe(false)
    expect(analyzed.nodeIndex.get('active')!.color).toBe('accent')
    expect(analyzed.nodeIndex.get('active')!.accent).toBe(true)
    expect(analyzed.analysis.hasSmoothCurves).toBe(true)
    expect(analyzed.analysis.hasSequence).toBe(false)
    expect(analyzed.analysis.usedColors).toEqual([
      'green',
      'accent',
      'black',
      'red',
      'cyan',
      '#e06c75',
      'yellow',
    ])

    const invalidSpec: BlueprintSpec = {
      theme: 'nrod',
      nodes: [
        {
          nodeType: 'shape',
          shape: 'circle',
          id: 'a',
          color: 'purple',
          state: 'done' as StateKind,
        },
        { nodeType: 'shape', shape: 'box', id: 'b', color: 'accent' },
      ],
      wires: [{ from: 'a', to: 'b', curve: 'bezier' as WireCurve }],
    }
    const invalidRes = analyzeBlueprint(invalidSpec)
    const enumErrs = invalidRes.diagnostics.filter(
      (d) => d.code === 'BP2008',
    )
    expect(enumErrs).toHaveLength(4)
    expect(enumErrs[0]!.hint).toContain('nord')
    expect(enumErrs[1]!.hint).toContain('magenta')
    expect(invalidRes.nodeIndex.get('b')!.accent).toBe(true)
  })

  test('compiles Wave A constructs end-to-end through layout and SVG without errors', () => {
    const src = `
sequence pipeline {
  ui: participant "UI" [color=blue]
  rdg: participant "RDG" [accent]
  ui -> rdg "render" [curve=smooth]
  alt "dirty" {
    rdg -> ui "frame" [style=dashed]
  } else "cached" {
    rdg -> ui "reuse" [style=dashed]
  }
}
`
    const result = compileBlueprint(src)
    expect(result.ok).toBe(true)
    expect(result.scene.portLabels).toBe(true)
    expect(result.svg).toContain('<svg')
    expect(result.svg).toContain('data-bp-theme="cosmofi"')
  })
})
