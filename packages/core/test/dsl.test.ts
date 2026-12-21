import { describe, expect, test } from 'bun:test'

import {
  formatBlueprint,
  lexBlueprint,
  parseBlueprint,
} from '#src/dsl/index.ts'
import { applyFix, hasErrors } from '#src/ir/index.ts'
import type {
  BlueprintSpec,
  ContainerNodeSpec,
  ShapeNodeSpec,
} from '#src/ir/index.ts'

function stripObjectSpans(obj: object): unknown {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (k !== 'span') out[k] = stripSpans(v)
  }
  return out
}

function stripSpans<T>(value: T): T {
  if (Array.isArray(value)) return value.map(stripSpans) as unknown as T
  if (value && typeof value === 'object') {
    return stripObjectSpans(value) as T
  }
  return value
}

describe('lexBlueprint', () => {
  test('lexes tokens, escapes, negative floats, arrows, range, and comments', () => {
    const src = [
      '# hash comment',
      '// slash comment',
      'title "Hello \\"World\\"\\nLine2\\t\\\\"',
      "label 'Single'",
      'a-1 -> b_2 <-> c <- d -- e',
      'dim a.w .. b.e [offset=-1.5, at=[0, 2.25]]',
      'step "S" [wires=[a->b, c--d]]',
    ].join('\n')

    const { tokens, diagnostics } = lexBlueprint(src, 'sample.bp')
    expect(diagnostics).toHaveLength(0)

    const strings = tokens.filter((t) => t.kind === 'string')
    expect(strings[0]?.value).toBe('Hello "World"\nLine2\t\\')
    expect(strings[1]?.value).toBe('Single')

    const arrows = tokens
      .filter((t) => t.kind === 'arrow')
      .map((t) => t.value)
    expect(arrows).toEqual(['->', '<->', '<-', '--', '->', '--'])

    const nums = tokens
      .filter((t) => t.kind === 'number')
      .map((t) => t.value)
    expect(nums).toEqual(['-1.5', '0', '2.25'])

    const ranges = tokens.filter((t) => t.kind === 'range')
    expect(ranges).toHaveLength(1)
  })

  test('recovers from unterminated string and unexpected characters', () => {
    const src = 'title "unterminated\nbox @ api'
    const { tokens, diagnostics } = lexBlueprint(src, 'bad.bp')

    expect(diagnostics.map((d) => d.code)).toEqual(['BP1001', 'BP1002'])
    expect(diagnostics[0]?.span?.start.line).toBe(1)
    expect(diagnostics[1]?.span?.start.line).toBe(2)

    const idents = tokens
      .filter((t) => t.kind === 'ident')
      .map((t) => t.value)
    expect(idents).toEqual(['title', 'box', 'api'])
  })
})

