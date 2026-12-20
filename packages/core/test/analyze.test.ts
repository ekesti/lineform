import { describe, expect, test } from 'bun:test'

import {
  analyzeBlueprint,
  boundedLevenshtein,
  findClosest,
  parseEndpointRaw,
} from '#src/analyze/index.ts'
import { parseBlueprint } from '#src/dsl/index.ts'
import { applyFix, hasErrors } from '#src/ir/index.ts'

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
