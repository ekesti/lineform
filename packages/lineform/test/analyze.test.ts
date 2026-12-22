import { describe, expect, test } from 'bun:test'

import {
  analyzeLineform,
  boundedLevenshtein,
  findClosest,
  parseEndpointRaw,
  slugifyAxisStop,
} from '#src/analyze'
import { compile } from '#src/compile'
import { parseLineform } from '#src/dsl'
import { applyFix, hasErrors } from '#src/ir'
import type {
  LineformSpec,
  ResolvedContainerNode,
  ResolvedShapeNode,
  StateKind,
  WireCurve,
} from '#src/ir'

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

  test('parses endpoint raw string with # geometric side and optional along suffix', () => {
    expect(parseEndpointRaw('edge.api#s:0.25')).toEqual({
      base: 'edge.api',
      side: 's',
      hasGeom: true,
      along: 0.25,
      alongText: ':0.25',
    })
    expect(parseEndpointRaw('users.id#e')).toEqual({
      base: 'users.id',
      side: 'e',
      hasGeom: true,
    })
    expect(parseEndpointRaw('edge.waf')).toEqual({ base: 'edge.waf' })
  })
})

describe('analyzeLineform — scoping, resolution, and diagnostics', () => {
  test('resolves scoped IDs, unique short IDs, ports, # sides, and hoisted wires', () => {
    const src = `
@layer obs "Observability"
row {
  edge: group "Edge" {
    waf: box "WAF" ports=[{ id="out", side=e, along=0.5 }]
    gw: box "GW"
    waf.out -> gw
  }
  api: box "API" layer=obs detail="Core API" href="https://example.com"
}
gw -> api#w:0.25 style=signal
@step "Flow" focus=[waf, api] wires=[waf->gw, gw->api] layers=[obs]
`
    const parsed = parseLineform(src)
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)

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
      raw: 'api#w:0.25',
      nodeId: 'api',
      side: 'w',
      along: 0.25,
    })
    expect(analyzed.steps[0]?.focus).toEqual(['edge.waf', 'api'])
    expect(analyzed.steps[0]?.wires).toEqual(['w1', 'w2'])
  })

  test('reports LF2001 duplicate node id with related first declaration', () => {
    const src = 'row {\n  api: box "A"\n  api: box "B"\n}'
    const parsed = parseLineform(src, 'dup.lf')
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)

    const dup = analyzed.diagnostics.find((d) => d.code === 'LF2001')!
    expect(dup).toBeDefined()
    expect(dup.span!.start.line).toBe(3)
    expect(dup.related![0]!.span.start.line).toBe(2)
  })

  test('reports LF2002 ambiguous short ID with working scoped fix', () => {
    const src = [
      'a: group { svc: box "A" }',
      'b: group { svc: box "B" }',
      'client: box "Client"',
      'client -> svc',
    ].join('\n')
    const parsed = parseLineform(src)
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)

    const amb = analyzed.diagnostics.find((d) => d.code === 'LF2002')
    expect(amb).toBeDefined()
    expect(amb?.fix?.replacement).toBe('a.svc')
    expect(applyFix(src, amb!.fix!)).toContain('client -> a.svc')
  })

  test('reports LF2003 unknown node and LF2004 unknown port with fixes', () => {
    const src = [
      'app: box "App" ports=[ingress, egress]',
      'client: box "Client"',
      'client -> ap',
      'client -> app.ingres',
    ].join('\n')
    const parsed = parseLineform(src)
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)

    const unknownNode = analyzed.diagnostics.find(
      (d) => d.code === 'LF2003',
    )
    expect(unknownNode?.hint).toBe("did you mean 'app'?")
    expect(applyFix(src, unknownNode!.fix!)).toContain('client -> app')

    const unknownPort = analyzed.diagnostics.find(
      (d) => d.code === 'LF2004',
    )
    expect(unknownPort?.hint).toBe("did you mean 'ingress'?")
    expect(applyFix(src, unknownPort!.fix!)).toContain(
      'client -> app.ingress',
    )
  })

  test('reports LF2005 unknown layer with Levenshtein fix', () => {
    const src = [
      '@layer security "Security"',
      'api: box "API" layer=securty',
    ].join('\n')
    const parsed = parseLineform(src)
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)

    const diag = analyzed.diagnostics.find((d) => d.code === 'LF2005')
    expect(diag?.hint).toBe("did you mean 'security'?")
    expect(applyFix(src, diag!.fix!)).toContain('layer=security')
  })

  test('detects LF2006 anchor cycles and LF2007 unknown anchor targets', () => {
    const src = [
      'a: box "A" right_of=b',
      'b: box "B" right_of=c',
      'c: box "C" right_of=a',
      'd: box "D" below=missing_box',
    ].join('\n')
    const parsed = parseLineform(src)
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)

    const cycle = analyzed.diagnostics.find((d) => d.code === 'LF2006')
    expect(cycle).toBeDefined()
    expect(cycle?.message).toContain('->')

    const unknownAnchor = analyzed.diagnostics.find(
      (d) => d.code === 'LF2007',
    )
    expect(unknownAnchor).toBeDefined()
  })
})

