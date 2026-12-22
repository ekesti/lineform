import { describe, expect, test } from 'bun:test'

import { formatLineform, lexLineform, parseLineform } from '#src/dsl'
import { applyFix, hasErrors } from '#src/ir'
import type {
  ContainerNodeSpec,
  LineformSpec,
  ShapeNodeSpec,
} from '#src/ir'

function strip_object_spans(obj: object): unknown {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (k !== 'span') out[k] = strip_spans(v)
  }
  return out
}

function strip_spans<T>(value: T): T {
  if (Array.isArray(value)) return value.map(strip_spans) as unknown as T
  if (value && typeof value === 'object') {
    return strip_object_spans(value) as T
  }
  return value
}

describe('lexLineform', () => {
  test('lexes @, #, dashed/solid arrows, escapes, negative floats, range, and comments', () => {
    const src = [
      '// slash comment',
      '@title "Hello \\"World\\"\\nLine2\\t\\\\"',
      "@caption 'Single'",
      'a-1 -> b_2 <-> c <- d -- e --> f <-- g <--> h',
      'dim a#w .. b#e:0.25 offset=-1.5 at=[0, 2.25]',
      '@step "S" wires=[a->b, c--d]',
    ].join('\n')

    const { tokens, diagnostics } = lexLineform(src, 'sample.lf')
    expect(diagnostics).toHaveLength(0)

    expect(tokens.filter((t) => t.kind === 'at')).toHaveLength(3)
    expect(tokens.filter((t) => t.kind === 'hash')).toHaveLength(2)

    const strings = tokens.filter((t) => t.kind === 'string')
    expect(strings[0]?.value).toBe('Hello "World"\nLine2\t\\')
    expect(strings[1]?.value).toBe('Single')

    const arrows = tokens
      .filter((t) => t.kind === 'arrow')
      .map((t) => t.value)
    expect(arrows).toEqual([
      '->',
      '<->',
      '<-',
      '--',
      '-->',
      '<--',
      '<-->',
      '->',
      '--',
    ])

    const nums = tokens
      .filter((t) => t.kind === 'number')
      .map((t) => t.value)
    expect(nums).toEqual(['0.25', '-1.5', '0', '2.25'])

    const ranges = tokens.filter((t) => t.kind === 'range')
    expect(ranges).toHaveLength(1)
  })

  test('recovers from unterminated string and unexpected characters', () => {
    const src = '@title "unterminated\napi: $ box'
    const { tokens, diagnostics } = lexLineform(src, 'bad.lf')

    expect(diagnostics.map((d) => d.code)).toEqual(['LF1001', 'LF1002'])
    expect(diagnostics[0]?.span?.start.line).toBe(1)
    expect(diagnostics[1]?.span?.start.line).toBe(2)

    const idents = tokens
      .filter((t) => t.kind === 'ident')
      .map((t) => t.value)
    expect(idents).toEqual(['title', 'api', 'box'])
  })
})