describe('parseBlueprint — directives, containers, and shapes', () => {
  test('parses all top-level directives and all 9 container kinds', () => {
    const src = `
title "Full System"
label "FIG 01"
variant technical
projection plan
grid [24, 16]
origin [2, 2]
seed 42

row gap=2 align=center justify=between wrap {
  col [gap=1, padding=2] {
    grid g1 [cols=2] {
      box a "A" [col_span=2, row_span=1]
      store b "B"
    }
  }
  group edge "Edge" [fill=grid, border=dashed, badge="DMZ"] {
    auto [dir=lr] {
      box waf "WAF"
      chip api "API"
      waf -> api
    }
  }
  manual m1 {
    auto inner [at=[4, 2]] {
      circle c1 "C1"
      bus b1 "Bus"
      c1 -> b1
    }
  }
}
`
    const { spec, diagnostics } = parseBlueprint(src)
    expect(diagnostics).toHaveLength(0)
    expect(spec.title).toBe('Full System')
    expect(spec.label).toBe('FIG 01')
    expect(spec.variant).toBe('technical')
    expect(spec.projection).toBe('plan')
    expect(spec.grid).toEqual([24, 16])
    expect(spec.origin).toEqual([2, 2])
    expect(spec.seed).toBe(42)

    const root = spec.nodes[0] as ContainerNodeSpec
    expect(root.layout).toBe('row')
    expect(root.gap).toBe(2)
    expect(root.wrap).toBe(true)
    expect(root.children).toHaveLength(3)

    const groupNode = root.children[1] as ContainerNodeSpec
    expect(groupNode.layout).toBe('group')
    expect(groupNode.id).toBe('edge')
    expect(groupNode.badge).toBe('DMZ')
    const autoInGroup = groupNode.children[0] as ContainerNodeSpec
    expect(autoInGroup.layout).toBe('auto')
    expect(autoInGroup.wires).toHaveLength(1)

    const manualNode = root.children[2] as ContainerNodeSpec
    expect(manualNode.layout).toBe('manual')
    expect((manualNode.children[0] as ContainerNodeSpec).layout).toBe(
      'auto',
    )
  })

  test('supports prefix-id, positional-id, and anonymous forms', () => {
    const src = `
edge: group "Edge" [fill=hatch] {
  api: box "API" accent
  box db "DB" [fill=solid]
  box "Anon"
}
`
    const { spec, diagnostics } = parseBlueprint(src)
    expect(diagnostics).toHaveLength(0)
    const grp = spec.nodes[0] as ContainerNodeSpec
    expect(grp.id).toBe('edge')
    expect(grp.label).toBe('Edge')
    expect(grp.children).toHaveLength(3)
    expect((grp.children[0] as ShapeNodeSpec).id).toBe('api')
    expect((grp.children[0] as ShapeNodeSpec).accent).toBe(true)
    expect((grp.children[1] as ShapeNodeSpec).id).toBe('db')
    expect((grp.children[2] as ShapeNodeSpec).id).toBeUndefined()
    expect((grp.children[2] as ShapeNodeSpec).label).toBe('Anon')
  })

  test('parses iso stack with plate children and lanes with bars', () => {
    const src = `
projection iso
stack layers [dz=3] {
  plate net "Network" [z=0] {
    row [gap=1] {
      box ingress "Ingress"
      box mesh "Mesh"
      ingress -> mesh
    }
  }
  plate app "App" [z=3] {
    box svc "Service"
  }
}
lanes timeline [ticks=["0ms", "50ms", "100ms"]] {
  lane req "Request" {
    bar auth "Auth" [from=0, to=30, accent]
    bar db "Query" [from=30, to=80]
  }
}
`
    const { spec, diagnostics } = parseBlueprint(src)
    expect(diagnostics).toHaveLength(0)
    expect(spec.projection).toBe('iso')
    const stack = spec.nodes[0] as ContainerNodeSpec
    expect(stack.layout).toBe('stack')
    expect(stack.dz).toBe(3)
    const plate = stack.children[0] as ShapeNodeSpec
    expect(plate.shape).toBe('plate')
    expect(plate.children).toHaveLength(1)

    const lanes = spec.nodes[1] as ContainerNodeSpec
    expect(lanes.layout).toBe('lanes')
    expect(lanes.ticks).toEqual(['0ms', '50ms', '100ms'])
    const lane = lanes.children[0] as ContainerNodeSpec
    expect(lane.layout).toBe('lane')
    const bar = lane.children[0] as ShapeNodeSpec
    expect(bar.shape).toBe('bar')
    expect(bar.from).toBe(0)
    expect(bar.to).toBe(30)
  })
})