describe('analyzeLineform — lint warnings and IR optimization hints', () => {
  test('emits LF3001, LF3002, LF3003, and LF3005 warnings', () => {
    const src = `
@layer unused "Unused"
row {
  a: box "A"
  b: box "B"
  orphan: box "Orphan"
  empty: group {}
}
a -> b
a -> b
`
    const parsed = parseLineform(src)
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)

    const codes = analyzed.diagnostics.map((d) => d.code)
    expect(codes).toContain('LF3001')
    expect(codes).toContain('LF3002')
    expect(codes).toContain('LF3003')
    expect(codes).toContain('LF3005')
    expect(hasErrors(analyzed.diagnostics)).toBe(false)
  })

  test('computes staticOnly vs interactive LineformAnalysis hints accurately', () => {
    const staticSrc = `
row {
  a: box "A" fill=hatch
  b: store "B"
}
a -> b accent
`
    const staticParsed = parseLineform(staticSrc)
    const staticRes = analyzeLineform(staticParsed.spec)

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
@projection iso
@layer net "Network"
s: stack dz=2 {
  p1: plate "P1" z=0 {
    g1: group "G1" fill=grid {
      n1: box "N1" href="https://a" detail="Info" layer=net
      n2: box "N2"
      n3: box "N3"
      n4: box "N4"
      n5: box "N5"
      n1 -> n2 style=signal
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
@step "One" focus=[n1] layers=[net]
`
    const richParsed = parseLineform(richSrc)
    const richRes = analyzeLineform(richParsed.spec)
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

    const modParsed = parseLineform(
      'row {\n  a: box\n  b: box\n  c: box\n  d: box\n  e: box\n  f: box\n}\na -> b\nb -> c\nc -> d\nd -> e\ne -> f',
    )
    const modRes = analyzeLineform(modParsed.spec)
    expect(modRes.analysis.routingComplexity).toBe('moderate')
  })

  test('resolves local scope wires without ambiguity and rewrites anchor targets', () => {
    const src = `
g1: group {
  x: box "X1"
  y: box "Y1"
  x -> y
}
g2: group {
  x: box "X2"
  y: box "Y2"
  mid: box "Mid" between=[x, y]
  x -> mid -> y
}
`
    const parsed = parseLineform(src)
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)
    expect(hasErrors(analyzed.diagnostics)).toBe(false)
    expect(analyzed.wires[0]?.from.nodeId).toBe('g1.x')
    expect(analyzed.wires[0]?.to.nodeId).toBe('g1.y')
    expect(analyzed.nodeIndex.get('g2.mid')?.anchor?.between).toEqual([
      'g2.x',
      'g2.y',
    ])
  })
})

describe('analyzeLineform — records, packets, sequences & colors', () => {
  test('resolves structured record fields and auto-registers per-field named ports with LF2004 fixes', () => {
    const src = `
row {
  user: record "User" {
    id: "uuid" badge="PK" color=yellow
    email: "text" detail="Verified"
    created_at
  }
  session: record "Session" {
    id: "uuid"
    user_id: "uuid"
  }
}
user.id#e -> session.user_id#w "1:N"
`
    const parsed = parseLineform(src)
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)
    expect(hasErrors(analyzed.diagnostics)).toBe(false)

    const user = analyzed.nodeIndex.get('user') as ResolvedShapeNode
    expect(user.parsedFields).toMatchObject([
      { name: 'id', type: 'uuid', badge: 'PK', color: 'yellow' },
      { name: 'email', type: 'text', detail: 'Verified' },
      { name: 'created_at' },
    ])
    expect(user.ports.map((p) => p.id)).toEqual([
      'id',
      'email',
      'created_at',
    ])
    expect(analyzed.wires[0]!.from).toMatchObject({
      nodeId: 'user',
      portId: 'id',
      side: 'e',
    })
    expect(analyzed.wires[0]!.to).toMatchObject({
      nodeId: 'session',
      portId: 'user_id',
      side: 'w',
    })

    const badSrc = [
      'user: record "User" { id: "uuid"; email: "text" }',
      'session: record "Session" { user_id: "uuid" }',
      'user.emial -> session.user_id',
    ].join('\n')
    const badParsed = parseLineform(badSrc)
    const badAnalyzed = analyzeLineform(
      badParsed.spec,
      badParsed.diagnostics,
    )
    const portErr = badAnalyzed.diagnostics.find((d) => d.code === 'LF2004')
    expect(portErr?.hint).toBe("did you mean 'email'?")
    expect(applyFix(badSrc, portErr!.fix!)).toContain(
      'user.email -> session.user_id',
    )
  })

  test('resolves structured packet bitfields and rejects non-positive or malformed bit counts with LF2009', () => {
    const okSrc = `
hdr: packet "ETCHFRM2" {
  magic: 16 color=blue badge="HDR"
  ver: 8
  flags: 8 color=yellow
  len: 32
}
`
    const okParsed = parseLineform(okSrc)
    const okAnalyzed = analyzeLineform(okParsed.spec, okParsed.diagnostics)
    expect(hasErrors(okAnalyzed.diagnostics)).toBe(false)

    const hdr = okAnalyzed.nodeIndex.get('hdr') as ResolvedShapeNode
    expect(hdr.parsedFields).toMatchObject([
      { name: 'magic', bits: 16, color: 'blue', badge: 'HDR' },
      { name: 'ver', bits: 8 },
      { name: 'flags', bits: 8, color: 'yellow' },
      { name: 'len', bits: 32 },
    ])

    const badSpec: LineformSpec = {
      nodes: [
        {
          nodeType: 'shape',
          shape: 'packet',
          id: 'bad',
          label: 'Bad',
          fields: [
            { name: 'a', bits: 0 },
            { name: 'b', bits: -4 },
            { name: 'c', bits: 1.5 },
            { name: 'missing' },
          ],
        },
      ],
    }
    const badAnalyzed = analyzeLineform(badSpec)
    const fieldErrs = badAnalyzed.diagnostics.filter(
      (d) => d.code === 'LF2009',
    )
    expect(fieldErrs).toHaveLength(4)
  })

  test('resolves sequence containers, structured alt/else branches, chronological wires & participant LF2003 fixes', () => {
    const src = `
frame: sequence {
  ui:  box "UI Tree"
  l1:  box "L1 Layout" color=blue
  rdg: box "RDG" accent

  ui -> l1 "measure()"
  l1 -> l1 "resolve flex"
  alt "dirty" {
    l1 -> rdg "compile pass" style=signal
    rdg --> ui "frame ready"
  } else "cached" {
    l1 --> ui "reuse list"
  }
  ui -> l1 "next frame"
}
`
    const parsed = parseLineform(src)
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)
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
    expect(seq.frames).toHaveLength(1)
    const altFrame = seq.frames![0]!
    expect(altFrame.kind).toBe('alt')
    expect(altFrame.branches).toHaveLength(2)
    expect(altFrame.branches![0]!.wireIds).toEqual(['w3', 'w4'])
    expect(altFrame.branches![1]!.wireIds).toEqual(['w5'])

    const typoSrc = [
      'outside: box "Outside"',
      's: sequence {',
      '  ui: box "UI"',
      '  rdg: box "RDG"',
      '  alt "dirty" {',
      '    ui -> rdgx "compile"',
      '    ui -> outside "leak"',
      '  }',
      '}',
    ].join('\n')
    const typoParsed = parseLineform(typoSrc)
    const typoAnalyzed = analyzeLineform(
      typoParsed.spec,
      typoParsed.diagnostics,
    )
    const errs = typoAnalyzed.diagnostics.filter((d) => d.code === 'LF2003')
    expect(errs).toHaveLength(2)
    expect(errs[0]!.hint).toBe("did you mean 'rdg'?")
    expect(applyFix(typoSrc, errs[0]!.fix!)).toContain(
      'ui -> rdg "compile"',
    )
  })

  test('normalizes accent/color, validates programmatic colors & themes (LF2008), and computes hints', () => {
    const src = `
@theme nord
@accent "#C88DA5"
@port_labels false
row {
  s: start color=green
  active: box "Active" accent
  idle: region "Idle" color=black
  e: end color=red
}
s -> active "begin" curve=smooth color=cyan
active -> e "done" curve=smooth color="#e06c75"
dim s .. e "Total" color=yellow
`
    const parsed = parseLineform(src)
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)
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

    const invalidSpec: LineformSpec = {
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
    const invalidRes = analyzeLineform(invalidSpec)
    const enumErrs = invalidRes.diagnostics.filter(
      (d) => d.code === 'LF2008',
    )
    expect(enumErrs).toHaveLength(4)
    expect(enumErrs[0]!.hint).toContain('nord')
    expect(enumErrs[1]!.hint).toContain('magenta')
    expect(invalidRes.nodeIndex.get('b')!.accent).toBe(true)
  })

  test('compiles sequence constructs end-to-end through layout and SVG without errors', () => {
    const src = `
pipeline: sequence {
  ui: box "UI" color=blue
  rdg: box "RDG" accent
  ui -> rdg "render" curve=smooth
  alt "dirty" {
    rdg --> ui "frame"
  } else "cached" {
    rdg --> ui "reuse"
  }
}
`
    const result = compile(src)
    expect(result.ok).toBe(true)
    expect(result.scene.portLabels).toBe(true)
    expect(result.svg).toContain('<svg')
    expect(result.svg).toContain('data-lf-theme="cosmofi"')
  })
})

describe('analyzeLineform — v0.2.0 ABCDE semantics', () => {
  test('resolves @style presets, ordered use=[a, b] merging, element override precedence, and LF2010 diagnostics', () => {
    const src = `
@style base {
  color=blue
  fill=hatch
  badge="BASE"
  gap=2
}
@style hot {
  accent
  badge="HOT"
}
@style wire_sig {
  style=signal
  curve=smooth
  color=cyan
}

r: row use=base {
  a: box "A" use=base
  b: box "B" use=[base, hot]
  c: box "C" use=[base, hot] color=green badge="LOCAL"
}
a -> b use=wire_sig
b -> c use=wire_sig color=yellow
dim a#w .. c#e "Span" use=hot
`
    const parsed = parseLineform(src)
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)
    expect(hasErrors(analyzed.diagnostics)).toBe(false)

    const row = analyzed.nodeIndex.get('r') as ResolvedContainerNode
    expect(row.gap).toBe(2)

    const nodeA = analyzed.nodeIndex.get('r.a') as ResolvedShapeNode
    expect(nodeA.color).toBe('blue')
    expect(nodeA.fill).toBe('hatch')
    expect(nodeA.badge).toBe('BASE')

    const nodeB = analyzed.nodeIndex.get('r.b') as ResolvedShapeNode
    expect(nodeB.accent).toBe(true)
    expect(nodeB.color).toBe('accent')
    expect(nodeB.fill).toBe('hatch')
    expect(nodeB.badge).toBe('HOT')

    const nodeC = analyzed.nodeIndex.get('r.c') as ResolvedShapeNode
    expect(nodeC.color).toBe('green')
    expect(nodeC.accent).toBe(false)
    expect(nodeC.badge).toBe('LOCAL')

    expect(analyzed.wires[0]).toMatchObject({
      style: 'signal',
      curve: 'smooth',
      color: 'cyan',
    })
    expect(analyzed.wires[1]).toMatchObject({
      style: 'signal',
      curve: 'smooth',
      color: 'yellow',
    })
    expect(analyzed.dims[0]!.accent).toBe(true)

    const badSrc = [
      '@style base { fill=hatch }',
      '@style card { color=blue }',
      '@style card { color=red }',
      'a: box "A" use=[base, crad]',
    ].join('\n')
    const badParsed = parseLineform(badSrc)
    const badAnalyzed = analyzeLineform(
      badParsed.spec,
      badParsed.diagnostics,
    )
    const styleErrs = badAnalyzed.diagnostics.filter(
      (d) => d.code === 'LF2010',
    )
    expect(styleErrs).toHaveLength(2)
    expect(styleErrs[0]!.message).toContain("duplicate style preset 'card'")
    expect(styleErrs[0]!.related?.[0]?.span.start.line).toBe(2)
    expect(styleErrs[1]!.hint).toContain('card')
    expect(applyFix(badSrc, styleErrs[1]!.fix!)).toContain(
      'use=[base, card]',
    )
  })

  test('resolves # geometric attachments, invalid cardinal side, and legacy node.e LF2004 fix', () => {
    const okSrc = `
primary: group "Primary" {
  db: store "DB"
}
api: box "API"
api#e:0.25 -> primary.db#n
`
    const okParsed = parseLineform(okSrc)
    const okAnalyzed = analyzeLineform(okParsed.spec, okParsed.diagnostics)
    expect(hasErrors(okAnalyzed.diagnostics)).toBe(false)
    expect(okAnalyzed.wires[0]!.from).toEqual({
      raw: 'api#e:0.25',
      nodeId: 'api',
      side: 'e',
      along: 0.25,
    })
    expect(okAnalyzed.wires[0]!.to).toEqual({
      raw: 'primary.db#n',
      nodeId: 'primary.db',
      side: 'n',
    })

    const legacySrc = [
      'a: box "A"',
      'b: box "B"',
      'a.e -> b#w',
      'a#north -> b#s',
    ].join('\n')
    const legacyParsed = parseLineform(legacySrc)
    const legacyAnalyzed = analyzeLineform(
      legacyParsed.spec,
      legacyParsed.diagnostics,
    )
    const portErrs = legacyAnalyzed.diagnostics.filter(
      (d) => d.code === 'LF2004',
    )
    expect(portErrs).toHaveLength(2)
    expect(portErrs[0]!.hint).toContain('a#e')
    expect(applyFix(legacySrc, portErrs[0]!.fix!)).toContain('a#e -> b#w')
    expect(portErrs[1]!.message).toContain("invalid cardinal side 'north'")
  })

  test('resolves plate-scoped wires and scoped note/dim/mark inside containers, plates, and sequences', () => {
    const src = `
@projection iso
p1: plate "Compute" z=2 {
  row gap=1 {
    web: box "Web"
    api: box "API"
  }
  web#e -> api#w "rpc"
  note api "Hot path" side=e
  dim web#w .. api#e "width"
  mark cross web
}
`
    const parsed = parseLineform(src)
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)
    expect(hasErrors(analyzed.diagnostics)).toBe(false)
    expect(analyzed.wires[0]!.from.nodeId).toBe('p1.web')
    expect(analyzed.wires[0]!.to.nodeId).toBe('p1.api')
    expect(analyzed.wires[0]!.scopeId).toBe('p1')
    expect(analyzed.notes[0]!.to).toMatchObject({ nodeId: 'p1.api' })
    expect(analyzed.dims[0]!.from).toMatchObject({
      nodeId: 'p1.web',
      side: 'w',
    })
    expect(analyzed.marks[0]!.at).toMatchObject({ nodeId: 'p1.web' })
  })

  test('emits LF2011 when programmatic TS IR start/end marker carries label or sub', () => {
    const spec: LineformSpec = {
      nodes: [
        {
          nodeType: 'shape',
          shape: 'circle',
          id: 's',
          state: 'initial',
          label: 'Start',
        },
        {
          nodeType: 'shape',
          shape: 'circle',
          id: 'e',
          state: 'terminal',
          sub: 'Done',
        },
      ],
    }
    const analyzed = analyzeLineform(spec)
    const errs = analyzed.diagnostics.filter((d) => d.code === 'LF2011')
    expect(errs).toHaveLength(2)
    expect(errs[0]!.hint).toContain('chip')
  })

  test('preserves programmatic spanless sequence item & alt/else branch ordering without byte spans', () => {
    const spec: LineformSpec = {
      nodes: [
        {
          nodeType: 'container',
          layout: 'sequence',
          id: 'seq',
          children: [
            { nodeType: 'shape', shape: 'box', id: 'a', label: 'A' },
            { nodeType: 'shape', shape: 'box', id: 'b', label: 'B' },
          ],
          items: [
            {
              itemType: 'wire',
              wire: { from: 'a', to: 'b', label: 'first' },
            },
            {
              itemType: 'frame',
              frame: {
                kind: 'alt',
                branches: [
                  {
                    label: 'ok',
                    items: [
                      {
                        itemType: 'wire',
                        wire: { from: 'b', to: 'a', label: 'second' },
                      },
                    ],
                  },
                  {
                    label: 'err',
                    items: [
                      {
                        itemType: 'wire',
                        wire: {
                          from: 'b',
                          to: 'a',
                          label: 'third',
                          style: 'dashed',
                        },
                      },
                    ],
                  },
                ],
              },
            },
            { itemType: 'note', note: { to: 'b', text: 'after alt' } },
            {
              itemType: 'wire',
              wire: { from: 'a', to: 'b', label: 'fourth' },
            },
          ],
        },
      ],
    }

    const compiled = compile(spec)
    expect(compiled.ok).toBe(true)
    expect(compiled.scene.wires.map((w) => w.label)).toEqual([
      'first',
      'second',
      'third',
      'fourth',
    ])
    expect(compiled.scene.frames).toHaveLength(1)
    expect(compiled.scene.frames![0]!.dividerLabels).toEqual(['err'])
    expect(compiled.scene.notes).toHaveLength(1)
  })

  test('validates partial-lane region lanes=[...] and emits LF2012 with Levenshtein fix', () => {
    const okSrc = `
lanes ticks=[0, 5, 10] {
  cpu: lane "CPU" {
    work: bar "Work" from=0 to=4
  }
  gpu: lane "GPU" {
    draw: bar "Draw" from=4 to=8
  }
  io: lane "IO" {
    disk: bar "Disk" from=2 to=6
  }
  sync: region "GPU+CPU Sync" from=3 to=5 lanes=[cpu, gpu] color=cyan
}
`
    const okRes = compile(okSrc)
    expect(okRes.ok).toBe(true)
    const syncGroup = okRes.scene.groups.find((g) => g.shortId === 'sync')!
    const gpuPart = okRes.scene.parts.find((p) => p.shortId === 'draw')!
    const ioPart = okRes.scene.parts.find((p) => p.shortId === 'disk')!
    expect(syncGroup).toBeDefined()
    expect(syncGroup.rect.y + syncGroup.rect.h).toBeLessThan(ioPart.rect.y)
    expect(syncGroup.rect.y + syncGroup.rect.h).toBeGreaterThanOrEqual(
      gpuPart.rect.y,
    )

    const badSrc = [
      'lanes {',
      '  cpu: lane "CPU" { a: bar "A" from=0 to=4 }',
      '  gpu: lane "GPU" { b: bar "B" from=0 to=4 }',
      '  r: region "R" from=0 to=4 lanes=[cpu, gup]',
      '}',
      'row {',
      '  bad: region "Outside" lanes=[cpu]',
      '}',
    ].join('\n')
    const badParsed = parseLineform(badSrc)
    const badAnalyzed = analyzeLineform(
      badParsed.spec,
      badParsed.diagnostics,
    )
    const laneErrs = badAnalyzed.diagnostics.filter(
      (d) => d.code === 'LF2012',
    )
    expect(laneErrs).toHaveLength(2)
    expect(laneErrs[0]!.hint).toContain('gpu')
    expect(applyFix(badSrc, laneErrs[0]!.fix!)).toContain(
      'lanes=[cpu, gpu]',
    )
    expect(laneErrs[1]!.message).toContain("directly inside a 'lanes'")
  })
})

describe('analyzeLineform — additive v0.4 semantics (@grid, @symbol, axis, 2.5D iso, styles, assets)', () => {
  test('resolves axis #tick, #interpolated, #stop, #index, and cardinal sides on wires and relative anchors', () => {
    const src = `
g: group {
  utc: axis from=0 to=24 step=4 unit="UTC" arrow=end
  scale: axis stops=["Visual", "DSL", "Self-Hosted"] arrow=both
  wrapped: axis ticks=[20, 0, 4, 8, 12, 16, 20, 24] labels=["20", "00", "04", "08", "12", "16", "20", "24"]
  tokyo: box "Tokyo" above=utc#00
  london: box "London" below=utc#08
  ny: box "NY" below=utc#17.5
  dsl_card: box "DSL" below=scale#dsl
  host_card: box "Host" below=scale#self-hosted
  idx_card: box "Idx" above=scale#1
  mid_card: box "Mid" between=[utc#00, utc#12]
  tokyo --> utc#00 style=dotted end=dot
  london --> utc#08 style=dotted end=dot
  ny --> utc#17.5 style=dotted end=dot
  dsl_card -> scale#dsl
  host_card -> scale#self-hosted
  idx_card -> wrapped#00
  mid_card -> utc#12
  tokyo -> utc#e
}
`
    const parsed = parseLineform(src)
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)
    expect(analyzed.diagnostics).toHaveLength(0)
    expect(slugifyAxisStop('Self-Hosted')).toBe('self-hosted')

    const tokyo = analyzed.nodeIndex.get('g.tokyo') as ResolvedShapeNode
    expect(tokyo.anchor!.above).toBe('g.utc#00')
    const dslCard = analyzed.nodeIndex.get(
      'g.dsl_card',
    ) as ResolvedShapeNode
    expect(dslCard.anchor!.below).toBe('g.scale#dsl')
    const midCard = analyzed.nodeIndex.get(
      'g.mid_card',
    ) as ResolvedShapeNode
    expect(midCard.anchor!.between).toEqual(['g.utc#00', 'g.utc#12'])

    expect(analyzed.wires[0]!.to).toEqual({
      raw: 'utc#00',
      nodeId: 'g.utc',
      portId: '00',
    })
    expect(analyzed.wires[2]!.to).toEqual({
      raw: 'utc#17.5',
      nodeId: 'g.utc',
      portId: '17.5',
    })
    expect(analyzed.wires[3]!.to).toEqual({
      raw: 'scale#dsl',
      nodeId: 'g.scale',
      portId: 'dsl',
    })
    expect(analyzed.wires[4]!.to).toEqual({
      raw: 'scale#self-hosted',
      nodeId: 'g.scale',
      portId: 'self-hosted',
    })
    expect(analyzed.wires[7]!.to).toEqual({
      raw: 'utc#e',
      nodeId: 'g.utc',
      side: 'e',
    })
    expect(analyzed.analysis.usedMarkers).toContain('dot')
    expect(analyzed.analysis.usedMarkers).toContain('arrow')
  })

  test('emits LF2004 with suggestions for invalid axis points and LF2006 for cycles through axis anchors', () => {
    const src = [
      'utc: axis from=0 to=24 step=4 below=card',
      'scale: axis stops=["Visual", "DSL", "Code"]',
      'card: box "Card" below=utc#08',
      'card -> utc#99',
      'card -> scale#dsx',
      'other: box "Other" below=scale#5',
    ].join('\n')
    const parsed = parseLineform(src)
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)

    expect(analyzed.diagnostics.some((d) => d.code === 'LF2006')).toBe(true)
    const portErrs = analyzed.diagnostics.filter((d) => d.code === 'LF2004')
    expect(portErrs).toHaveLength(3)
    expect(portErrs[1]!.hint).toContain('0 and 24')
    expect(portErrs[2]!.hint).toContain('dsl')
    expect(applyFix(src, portErrs[2]!.fix!)).toContain('card -> scale#dsl')
  })

  test('propagates @grid, @symbol, 2.5D iso, @style presets, and collects usedIcons/usedArt/dots pattern hints', () => {
    const src = `
@grid iso dashed
@symbol clock path="M12 6v6l4 2" view_box="0 0 24 24"

@style ped {
  depth=2
  wall=dots
  shadow=dots
  chrome=window
  mono
  radius=pill
  divider
}
@style wire_dot {
  style=dotted
  mid=chevron
  start=dot
  end=dot
}

row {
  a: box "A" use=ped plane=xz icon="clock" art="editor-mockup"
  b: plate "B" use=ped mono=false wall=layered shadow=soft icon="si:aws"
}
a -> b use=wire_dot
`
    const parsed = parseLineform(src)
    const analyzed = analyzeLineform(parsed.spec, parsed.diagnostics)
    expect(analyzed.diagnostics).toHaveLength(0)
    expect(analyzed.grid).toEqual({ mode: 'iso', dashed: true })
    expect(analyzed.symbols?.clock?.path).toBe('M12 6v6l4 2')

    const nodeA = analyzed.nodeIndex.get('a') as ResolvedShapeNode
    expect(nodeA).toMatchObject({
      plane: 'xz',
      depth: 2,
      wall: 'dots',
      shadow: 'dots',
      chrome: 'window',
      mono: true,
      radius: 'pill',
      divider: true,
      icon: 'clock',
      art: 'editor-mockup',
    })
    const nodeB = analyzed.nodeIndex.get('b') as ResolvedShapeNode
    expect(nodeB).toMatchObject({
      depth: 2,
      wall: 'layered',
      shadow: 'soft',
      mono: false,
      icon: 'si:aws',
    })
    expect(analyzed.wires[0]).toMatchObject({
      style: 'dotted',
      mid: 'chevron',
      start: 'dot',
      end: 'dot',
    })

    expect(analyzed.analysis.hasIso).toBe(true)
    expect(analyzed.analysis.usedPatterns).toContain('dots')
    expect(analyzed.analysis.usedMarkers).toContain('dot')
    expect(analyzed.analysis.usedMarkers).not.toContain('arrow')
    expect(analyzed.analysis.usedIcons).toEqual(['clock', 'si:aws'])
    expect(analyzed.analysis.usedArt).toEqual(['editor-mockup'])
  })

  test('validates programmatic TS specs for unsafe @symbol (LF1016) and invalid new enum/numeric fields (LF2008)', () => {
    const badSpec: LineformSpec = {
      grid: { mode: 'hex' as never },
      symbols: {
        bad: { name: 'bad', path: '<svg><script/></svg>' },
        badVb: { name: 'badVb', path: 'M0 0h10', viewBox: 'nope' },
      },
      nodes: [
        {
          nodeType: 'shape',
          shape: 'box',
          id: 'a',
          plane: 'xy2' as never,
          depth: -1,
          wall: 'glass' as never,
          shadow: 'heavy' as never,
          chrome: 'mac' as never,
          radius: -5,
        },
        {
          nodeType: 'shape',
          shape: 'axis',
          id: 'ax',
          step: 0,
          length: -3,
          dir: 'rl' as never,
        },
      ],
      wires: [
        {
          from: 'a',
          to: 'ax',
          mid: 'star' as never,
          start: 'square' as never,
          end: 'circle' as never,
        },
      ],
    }

    const analyzed = analyzeLineform(badSpec)
    expect(
      analyzed.diagnostics.filter((d) => d.code === 'LF1016'),
    ).toHaveLength(2)
    expect(
      analyzed.diagnostics.filter((d) => d.code === 'LF2008').length,
    ).toBeGreaterThanOrEqual(12)
  })
})