describe('parseLineform — directives, containers, and shapes', () => {
  test('parses all @ directives and all container kinds with unified id: kind syntax', () => {
    const src = `
@title "Full System"
@caption "FIG 01"
@variant technical
@projection plan
@canvas [24, 16]
@origin [2, 2]
@seed 42
@port_labels

row gap=2 align=center justify=between wrap {
  col gap=1 padding=2 {
    g1: grid cols=2 {
      a: box "A" col_span=2 row_span=1
      b: store "B"
    }
  }
  edge: group "Edge" fill=grid border=dashed badge="DMZ" {
    auto dir=lr {
      waf: box "WAF"
      api: chip "API"
      waf -> api
    }
  }
  m1: manual {
    inner: auto at=[4, 2] {
      c1: circle "C1"
      b1: bus "Bus"
      c1 -> b1
    }
  }
}
`
    const { spec, diagnostics } = parseLineform(src)
    expect(diagnostics).toHaveLength(0)
    expect(spec.title).toBe('Full System')
    expect(spec.caption).toBe('FIG 01')
    expect(spec.variant).toBe('technical')
    expect(spec.projection).toBe('plan')
    expect(spec.canvas).toEqual([24, 16])
    expect(spec.origin).toEqual([2, 2])
    expect(spec.seed).toBe(42)
    expect(spec.portLabels).toBe(true)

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

  test('supports named id: kind and anonymous kind forms', () => {
    const src = `
edge: group "Edge" fill=hatch {
  api: box "API" accent sub="v2"
  db: store "DB" fill=solid
  box "Anon"
}
`
    const { spec, diagnostics } = parseLineform(src)
    expect(diagnostics).toHaveLength(0)
    const grp = spec.nodes[0] as ContainerNodeSpec
    expect(grp.id).toBe('edge')
    expect(grp.label).toBe('Edge')
    expect(grp.children).toHaveLength(3)
    expect(grp.children[0]).toMatchObject({
      id: 'api',
      accent: true,
      sub: 'v2',
    })
    expect((grp.children[1] as ShapeNodeSpec).id).toBe('db')
    expect((grp.children[2] as ShapeNodeSpec).id).toBeUndefined()
    expect((grp.children[2] as ShapeNodeSpec).label).toBe('Anon')
  })

  test('parses iso stack with plate children and lanes with bars and phases', () => {
    const src = `
@projection iso
layers: stack dz=3 {
  net: plate "Network" z=0 {
    row gap=1 {
      ingress: box "Ingress"
      mesh: box "Mesh"
      ingress -> mesh
    }
  }
  app: plate "App" z=3 {
    svc: box "Service"
  }
}
timeline: lanes ticks=["0ms", "50ms", "100ms"] {
  phase "Frame 1" from=0 to=50 accent
  req: lane "Request" {
    auth: bar "Auth" from=0 to=30 accent
    db: bar "Query" from=30 to=80
  }
}
`
    const { spec, diagnostics } = parseLineform(src)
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
    expect(lanes.phases).toHaveLength(1)
    const lane = lanes.children[0] as ContainerNodeSpec
    expect(lane.layout).toBe('lane')
    const bar = lane.children[0] as ShapeNodeSpec
    expect(bar.shape).toBe('bar')
    expect(bar.from).toBe(0)
    expect(bar.to).toBe(30)
  })
})

describe('parseLineform — wires, ports, annotations, and interactivity', () => {
  test('expands wire chains with per-hop labels, dashed arrows, fan-out/fan-in, ports, and # sides', () => {
    const src = `
a: box "A" ports=[in, { id="out", side=e, label="OUT", along=0.5 }]
b: box "B"
c: box "C"
store: box "Store"
bus: box "Bus"

a.out -> b "req" -> store "sql" style=signal accent
b <-> store via=[[1, 2], [3, 4]]
store <- bus
store#s:0.25 -- bus#n:0.75
a --> b "async"
b <-- c "reply"
a <--> c "sync"
a -> [b, c] "fanout" color=cyan
[
  b,
  c,
] --> store "fanin"
`
    const { spec, diagnostics } = parseLineform(src)
    expect(diagnostics).toHaveLength(0)
    const wires = spec.wires!
    expect(wires).toHaveLength(12)
    expect(wires[0]).toMatchObject({
      from: 'a.out',
      to: 'b',
      style: 'signal',
      label: 'req',
      accent: true,
    })
    expect(wires[1]).toMatchObject({
      from: 'b',
      to: 'store',
      style: 'signal',
      label: 'sql',
      accent: true,
    })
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
      from: 'store#s:0.25',
      to: 'bus#n:0.75',
    })
    expect(wires[5]).toMatchObject({
      arrow: 'end',
      style: 'dashed',
      label: 'async',
    })
    expect(wires[6]).toMatchObject({
      arrow: 'start',
      style: 'dashed',
      label: 'reply',
    })
    expect(wires[7]).toMatchObject({
      arrow: 'both',
      style: 'dashed',
      label: 'sync',
    })
    expect(wires[8]).toMatchObject({
      from: 'a',
      to: 'b',
      label: 'fanout',
      color: 'cyan',
    })
    expect(wires[9]).toMatchObject({
      from: 'a',
      to: 'c',
      label: 'fanout',
      color: 'cyan',
    })
    expect(wires[10]).toMatchObject({
      from: 'b',
      to: 'store',
      style: 'dashed',
      label: 'fanin',
    })
    expect(wires[11]).toMatchObject({
      from: 'c',
      to: 'store',
      style: 'dashed',
      label: 'fanin',
    })
  })

  test('parses dim, note, mark, @step, @layer, and snake_case anchors', () => {
    const src = `
@layer obs "Observability" visible=false
a: box "A"
b: box "B" right_of=a gap=2 align=center
c: box "C" left_of=a col_span=2 row_span=1
a -> b

dim a#w .. b#e "Width" offset=-1.5 accent layer=obs
dim [0, 0] .. [10, 0] "Span"
note b "Primary API" side=ne dist=2 at=[5, 1] n=1 layer=obs
mark orbit a r=2 accent
mark axis [0, 0] to=[10, 0] ticks=4 labels=["0", "5", "10"]
@step s1 "Ingress" focus=[a, b] wires=[a->b] layers=[obs] caption="Walkthrough"
@step "Second" caption="Inline caption" focus=[c]
`
    const { spec, diagnostics } = parseLineform(src)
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

describe('parseLineform — multi-error recovery and fixes', () => {
  test('collects multiple errors with Levenshtein fixes and keeps parsing', () => {
    const src = [
      '@variant technicl',
      'a: box "A" fil=hatch',
      'row {',
      '  x: bxx "Bad"',
      '  ok: box "Good"',
      '}',
    ].join('\n')

    const { spec, diagnostics } = parseLineform(src, 'err.lf')
    expect(hasErrors(diagnostics)).toBe(true)
    expect(diagnostics.length).toBeGreaterThanOrEqual(3)

    const varDiag = diagnostics.find((d) => d.code === 'LF1012')
    expect(varDiag?.hint).toContain('technical')
    expect(applyFix(src, varDiag!.fix!)).toContain('@variant technical')

    const attrDiag = diagnostics.find((d) => d.code === 'LF1013')
    expect(attrDiag?.hint).toContain('fill')
    expect(applyFix(src, attrDiag!.fix!)).toContain('fill=hatch')

    const kindDiag = diagnostics.find((d) => d.code === 'LF1010')
    expect(kindDiag?.hint).toContain('box')

    // Valid sibling after bad line was still parsed!
    const row = spec.nodes[1] as ContainerNodeSpec
    expect(row.children.some((c) => c.id === 'ok')).toBe(true)
  })

  test('reports LF1015 for unclosed block and keeps plate wires scoped on plate.wires', () => {
    const unclosed = parseLineform('row {\n  a: box "A"\n')
    expect(unclosed.diagnostics.some((d) => d.code === 'LF1015')).toBe(true)
    expect(unclosed.spec.nodes).toHaveLength(1)

    const isoPlate = parseLineform(
      'p1: plate "P1" z=1 {\n  a: box "A"\n  b: box "B"\n  a#e -> b#w\n}',
    )
    expect(isoPlate.diagnostics).toHaveLength(0)
    expect(isoPlate.spec.wires).toBeUndefined()
    const plate = isoPlate.spec.nodes[0] as ShapeNodeSpec
    expect(plate.wires).toHaveLength(1)
    expect(plate.wires![0]).toMatchObject({ from: 'a#e', to: 'b#w' })
  })
})

describe('parseLineform — shapes, colors, themes, structured fields & sequence', () => {
  test('parses @theme/@accent/@port_labels, ANSI & custom colors, structured record/packet blocks', () => {
    const src = `
@theme catppuccin
@accent cyan
@port_labels false

row color=black badge="V2" {
  s: start color=green
  check: diamond "Valid?" color=yellow badge="GATE"
  pool: cards "Workers" color=blue align=start border=solid
  user: record "User" color=accent {
    id: "uuid" badge="PK" color=yellow detail="Primary key"
    email: "text"
    created_at
  }
  hdr: packet "ETCHFRM2" color="#e06c75" {
    magic: 16 color=blue badge="SYNC"
    ver: 8
    flags: 8 color=yellow detail="Bitmask"
    len: 32
  }
  e: end color=red port_labels
}

timeline: lanes ticks=["0ms", "8ms"] {
  gpu: lane "GPU" {
    work: bar "Render" from=0 to=5 color=green
    idle: region "Headroom" from=5 to=8 border=dashed color=black
  }
}

s -> check "init" curve=smooth color=green
check -> pool "ok" curve=smooth style=signal
dim s .. e "Span" color=cyan
mark orbit check r=2 color=yellow
`
    const { spec, diagnostics } = parseLineform(src)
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
    expect(strip_spans(rec!.fields)).toEqual([
      {
        name: 'id',
        type: 'uuid',
        badge: 'PK',
        color: 'yellow',
        detail: 'Primary key',
      },
      { name: 'email', type: 'text' },
      { name: 'created_at' },
    ])
    expect(strip_spans(pkt!.fields)).toEqual([
      { name: 'magic', bits: 16, color: 'blue', badge: 'SYNC' },
      { name: 'ver', bits: 8 },
      { name: 'flags', bits: 8, color: 'yellow', detail: 'Bitmask' },
      { name: 'len', bits: 32 },
    ])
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

  test('parses sequence container with ordered items, notes & structured alt/else/loop/opt frames', () => {
    const src = `
frame: sequence {
  ui:  box "UI Tree"
  l1:  box "L1 Layout" color=blue
  rdg: box "RDG" accent

  ui -> l1 "measure()"
  l1 -> l1 "resolve flex"
  note l1 "Dirty check"
  alt "dirty" {
    l1 -> rdg "compile pass" style=signal
    loop "each pass" {
      rdg -> rdg "draw"
    }
    rdg --> ui "frame ready"
  } else "cached" {
    opt "debug" {
      l1 -> ui "trace"
    }
    l1 --> ui "reuse list"
  } else {
    l1 --> ui "skip"
  }
}
`
    const { spec, diagnostics } = parseLineform(src)
    expect(diagnostics).toHaveLength(0)

    const seq = spec.nodes[0] as ContainerNodeSpec
    expect(seq.layout).toBe('sequence')
    expect(seq.id).toBe('frame')
    expect(seq.children).toHaveLength(3)

    const items = seq.items!
    expect(items.map((it) => it.itemType)).toEqual([
      'wire',
      'wire',
      'note',
      'frame',
    ])
    expect(items[0]).toMatchObject({
      itemType: 'wire',
      wire: { from: 'ui', to: 'l1', label: 'measure()' },
    })

    const altItem = items[3]!
    expect(altItem.itemType).toBe('frame')
    if (altItem.itemType === 'frame') {
      expect(altItem.frame.kind).toBe('alt')
      expect(altItem.frame.branches).toHaveLength(3)
      expect(altItem.frame.branches![0]!.label).toBe('dirty')
      expect(
        altItem.frame.branches![0]!.items.map((i) => i.itemType),
      ).toEqual(['wire', 'frame', 'wire'])
      expect(altItem.frame.branches![1]!.label).toBe('cached')
      expect(altItem.frame.branches![2]!.label).toBeUndefined()
    }
  })

  test('reports LF1012/LF1013 with fixes for mistyped theme, color, alias, unsafe CSS, legacy tone, curve, and state', () => {
    const src = [
      '@theme catpucin',
      'a: box "A" color=gren',
      'b: box "B" color=purple',
      'c: box "C" color="red; background:url(x)"',
      'd: box "D" tone=green',
      'e: circle state=init',
      'a -> b curve=smoth',
    ].join('\n')

    const { diagnostics } = parseLineform(src)
    const enumDiags = diagnostics.filter((d) => d.code === 'LF1012')
    expect(enumDiags).toHaveLength(6)

    expect(enumDiags[0]!.hint).toContain('catppuccin')
    expect(applyFix(src, enumDiags[0]!.fix!)).toContain('@theme catppuccin')

    expect(enumDiags[1]!.hint).toContain('green')
    expect(applyFix(src, enumDiags[1]!.fix!)).toContain('color=green')

    expect(enumDiags[2]!.hint).toContain('magenta')
    expect(applyFix(src, enumDiags[2]!.fix!)).toContain('color=magenta')

    expect(enumDiags[3]!.hint).toContain('ANSI color')

    const legacyToneDiag = diagnostics.find((d) => d.code === 'LF1013')!
    expect(legacyToneDiag.hint).toContain('color')
    expect(applyFix(src, legacyToneDiag.fix!)).toContain('color=green')

    expect(enumDiags[5]!.hint).toContain('smooth')
    expect(applyFix(src, enumDiags[5]!.fix!)).toContain('curve=smooth')
  })
})

describe('v0.2.0 ABCDE grammar rules & negative diagnostics', () => {
  test('allows keyword-named nodes (step:, note:, layer:, dim:) at top level and inside blocks', () => {
    const src = `
step: box "Step Node"
note: box "Note Node"
layer: box "Layer Node"
dim: box "Dim Node"
row {
  step: box "Inner Step"
  note: box "Inner Note"
  layer: box "Inner Layer"
  dim: box "Inner Dim"
}
`
    const { spec, diagnostics } = parseLineform(src)
    expect(diagnostics).toHaveLength(0)
    expect(spec.nodes.slice(0, 4).map((n) => n.id)).toEqual([
      'step',
      'note',
      'layer',
      'dim',
    ])
    const row = spec.nodes[4] as ContainerNodeSpec
    expect(row.children.map((n) => n.id)).toEqual([
      'step',
      'note',
      'layer',
      'dim',
    ])
  })

  test('rejects positional kind id, id= attr, [...] attr wrappers, camelCase attrs, and : in port objects with fixes', () => {
    const src = [
      'box api "API"',
      'group edge "Edge" { a: box "A" id=dup }',
      'b: box "B" [color=blue, accent]',
      'c: box "C" colSpan=2 rowSpan=1 rightOf=a portLabels=false',
      'd: box "D" ports=[{ id: "http", side: w }]',
    ].join('\n')

    const { diagnostics } = parseLineform(src)

    const posBox = diagnostics.find((d) =>
      d.message.includes("positional node ID 'api'"),
    )!
    expect(posBox.code).toBe('LF1010')
    expect(applyFix(src, posBox.fix!)).toContain('api: box "API"')

    const posGroup = diagnostics.find((d) =>
      d.message.includes("positional node ID 'edge'"),
    )!
    expect(posGroup.code).toBe('LF1010')
    expect(applyFix(src, posGroup.fix!)).toContain('edge: group "Edge"')

    const idAttr = diagnostics.find((d) =>
      d.message.includes("attribute 'id' is not allowed"),
    )!
    expect(idAttr.code).toBe('LF1013')

    const bracketAttr = diagnostics.find((d) =>
      d.message.includes("bracketed attribute wrappers '[...]'"),
    )!
    expect(bracketAttr.code).toBe('LF1010')

    const camelKeys = ['colSpan', 'rowSpan', 'rightOf', 'portLabels']
    const expectedSnakes = [
      'col_span',
      'row_span',
      'right_of',
      'port_labels',
    ]
    for (let i = 0; i < camelKeys.length; i += 1) {
      const diag = diagnostics.find((d) =>
        d.message.includes(`'${camelKeys[i]}'`),
      )!
      expect(diag.code).toBe('LF1013')
      expect(diag.hint).toContain(expectedSnakes[i]!)
      expect(applyFix(src, diag.fix!)).toContain(expectedSnakes[i]!)
    }

    const colonDiags = diagnostics.filter((d) =>
      d.message.includes("object entries use '=' instead of ':'"),
    )
    expect(colonDiags).toHaveLength(2)
    expect(colonDiags[0]!.code).toBe('LF1011')
    expect(applyFix(src, colonDiags[0]!.fix!)).toContain('id= "http"')
  })

  test('rejects removed bare top-level directives, @ directives inside blocks, and positional @step captions', () => {
    const src = [
      'title "Old Title"',
      'theme nord',
      'grid [20, 12]',
      'label="Old Caption"',
      'layer ops "Ops"',
      'step "S1" focus=[a]',
      '@step "S2" focus=[a] "Trailing caption"',
      '@label "Renamed"',
      '@grid [10, 10]',
      'row {',
      '  @theme nord',
      '  a: box "A"',
      '}',
    ].join('\n')

    const { diagnostics } = parseLineform(src)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1010' &&
          d.fix?.replacement === '@title' &&
          applyFix(src, d.fix).includes('@title "Old Title"'),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) => d.code === 'LF1010' && d.fix?.replacement === '@theme',
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) => d.code === 'LF1010' && d.fix?.replacement === '@canvas',
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) => d.code === 'LF1010' && d.fix?.replacement === '@caption',
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) => d.code === 'LF1010' && d.fix?.replacement === '@layer',
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) => d.code === 'LF1010' && d.fix?.replacement === '@step',
      ),
    ).toBe(true)

    const trailingCap = diagnostics.find((d) =>
      d.message.includes("positional caption on '@step'"),
    )!
    expect(trailingCap.code).toBe('LF1010')
    expect(applyFix(src, trailingCap.fix!)).toContain(
      'caption="Trailing caption"',
    )

    expect(
      diagnostics.some((d) =>
        d.message.includes("directives starting with '@' are only allowed"),
      ),
    ).toBe(true)
  })

  test('rejects fields=[...], legacy note=, participant, start/end labels, per-kind invalid attrs, and invalid { ... } blocks', () => {
    const src = [
      'u: record "Users" fields=["id: uuid"]',
      'p: packet "Pkt" { ver }',
      'a: box "A" note="Old sub" from=0 to=4',
      'b: bar "B" from=0 to=4 z=2',
      's: start "Go"',
      'e: end sub="Stop"',
      'p1: participant "User"',
      'row cols=3 { x: box "X" }',
      'g: group "G" ticks=[0, 1] { y: box "Y" }',
      'bad: box "Bad" { z: box "Nested" }',
    ].join('\n')

    const { diagnostics } = parseLineform(src)

    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1013' && d.message.includes("attribute 'fields'"),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1011' && d.message.includes("requires ': <bits>'"),
      ),
    ).toBe(true)

    const noteDiag = diagnostics.find((d) =>
      d.message.includes("unknown attribute 'note'"),
    )!
    expect(noteDiag.code).toBe('LF1013')
    expect(noteDiag.hint).toContain('sub')
    expect(applyFix(src, noteDiag.fix!)).toContain('sub="Old sub"')

    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1013' &&
          d.message.includes("unknown attribute 'from' on shape 'box'"),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1013' &&
          d.message.includes("unknown attribute 'z' on shape 'bar'"),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1013' &&
          d.message.includes("'start' cannot have a label") &&
          d.hint?.includes('chip'),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1013' &&
          d.message.includes("'end' cannot have a subtitle") &&
          d.hint?.includes('chip'),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1010' &&
          d.message.includes("'participant'") &&
          d.hint?.includes('box'),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1013' &&
          d.message.includes("unknown attribute 'cols' on container 'row'"),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1013' &&
          d.message.includes(
            "unknown attribute 'ticks' on container 'group'",
          ),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1010' &&
          d.message.includes(
            "shape 'box' does not accept a '{ ... }' block",
          ),
      ),
    ).toBe(true)
  })

  test('parses @style blocks and scoped note/dim/mark inside containers', () => {
    const src = `
@style service {
  color=blue
  fill=dots
  badge="SVC"
}
edge: group "Edge" {
  a: box "A" use=service
  b: box "B" use=[service]
  a -> b
  note a "Entry" side=n
  dim a#w .. b#e "Span"
  mark target b r=1.5
}
`
    const { spec, diagnostics } = parseLineform(src)
    expect(diagnostics).toHaveLength(0)
    expect(spec.styles).toHaveLength(1)
    expect(spec.styles![0]).toMatchObject({
      name: 'service',
      color: 'blue',
      fill: 'dots',
      badge: 'SVC',
    })
    const grp = spec.nodes[0] as ContainerNodeSpec
    expect(grp.notes).toHaveLength(1)
    expect(grp.dims).toHaveLength(1)
    expect(grp.marks).toHaveLength(1)
  })
})