describe('parseBlueprint — wires, ports, annotations, and interactivity', () => {
  test('expands wire chains, arrow kinds, ports, and keyword endpoints', () => {
    const src = `
box a "A" [ports=[in, { id: "out", side: "e", label: "OUT", along: 0.5 }]]
box b "B"
box store "Store"
box bus "Bus"

a.out -> b -> store [style=signal, label="flow", accent]
b <-> store [via=[[1, 2], [3, 4]]]
store <- bus
store.s:0.25 -- bus.n:0.75
`
    const { spec, diagnostics } = parseBlueprint(src)
    expect(diagnostics).toHaveLength(0)
    const wires = spec.wires!
    expect(wires).toHaveLength(5)
    expect(wires[0]).toMatchObject({
      from: 'a.out',
      to: 'b',
      style: 'signal',
      label: 'flow',
      accent: true,
    })
    expect(wires[1]).toMatchObject({ from: 'b', to: 'store' })
    expect(wires[2]).toMatchObject({
      arrow: 'both',
      via: [
        [1, 2],
        [3, 4],
      ],
    })
    expect(wires[3]!.arrow).toBe('start')
    expect(wires[4]).toMatchObject({
      arrow: 'none',
      from: 'store.s:0.25',
      to: 'bus.n:0.75',
    })
  })

  test('parses dim, note, mark, step, layer, and snake/camel anchors', () => {
    const src = `
layer obs "Observability" [visible=false]
box a "A"
box b "B" [right_of=a, gap=2, align=center]
box c "C" [leftOf=a, colSpan=2, rowSpan=1]
a -> b

dim a.w .. b.e "Width" [offset=-1.5 accent layer=obs]
dim [0, 0] .. [10, 0] "Span"
note b "Primary API" [side=ne, dist=2, at=[5, 1], n=1, layer=obs]
mark orbit a [r=2, accent]
mark axis [0, 0] [to=[10, 0], ticks=4, labels=["0", "5", "10"]]
step s1 "Ingress" [focus=[a, b], wires=[a->b], layers=[obs]] "Walkthrough"
step "Second" [caption="Inline caption", focus=[c]]
`
    const { spec, diagnostics } = parseBlueprint(src)
    expect(diagnostics).toHaveLength(0)
    expect(spec.layers![0]).toMatchObject({ id: 'obs', visible: false })
    expect(spec.nodes[1]!.anchor).toEqual({
      rightOf: 'a',
      gap: 2,
      align: 'center',
    })
    expect(spec.nodes[2]).toMatchObject({
      anchor: { leftOf: 'a' },
      colSpan: 2,
      rowSpan: 1,
    })
    expect(spec.dims![0]).toMatchObject({ offset: -1.5, accent: true })
    expect(spec.dims![1]!.from).toEqual([0, 0])
    expect(spec.notes![0]).toMatchObject({ n: 1, side: 'ne', dist: 2 })
    expect(spec.marks![1]!.labels).toEqual(['0', '5', '10'])
    expect(spec.steps![0]).toMatchObject({
      id: 's1',
      wires: ['a->b'],
      caption: 'Walkthrough',
    })
    expect(spec.steps![1]!.caption).toBe('Inline caption')
  })
})

describe('parseBlueprint — multi-error recovery and fixes', () => {
  test('collects multiple errors with Levenshtein fixes and keeps parsing', () => {
    const src = [
      'variant technicl',
      'box a "A" [fil=hatch]',
      'row {',
      '  x: bxx "Bad"',
      '  box ok "Good"',
      '}',
    ].join('\n')

    const { spec, diagnostics } = parseBlueprint(src, 'err.bp')
    expect(hasErrors(diagnostics)).toBe(true)
    expect(diagnostics.length).toBeGreaterThanOrEqual(3)

    const varDiag = diagnostics.find((d) => d.code === 'BP1012')
    expect(varDiag?.hint).toContain('technical')
    expect(applyFix(src, varDiag!.fix!)).toContain('variant technical')

    const attrDiag = diagnostics.find((d) => d.code === 'BP1013')
    expect(attrDiag?.hint).toContain('fill')
    expect(applyFix(src, attrDiag!.fix!)).toContain('[fill=hatch]')

    const kindDiag = diagnostics.find((d) => d.code === 'BP1010')
    expect(kindDiag?.hint).toContain('box')

    // Valid sibling after bad line was still parsed!
    const row = spec.nodes[1] as ContainerNodeSpec
    expect(row.children.some((c) => c.id === 'ok')).toBe(true)
  })

  test('reports BP1015 for unclosed block and hoists wires inside plate', () => {
    const unclosed = parseBlueprint('row {\n  box a "A"\n')
    expect(unclosed.diagnostics.some((d) => d.code === 'BP1015')).toBe(true)
    expect(unclosed.spec.nodes).toHaveLength(1)

    const isoPlate = parseBlueprint(
      'plate p1 "P1" [z=1] {\n  box a "A"\n  box b "B"\n  a -> b\n}',
    )
    expect(isoPlate.diagnostics).toHaveLength(0)
    expect(isoPlate.spec.wires?.[0]?.from).toBe('p1.a')
    expect(isoPlate.spec.wires?.[0]?.to).toBe('p1.b')
  })
})