describe('formatLineform round-trip & idempotency', () => {
  test('round-trips a rich LineformSpec losslessly with canonical v0.2.0 syntax', () => {
    const original: LineformSpec = {
      title: 'Edge Pipeline',
      caption: 'REV 2',
      variant: 'technical',
      projection: 'plan',
      canvas: [20, 12],
      origin: [1, 1],
      seed: 7,
      styles: [{ name: 'svc', color: 'blue', fill: 'grid', badge: 'DMZ' }],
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
              use: ['svc'],
              children: [
                {
                  nodeType: 'shape',
                  shape: 'box',
                  id: 'waf',
                  label: 'WAF',
                  sub: 'L7 filter',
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
          to: 'db#w',
          arrow: 'end',
          style: 'signal',
          label: 'SQL',
        },
      ],
      dims: [{ from: 'edge.waf#w', to: 'db#e', label: '10u', offset: -1 }],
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

    const formatted = formatLineform(original)
    expect(formatted).toContain('@title "Edge Pipeline"')
    expect(formatted).toContain('@caption "REV 2"')
    expect(formatted).toContain('@canvas [20, 12]')
    expect(formatted).toContain('@style svc')
    expect(formatted).not.toContain('label "Standalone label" []')

    const reparsed = parseLineform(formatted)
    expect(reparsed.diagnostics).toHaveLength(0)
    expect(strip_spans(reparsed.spec)).toEqual(original)
    expect(formatLineform(reparsed.spec)).toBe(formatted)
  })

  test('round-trips and is idempotent across all v0.2.0 ABCDE constructs', () => {
    const src = `
@title "v0.2.0 Showcase"
@caption "FIG 2"
@theme tokyo-night
@accent "#C88DA5"
@port_labels false

@style card {
  color=blue
  badge="SCHEMA"
}

@layer obs "Observability" visible=false

row use=card {
  user: record "User" color=green {
    id: "uuid" color=yellow badge="PK" detail="Primary key"
    email: "text"
    created_at
  }
  hdr: packet "Frame" color="#e06c75" {
    magic: 16 color=blue badge="HDR"
    ver: 8
  }
  gate: diamond "Branch" color=yellow align=center
  workers: cards "Workers" border=solid sub="pool"
  s: start
  e: end
  r: region "Zone" border=dashed color=black
  note gate "Decision" side=n
}

flow: sequence {
  ui: box "UI"
  rdg: box "RDG" accent
  ui -> rdg "render" curve=smooth color=cyan
  alt "dirty" {
    rdg --> ui "present"
  } else "clean" {
    rdg --> ui "skip"
  } else {
    ui <--> rdg "ping"
  }
  loop "frame" {
    opt "metrics" {
      rdg -> rdg "sample"
    }
  }
}

tl: lanes ticks=["0ms", "8ms"] {
  phase "Budget" from=0 to=8 accent
  cpu: lane "CPU" {
    w1: bar "Work" from=0 to=4
  }
  gpu: lane "GPU" {
    w2: bar "Draw" from=4 to=8
  }
  ov: region "Active" from=2 to=6 lanes=[cpu, gpu]
}

user.id#e -> hdr#w "fk"
s <-- e "reset"
dim user#w .. hdr#e "Schema" color=black
mark cross gate color=yellow
@step s1 "Overview" focus=[user, hdr] layers=[obs] caption="Full schema"
`
    const first = parseLineform(src)
    expect(first.diagnostics).toHaveLength(0)

    const formatted1 = formatLineform(first.spec)
    expect(formatted1).toContain('@theme tokyo-night')
    expect(formatted1).toContain('@accent "#C88DA5"')
    expect(formatted1).toContain('@style card')
    expect(formatted1).toContain('s: start')
    expect(formatted1).toContain('e: end')
    expect(formatted1).not.toContain('circle state=initial')
    expect(formatted1).not.toContain('circle state=terminal')
    expect(formatted1).toContain('-->')
    expect(formatted1).toContain('<--')
    expect(formatted1).toContain('<-->')
    expect(formatted1).toContain('lanes=[cpu, gpu]')

    const second = parseLineform(formatted1)
    expect(second.diagnostics).toHaveLength(0)
    expect(strip_spans(second.spec)).toEqual(strip_spans(first.spec))

    const formatted2 = formatLineform(second.spec)
    expect(formatted2).toBe(formatted1)
  })
})

describe('additive v0.4 DSL — @grid, @symbol, axis, 2.5D iso, assets & wire/card refinements', () => {
  test('parses @grid, @symbol, 2.5D plane/depth/wall, lines/mono/radius/divider, icon/art, and wire markers', () => {
    const src = `
@projection iso
@grid iso dashed
@symbol clock path="M12 6v6l4 2" view_box="0 0 24 24"
@symbol "si:aws" path="M2 12h20"

@style iso_card {
  depth=2
  wall=layered
  mono
  radius=sharp
  divider
  mid=chevron
  start=dot
  end=dot
}

row {
  screen: plate "Editor" z=2 plane=xz depth=1.5 wall=solid fill=lines radius=sharp icon="clock" art="editor-mockup" {
    inner: box "Code" mono divider radius=pill icon="si:aws"
  }
  cube: box "Clock" plane=yz depth=3 wall=dots
  grp: group "Tier" radius=default icon="clock" art="grid-bg" {
    db: store "DB" icon="clock"
    deck: cards "Workers" divider
    pill: chip ".timeWindow()" mono radius=pill icon="clock"
  }
}

cube -> screen style=dotted mid=dot start=none end=dot
cube --> grp mid=chevron start=dot end=arrow
`
    const { spec, diagnostics } = parseLineform(src)
    expect(diagnostics).toHaveLength(0)
    expect(spec.grid).toEqual({ mode: 'iso', dashed: true })
    const symbols = spec.symbols!
    expect(symbols.clock).toMatchObject({
      name: 'clock',
      path: 'M12 6v6l4 2',
      viewBox: '0 0 24 24',
    })
    expect(symbols['si:aws']).toMatchObject({
      name: 'si:aws',
      path: 'M2 12h20',
    })
    expect(spec.styles![0]).toMatchObject({
      name: 'iso_card',
      depth: 2,
      wall: 'layered',
      mono: true,
      radius: 'sharp',
      divider: true,
      mid: 'chevron',
      start: 'dot',
      end: 'dot',
    })

    const row = spec.nodes[0] as ContainerNodeSpec
    const screen = row.children[0] as ShapeNodeSpec
    expect(screen).toMatchObject({
      shape: 'plate',
      plane: 'xz',
      depth: 1.5,
      wall: 'solid',
      fill: 'lines',
      radius: 'sharp',
      icon: 'clock',
      art: 'editor-mockup',
    })
    const inner = screen.children![0] as ShapeNodeSpec
    expect(inner).toMatchObject({
      mono: true,
      divider: true,
      radius: 'pill',
      icon: 'si:aws',
    })
    const cube = row.children[1] as ShapeNodeSpec
    expect(cube).toMatchObject({ plane: 'yz', depth: 3, wall: 'dots' })

    const grp = row.children[2] as ContainerNodeSpec
    expect(grp).toMatchObject({
      radius: 'default',
      icon: 'clock',
      art: 'grid-bg',
    })

    const wires = spec.wires!
    expect(wires[0]).toMatchObject({
      style: 'dotted',
      mid: 'dot',
      start: 'none',
      end: 'dot',
    })
    expect(wires[1]).toMatchObject({
      style: 'dashed',
      mid: 'chevron',
      start: 'dot',
      end: 'arrow',
    })
  })

  test('parses calibrated 1D axis shapes and #tick / #stop attachments on wires and anchors', () => {
    const src = `
manual {
  utc: axis from=0 to=24 step=4 unit="UTC" arrow=end length=16
  scale: axis stops=["Visual", "DSL", "Code"] dir=lr arrow=both
  wrapped: axis ticks=[20, 0, 4, 8, 12, 16, 20, 24] labels=["20", "00", "04", "08", "12", "16", "20", "24"] dir=tb
  tokyo: box "09:00" above=utc#00 divider
  london: box "09:00" below=utc#08
  ny: box "09:00" below=utc#17.5
  dsl_card: box "DSL" below=scale#dsl
  first_card: box "First" above=scale#0
  mid_card: box "Mid" between=[utc#00, utc#12]
}
tokyo --> utc#00 style=dotted end=dot
london --> utc#08 style=dotted end=dot
ny --> utc#17.5 style=dotted end=dot
dsl_card -> scale#dsl
first_card -> scale#0
dim utc#00 .. utc#12 "12h"
note utc#08 "London"
`
    const { spec, diagnostics } = parseLineform(src)
    expect(diagnostics).toHaveLength(0)

    const manual = spec.nodes[0] as ContainerNodeSpec
    const [
      utc,
      scale,
      wrapped,
      tokyo,
      london,
      ny,
      dslCard,
      firstCard,
      mid,
    ] = manual.children as ShapeNodeSpec[]
    expect(utc).toMatchObject({
      shape: 'axis',
      from: 0,
      to: 24,
      step: 4,
      unit: 'UTC',
      arrow: 'end',
      length: 16,
    })
    expect(scale).toMatchObject({
      shape: 'axis',
      stops: ['Visual', 'DSL', 'Code'],
      dir: 'lr',
      arrow: 'both',
    })
    expect(wrapped).toMatchObject({
      shape: 'axis',
      ticks: [20, 0, 4, 8, 12, 16, 20, 24],
      labels: ['20', '00', '04', '08', '12', '16', '20', '24'],
      dir: 'tb',
    })
    expect(tokyo!.anchor!.above).toBe('utc#00')
    expect(london!.anchor!.below).toBe('utc#08')
    expect(ny!.anchor!.below).toBe('utc#17.5')
    expect(dslCard!.anchor!.below).toBe('scale#dsl')
    expect(firstCard!.anchor!.above).toBe('scale#0')
    expect(mid!.anchor!.between).toEqual(['utc#00', 'utc#12'])

    expect(spec.wires!.map((w) => w.to)).toEqual([
      'utc#00',
      'utc#08',
      'utc#17.5',
      'scale#dsl',
      'scale#0',
    ])
    expect(spec.dims![0]).toMatchObject({ from: 'utc#00', to: 'utc#12' })
    expect(spec.notes![0]).toMatchObject({ to: 'utc#08', text: 'London' })
  })

  test('rejects unsafe @symbol path/view_box (LF1016), invalid @grid, non-positive depth/step/length, and disallowed attrs', () => {
    const src = [
      '@grid isoo',
      '@symbol bad_xml path="<path d=M0 0/>"',
      '@symbol bad_vb path="M0 0h10" view_box="bad"',
      '@symbol no_path',
      '@symbol dup path="M0 0h10"',
      '@symbol dup path="M0 0v10"',
      'a: box "A" depth=0 wall=brick radius=-4',
      'b: box "B" chrome=window shadow=dots',
      'p: plate "P" chrome=window shadow=soft',
      'g: group "G" chrome=window shadow=dots { x: box "X" }',
      'c: chip "C" plane=xz divider',
      '@style bad { chrome=window shadow=dots }',
      'u: axis from=0 to=10 step=0 length=-2',
    ].join('\n')

    const { diagnostics } = parseLineform(src)
    expect(
      diagnostics.some(
        (d) => d.code === 'LF1012' && d.hint?.includes('iso'),
      ),
    ).toBe(true)
    expect(diagnostics.filter((d) => d.code === 'LF1016')).toHaveLength(2)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1011' && d.message.includes("requires a 'path'"),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF2013' &&
          d.message.includes("duplicate @symbol 'dup'"),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1012' &&
          d.message.includes("attribute 'depth' expects a positive number"),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1013' &&
          d.message.includes("unknown attribute 'plane' on shape 'chip'"),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1013' &&
          d.message.includes("unknown attribute 'chrome' on shape 'box'"),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1013' &&
          d.message.includes("unknown attribute 'shadow' on shape 'box'"),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1013' &&
          d.message.includes(
            "unknown attribute 'chrome' on container 'group'",
          ),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1013' &&
          d.message.includes(
            "unknown attribute 'shadow' on container 'group'",
          ),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1013' &&
          d.message.includes("unknown attribute 'chrome' on @style"),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1013' &&
          d.message.includes("unknown attribute 'shadow' on @style"),
      ),
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.code === 'LF1012' &&
          d.message.includes("attribute 'step' expects a positive number"),
      ),
    ).toBe(true)
  })

  test('round-trips and is idempotent across all new directives, axis, 2.5D iso, assets, and wire/card attrs', () => {
    const src = `
@projection iso
@grid iso dashed

@symbol clock path="M12 6v6l4 2" view_box="0 0 24 24"
@symbol "si:aws" path="M2 12h20"

@style card {
  depth=2
  wall=solid
  mono
  radius=pill
  divider
  mid=dot
  start=dot
  end=dot
}

manual {
  utc: axis from=0 to=24 step=4 unit="UTC" dir=lr arrow=end length=16
  scale: axis stops=["Visual", "DSL", "Code"] arrow=both
  wrapped: axis ticks=[20, 0, 4, 8] labels=["20", "00", "04", "08"]
  screen: plate "Editor" z=2 plane=xz depth=1.5 wall=layered fill=lines radius=sharp icon="clock" art="editor-mockup" {
    card: box "09:00" mono divider radius=8 icon="si:aws"
  }
  tokyo: box "Tokyo" above=utc#00 mono=false divider=false
  dsl_card: box "DSL" below=scale#dsl
  grp: group "Cluster" radius=default icon="clock" {
    db: store "DB"
  }
}

tokyo -- utc#00 style=dotted end=dot
dsl_card -> scale#dsl mid=chevron start=dot end=arrow
`
    const first = parseLineform(src)
    expect(first.diagnostics).toHaveLength(0)

    const formatted1 = formatLineform(first.spec)
    expect(formatted1).toContain('@grid iso dashed')
    expect(formatted1).toContain(
      '@symbol clock path="M12 6v6l4 2" view_box="0 0 24 24"',
    )
    expect(formatted1).toContain('@symbol "si:aws" path="M2 12h20"')
    expect(formatted1).toContain('ticks=[20, 0, 4, 8]')
    expect(formatted1).toContain('above=utc#00')
    expect(formatted1).toContain('style=dotted end=dot')
    expect(formatted1).toContain('mid=chevron start=dot end=arrow')
    expect(formatted1).toContain('mono=false')
    expect(formatted1).toContain('divider=false')

    const second = parseLineform(formatted1)
    expect(second.diagnostics).toHaveLength(0)
    expect(strip_spans(second.spec)).toEqual(strip_spans(first.spec))
    expect(formatLineform(second.spec)).toBe(formatted1)
  })
})