describe('formatBlueprint round-trip', () => {
  test('round-trips a rich BlueprintSpec losslessly', () => {
    const original: BlueprintSpec = {
      title: 'Edge Pipeline',
      label: 'REV 2',
      variant: 'technical',
      projection: 'plan',
      grid: [20, 12],
      origin: [1, 1],
      seed: 7,
      layers: [{ id: 'obs', label: 'Metrics', visible: false }],
      nodes: [
        {
          nodeType: 'container',
          layout: 'row',
          gap: 2,
          children: [
            {
              nodeType: 'container',
              layout: 'group',
              id: 'edge',
              label: 'Edge',
              fill: 'grid',
              badge: 'DMZ',
              children: [
                {
                  nodeType: 'shape',
                  shape: 'box',
                  id: 'waf',
                  label: 'WAF',
                  ports: [
                    { id: 'out', side: 'e', label: 'OUT', along: 0.5 },
                  ],
                },
              ],
            },
            {
              nodeType: 'shape',
              shape: 'store',
              id: 'db',
              label: 'Postgres',
              accent: true,
              layer: 'obs',
            },
          ],
        },
        { nodeType: 'shape', shape: 'label', label: 'Standalone label' },
      ],
      wires: [
        {
          from: 'edge.waf.out',
          to: 'db',
          arrow: 'end',
          style: 'signal',
          label: 'SQL',
        },
      ],
      dims: [{ from: 'edge.waf', to: 'db', label: '10u', offset: -1 }],
      notes: [{ to: 'db', text: 'Primary store', side: 'ne', n: 1 }],
      marks: [{ kind: 'orbit', at: 'db', r: 2, accent: true }],
      steps: [
        {
          id: 's1',
          title: 'Request',
          focus: ['edge.waf', 'db'],
          wires: ['edge.waf->db'],
          layers: ['obs'],
          caption: 'Main path',
        },
      ],
    }

    const formatted = formatBlueprint(original)
    const reparsed = parseBlueprint(formatted)
    expect(reparsed.diagnostics).toHaveLength(0)
    expect(stripSpans(reparsed.spec)).toEqual(original)
  })
})

describe('parseBlueprint — Wave A shapes, colors, themes, fields, curves & sequence', () => {
  test('parses theme/accent directives, ANSI & custom colors, badges, borders, align, curve & port_labels', () => {
    const src = `
theme catppuccin
accent cyan
port_labels false

row [color=black, badge="V2"] {
  s: start [color=green]
  diamond check "Valid?" [color=yellow, badge="GATE"]
  cards pool "Workers" [color=blue, align=start, border=solid]
  record user "User" ["id: uuid", "email: text", color=accent]
  packet hdr "ETCHFRM2" [fields=["magic:16", "ver:8", "flags:8", "len:32"], color="#e06c75"]
  e: end [color=red, port_labels=true]
}

lanes timeline [ticks=["0ms", "8ms"]] {
  lane gpu "GPU" {
    bar work "Render" [from=0, to=5, color=green]
    region idle "Headroom" [from=5, to=8, border=dashed, color=black]
  }
}

s -> check "init" [curve=smooth, color=green]
check -> pool [curve=smooth, style=signal] "ok"
dim s .. e "Span" [color=cyan]
mark orbit check [r=2, color=yellow]
`
    const { spec, diagnostics } = parseBlueprint(src)
    expect(diagnostics).toHaveLength(0)
    expect(spec.theme).toBe('catppuccin')
    expect(spec.accent).toBe('cyan')
    expect(spec.portLabels).toBe(false)

    const row = spec.nodes[0] as ContainerNodeSpec
    expect(row.color).toBe('black')
    expect(row.badge).toBe('V2')

    const [startNode, diamond, cards, rec, pkt, endNode] =
      row.children as ShapeNodeSpec[]
    expect(startNode).toMatchObject({
      id: 's',
      shape: 'circle',
      state: 'initial',
      color: 'green',
    })
    expect(diamond).toMatchObject({
      id: 'check',
      shape: 'diamond',
      color: 'yellow',
      badge: 'GATE',
    })
    expect(cards).toMatchObject({
      id: 'pool',
      shape: 'cards',
      color: 'blue',
      align: 'start',
      border: 'solid',
    })
    expect(rec).toMatchObject({
      id: 'user',
      shape: 'record',
      fields: ['id: uuid', 'email: text'],
      color: 'accent',
    })
    expect(pkt).toMatchObject({
      id: 'hdr',
      shape: 'packet',
      fields: ['magic:16', 'ver:8', 'flags:8', 'len:32'],
      color: '#e06c75',
    })
    expect(endNode).toMatchObject({
      id: 'e',
      shape: 'circle',
      state: 'terminal',
      color: 'red',
      portLabels: true,
    })

    const lanes = spec.nodes[1] as ContainerNodeSpec
    const lane = lanes.children[0] as ContainerNodeSpec
    const region = lane.children[1] as ShapeNodeSpec
    expect(region).toMatchObject({
      id: 'idle',
      shape: 'region',
      from: 5,
      to: 8,
      border: 'dashed',
      color: 'black',
    })

    const wires = spec.wires!
    expect(wires[0]).toMatchObject({
      from: 's',
      to: 'check',
      label: 'init',
      curve: 'smooth',
      color: 'green',
    })
    expect(wires[1]).toMatchObject({
      from: 'check',
      to: 'pool',
      label: 'ok',
      curve: 'smooth',
      style: 'signal',
    })
    expect(spec.dims![0]!.color).toBe('cyan')
    expect(spec.marks![0]!.color).toBe('yellow')
  })

  test('parses sequence container with participants, inline wire labels & alt/else/loop/opt frames', () => {
    const src = `
sequence frame {
  ui:  participant "UI Tree"
  l1:  participant "L1 Layout" [color=blue]
  rdg: participant "RDG" [accent]

  ui -> l1 "measure()"
  l1 -> l1 "resolve flex"
  alt "dirty" {
    l1 -> rdg "compile pass" [style=signal]
    loop "each pass" {
      rdg -> rdg "draw"
    }
    rdg -> ui "frame ready" [style=dashed]
  } else "cached" {
    opt "debug" {
      l1 -> ui "trace"
    }
    l1 -> ui "reuse list" [style=dashed]
  }
}
`
    const { spec, diagnostics } = parseBlueprint(src)
    expect(diagnostics).toHaveLength(0)

    const seq = spec.nodes[0] as ContainerNodeSpec
    expect(seq.layout).toBe('sequence')
    expect(seq.id).toBe('frame')
    expect(seq.children).toHaveLength(3)
    expect((seq.children[0] as ShapeNodeSpec).shape).toBe('box')
    expect((seq.children[1] as ShapeNodeSpec).color).toBe('blue')
    expect((seq.children[2] as ShapeNodeSpec).accent).toBe(true)

    const seqWires = seq.wires!
    expect(seqWires).toHaveLength(2)
    expect(seqWires[0]).toMatchObject({
      from: 'ui',
      to: 'l1',
      label: 'measure()',
    })
    expect(seqWires[1]).toMatchObject({
      from: 'l1',
      to: 'l1',
      label: 'resolve flex',
    })

    const frames = seq.frames!
    expect(frames).toHaveLength(2)
    const [altFrame, elseFrame] = frames
    expect(altFrame).toMatchObject({ kind: 'alt', label: 'dirty' })
    expect(altFrame!.wires).toHaveLength(2)
    expect(altFrame!.frames![0]).toMatchObject({
      kind: 'loop',
      label: 'each pass',
    })
    expect(elseFrame).toMatchObject({ kind: 'else', label: 'cached' })
    expect(elseFrame!.frames![0]).toMatchObject({
      kind: 'opt',
      label: 'debug',
    })
  })

  test('reports BP1012/BP1013 with fixes for mistyped theme, color, alias, unsafe CSS, legacy tone, curve, and state', () => {
    const src = [
      'theme catpucin',
      'box a "A" [color=gren]',
      'box b "B" [color=purple]',
      'box c "C" [color="red; background:url(x)"]',
      'box d "D" [tone=green]',
      'circle e "E" [state=init]',
      'a -> b [curve=smoth]',
    ].join('\n')

    const { diagnostics } = parseBlueprint(src)
    const enumDiags = diagnostics.filter((d) => d.code === 'BP1012')
    expect(enumDiags).toHaveLength(6)

    const themeDiag = enumDiags[0]!
    expect(themeDiag.hint).toContain('catppuccin')
    expect(applyFix(src, themeDiag.fix!)).toContain('theme catppuccin')

    const grenDiag = enumDiags[1]!
    expect(grenDiag.hint).toContain('green')
    expect(applyFix(src, grenDiag.fix!)).toContain('[color=green]')

    const purpleDiag = enumDiags[2]!
    expect(purpleDiag.hint).toContain('magenta')
    expect(applyFix(src, purpleDiag.fix!)).toContain('[color=magenta]')

    const unsafeDiag = enumDiags[3]!
    expect(unsafeDiag.hint).toContain('ANSI color')

    const legacyToneDiag = diagnostics.find((d) => d.code === 'BP1013')!
    expect(legacyToneDiag.hint).toContain('color')
    expect(applyFix(src, legacyToneDiag.fix!)).toContain('[color=green]')

    const curveDiag = enumDiags[5]!
    expect(curveDiag.hint).toContain('smooth')
    expect(applyFix(src, curveDiag.fix!)).toContain('[curve=smooth]')
  })

  test('formatBlueprint round-trips all themes, colors, and Wave A constructs losslessly', () => {
    const src = `
theme tokyo-night
accent "#C88DA5"
port_labels false

row [color=blue, badge="SCHEMA"] {
  record user "User" [fields=["id: uuid", "email: text"], color=green]
  packet hdr "Frame" [fields=["magic:16", "ver:8"], color="#e06c75"]
  diamond gate "Branch" [color=yellow, align=center]
  cards workers "Workers" [border=solid]
  circle s [state=initial]
  circle e [state=terminal]
  region r "Zone" [border=dashed, color=black]
}

sequence flow {
  box ui "UI"
  box rdg "RDG" [accent]
  ui -> rdg "render" [curve=smooth, color=cyan]
  alt "dirty" {
    rdg -> ui "present" [style=dashed]
  }
  else "clean" {
    rdg -> ui "skip" [style=dashed]
  }
  loop "frame" {
    opt "metrics" {
      rdg -> rdg "sample"
    }
  }
}

dim user .. hdr "Schema" [color=black]
mark cross gate [color=yellow]
`
    const first = parseBlueprint(src)
    expect(first.diagnostics).toHaveLength(0)

    const formatted = formatBlueprint(first.spec)
    expect(formatted).toContain('theme tokyo-night')
    expect(formatted).toContain('accent "#C88DA5"')
    expect(formatted).toContain('color=green')
    expect(formatted).toContain('color="#e06c75"')

    const second = parseBlueprint(formatted)
    expect(second.diagnostics).toHaveLength(0)
    expect(stripSpans(second.spec)).toEqual(stripSpans(first.spec))
  })
})
