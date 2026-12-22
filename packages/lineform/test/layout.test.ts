import { describe, expect, test } from 'bun:test'

import type {
  AnalyzedLineform,
  LineformAnalysis,
  Point,
  ResolvedContainerNode,
  ResolvedDim,
  ResolvedMark,
  ResolvedNode,
  ResolvedNote,
  ResolvedPortSpec,
  ResolvedShapeNode,
  ResolvedWire,
  ShapeKind,
} from '#src/ir'
import {
  MARGIN,
  RECORD_HEADER_H,
  RECORD_ROW_H,
  UNIT,
  layoutLineform,
  measureShapeSize,
} from '#src/layout'

const EMPTY_ANALYSIS: LineformAnalysis = {
  staticOnly: true,
  hasAnimations: false,
  hasSignals: false,
  hasIso: false,
  hasSteps: false,
  hasLayers: false,
  hasLinks: false,
  hasDetails: false,
  usedPatterns: [],
  usedMarkers: [],
  usedShapes: [],
  usedColors: [],
  hasSequence: false,
  hasSmoothCurves: false,
  nodeCount: 0,
  wireCount: 0,
  groupCount: 0,
  routingComplexity: 'trivial',
}

function shape(
  scopedId: string,
  kind: ShapeKind = 'box',
  extra: Partial<ResolvedShapeNode> = {},
): ResolvedShapeNode {
  return {
    nodeType: 'shape',
    shape: kind,
    scopedId,
    shortId: scopedId.split('.').at(-1) ?? scopedId,
    fill: 'none',
    accent: false,
    ports: [],
    children: [],
    ...extra,
  }
}

function container(
  scopedId: string,
  layout: ResolvedContainerNode['layout'],
  children: readonly ResolvedNode[],
  extra: Partial<ResolvedContainerNode> = {},
): ResolvedContainerNode {
  return {
    nodeType: 'container',
    layout,
    scopedId,
    shortId: scopedId.split('.').at(-1) ?? scopedId,
    children,
    fill: 'none',
    accent: false,
    ports: [],
    ...extra,
  }
}

function wire(
  id: string,
  fromId: string,
  toId: string,
  extra: Partial<ResolvedWire> = {},
): ResolvedWire {
  return {
    id,
    from: { raw: fromId, nodeId: fromId },
    to: { raw: toId, nodeId: toId },
    style: 'line',
    arrow: 'end',
    accent: false,
    ...extra,
  }
}

function index_tree(
  nodes: readonly ResolvedNode[],
  map: Map<string, ResolvedNode>,
): void {
  for (const node of nodes) {
    map.set(node.scopedId, node)
    index_tree(node.children, map)
  }
}

interface _BuildOpts {
  readonly projection?: 'plan' | 'iso'
  readonly canvas?: Point
  readonly origin?: Point
  readonly wires?: readonly ResolvedWire[]
  readonly dims?: readonly ResolvedDim[]
  readonly notes?: readonly ResolvedNote[]
  readonly marks?: readonly ResolvedMark[]
}

function make_analyzed(
  nodes: readonly ResolvedNode[],
  opts: _BuildOpts = {},
): AnalyzedLineform {
  const nodeIndex = new Map<string, ResolvedNode>()
  index_tree(nodes, nodeIndex)
  const full = {
    projection: 'plan' as const,
    wires: [] as readonly ResolvedWire[],
    dims: [] as readonly ResolvedDim[],
    notes: [] as readonly ResolvedNote[],
    marks: [] as readonly ResolvedMark[],
    ...opts,
  }
  return {
    spec: { nodes: [] },
    variant: 'draft',
    projection: full.projection,
    seed: 1,
    nodes,
    nodeIndex,
    shortIdIndex: new Map(),
    wires: full.wires,
    dims: full.dims,
    notes: full.notes,
    marks: full.marks,
    steps: [],
    layers: [],
    analysis: {
      ...EMPTY_ANALYSIS,
      hasIso: full.projection === 'iso',
      nodeCount: nodeIndex.size,
      wireCount: full.wires.length,
    },
    diagnostics: [],
    ...(full.canvas ? { canvas: full.canvas } : {}),
    ...(full.origin ? { origin: full.origin } : {}),
  }
}

function must<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error(`missing ${label}`)
  return value
}

function find_part(scene: ReturnType<typeof layoutLineform>, id: string) {
  const part = scene.parts.find((p) => p.scopedId === id)
  if (!part) throw new Error(`missing part ${id}`)
  return part
}

describe('intrinsic measurement', () => {
  test('measures all 8 shapes snapped to 0.5 grid units and respects explicit size', () => {
    const kinds: readonly ShapeKind[] = [
      'box',
      'plate',
      'store',
      'bus',
      'chip',
      'circle',
      'bar',
      'label',
    ]
    for (const kind of kinds) {
      const [w, h] = measureShapeSize(
        shape(`s-${kind}`, kind, { label: 'Node' }),
      )
      expect(w * 2).toBe(Math.round(w * 2))
      expect(h * 2).toBe(Math.round(h * 2))
      expect(w).toBeGreaterThan(0)
      expect(h).toBeGreaterThan(0)
    }

    const explicit = measureShapeSize(
      shape('fixed', 'box', {
        label: 'Very Long Label Text',
        size: [3, 1.5],
      }),
    )
    expect(explicit).toEqual([3, 1.5])
  })

  test('expands shape dimensions for long labels, notes, and many ports', () => {
    const narrow = measureShapeSize(shape('a', 'box', { label: 'A' }))
    const wide = measureShapeSize(
      shape('b', 'box', {
        label: 'Authentication Gateway Service',
        sub: 'v2',
      }),
    )
    expect(wide[0]).toBeGreaterThan(narrow[0])
    expect(wide[1]).toBeGreaterThan(narrow[1])

    const ports: ResolvedPortSpec[] = [
      { id: 'p1', side: 'w' },
      { id: 'p2', side: 'w' },
      { id: 'p3', side: 'w' },
      { id: 'p4', side: 'w' },
    ]
    const withPorts = measureShapeSize(shape('c', 'chip', { ports }))
    expect(withPorts[1]).toBeGreaterThanOrEqual(4)
  })
})

describe('linear containers (row & col)', () => {
  test('row lays out horizontally with gap and center/stretch alignment', () => {
    const root = container(
      'r',
      'row',
      [
        shape('a', 'box', { size: [4, 2] }),
        shape('b', 'box', { size: [4, 4] }),
      ],
      { gap: 2, align: 'center' },
    )
    const scene = layoutLineform(make_analyzed([root]))
    const a = find_part(scene, 'a')
    const b = find_part(scene, 'b')
    expect(b.rect.x - (a.rect.x + a.rect.w)).toBe(2 * UNIT)
    expect(a.rect.y + a.rect.h / 2).toBe(b.rect.y + b.rect.h / 2)

    const stretched = layoutLineform(
      make_analyzed([{ ...root, align: 'stretch' }]),
    )
    expect(find_part(stretched, 'a').rect.h).toBe(4 * UNIT)
  })

  test('row supports justify=between and wrap', () => {
    const spaced = container(
      'r',
      'row',
      [
        shape('a', 'box', { size: [4, 2] }),
        shape('b', 'box', { size: [4, 2] }),
      ],
      { size: [20, 2], justify: 'between' },
    )
    const s1 = layoutLineform(make_analyzed([spaced]))
    expect(find_part(s1, 'b').rect.x - find_part(s1, 'a').rect.x).toBe(
      16 * UNIT,
    )

    const wrapped = container(
      'w',
      'row',
      [
        shape('a', 'box', { size: [6, 2] }),
        shape('b', 'box', { size: [6, 2] }),
        shape('c', 'box', { size: [6, 2] }),
      ],
      { size: [14, 2], gap: 1, wrap: true },
    )
    const s2 = layoutLineform(make_analyzed([wrapped]))
    expect(find_part(s2, 'c').rect.y).toBeGreaterThan(
      find_part(s2, 'a').rect.y,
    )
  })
})

describe('grid container', () => {
  test('handles cols, colSpan, rowSpan, and automatic track sizing', () => {
    const root = container(
      'g',
      'grid',
      [
        shape('header', 'box', { size: [4, 2], colSpan: 2 }),
        shape('side', 'box', { size: [3, 2], rowSpan: 2 }),
        shape('top', 'box', { size: [5, 2] }),
        shape('bot', 'box', { size: [5, 2] }),
      ],
      { cols: 2, gap: 1, align: 'stretch' },
    )
    const scene = layoutLineform(make_analyzed([root]))
    const header = find_part(scene, 'header')
    const side = find_part(scene, 'side')
    const top = find_part(scene, 'top')
    const bot = find_part(scene, 'bot')

    expect(header.rect.w).toBe((3 + 5 + 1) * UNIT)
    expect(side.rect.h).toBe((2 + 2 + 1) * UNIT)
    expect(top.rect.x).toBe(side.rect.x + side.rect.w + UNIT)
    expect(bot.rect.y).toBe(top.rect.y + top.rect.h + UNIT)
  })
})

describe('group container and arbitrary nesting', () => {
  test('emits group frame with header room and supports targeting by wires', () => {
    const grp = container(
      'edge',
      'group',
      [shape('edge.waf', 'box', { size: [4, 2] })],
      { label: 'Edge', badge: 'DMZ', padding: 1, border: 'dashed' },
    )
    const root = container(
      'r',
      'row',
      [grp, shape('db', 'store', { size: [4, 2] })],
      {
        gap: 3,
      },
    )
    const scene = layoutLineform(
      make_analyzed([root], { wires: [wire('w1', 'edge', 'db')] }),
    )
    expect(scene.groups).toHaveLength(1)
    const [groupPart] = scene.groups
    const gp = must(groupPart, 'group')
    expect(gp.isGroup).toBe(true)
    expect(gp.badge).toBe('DMZ')
    const waf = find_part(scene, 'edge.waf')
    expect(waf.rect.y).toBeGreaterThan(gp.rect.y + UNIT)
    expect(scene.wires).toHaveLength(1)
    const [w1] = scene.wires
    expect(must(w1, 'wire').ends).toEqual(['edge', 'db'])
  })

  test('nests auto inside group inside row cleanly', () => {
    const dag = container(
      'pipe',
      'auto',
      [
        shape('a', 'box', { size: [4, 2] }),
        shape('b', 'box', { size: [4, 2] }),
      ],
      { dir: 'lr', gap: 2 },
    )
    const grp = container('g', 'group', [dag], {
      label: 'Pipeline',
      padding: 1,
    })
    const root = container(
      'r',
      'row',
      [grp, shape('sink', 'store', { size: [4, 2] })],
      {
        gap: 2,
      },
    )
    const scene = layoutLineform(
      make_analyzed([root], {
        wires: [wire('w1', 'a', 'b'), wire('w2', 'b', 'sink')],
      }),
    )
    const a = find_part(scene, 'a')
    const b = find_part(scene, 'b')
    const sink = find_part(scene, 'sink')
    expect(b.rect.x).toBeGreaterThan(a.rect.x + a.rect.w)
    expect(sink.rect.x).toBeGreaterThan(b.rect.x + b.rect.w)
  })

  test('nests auto inside manual container cleanly', () => {
    const dag = container(
      'sub',
      'auto',
      [
        shape('x', 'box', { size: [3, 2] }),
        shape('y', 'box', { size: [3, 2] }),
      ],
      { dir: 'tb', gap: 1 },
    )
    const root = container('m', 'manual', [
      shape('anchor', 'box', { at: [0, 0], size: [4, 2] }),
      { ...dag, anchor: { rightOf: 'anchor', gap: 3 } },
    ])
    const scene = layoutLineform(
      make_analyzed([root], { wires: [wire('w1', 'x', 'y')] }),
    )
    const anchor = find_part(scene, 'anchor')
    const x = find_part(scene, 'x')
    const y = find_part(scene, 'y')
    expect(x.rect.x).toBe(anchor.rect.x + anchor.rect.w + 3 * UNIT)
    expect(y.rect.y).toBeGreaterThan(x.rect.y + x.rect.h)
  })
})

describe('lanes timeline container', () => {
  test('aligns headers, emits calibrated axis mark, and places bars by from/to', () => {
    const timeline = container(
      'tl',
      'lanes',
      [
        container(
          'cpu',
          'lane',
          [
            shape('parse', 'bar', { from: 0, to: 10, label: 'Parse' }),
            shape('route', 'bar', { from: 15, to: 30, label: 'Route' }),
          ],
          { label: 'CPU' },
        ),
        container(
          'gpu',
          'lane',
          [shape('shade', 'bar', { from: 10, to: 25, label: 'Shade' })],
          { label: 'GPU' },
        ),
      ],
      { ticks: ['0ms', '10ms', '20ms', '30ms'] },
    )
    const scene = layoutLineform(make_analyzed([timeline]))
    const parseBar = find_part(scene, 'parse')
    const routeBar = find_part(scene, 'route')
    const shadeBar = find_part(scene, 'shade')

    expect(parseBar.rect.x).toBeLessThan(shadeBar.rect.x)
    expect(shadeBar.rect.x).toBeLessThan(routeBar.rect.x)
    expect(shadeBar.rect.y).toBeGreaterThan(parseBar.rect.y)

    const axis = must(
      scene.marks.find((m) => m.kind === 'axis'),
      'axis mark',
    )
    expect(axis.ticks).toHaveLength(4)
    expect(axis.ticks[0]?.label).toBe('0ms')
    expect(axis.ticks[3]?.label).toBe('30ms')

    const header = must(
      scene.parts.find((p) => p.label === 'CPU'),
      'CPU header',
    )
    expect(header.shape).toBe('label')
    expect(header.rect.x).toBeLessThan(parseBar.rect.x)
  })

  test('auto-stacks overlapping bars inside a single lane onto separate sub-rows', () => {
    const tl = container(
      'tl',
      'lanes',
      [
        container(
          'l1',
          'lane',
          [
            shape('b1', 'bar', { from: 0, to: 10 }),
            shape('b2', 'bar', { from: 4, to: 12 }),
          ],
          { label: 'Worker' },
        ),
      ],
      { ticks: ['0', '5', '10', '15'] },
    )
    const scene = layoutLineform(make_analyzed([tl]))
    const b1 = find_part(scene, 'b1')
    const b2 = find_part(scene, 'b2')
    expect(b2.rect.y).toBeGreaterThan(b1.rect.y)
  })
})

describe('isometric stack and nested plate children', () => {
  test('auto-elevates plates with dz, computes plane transform and drop, and maps nested row onto plate', () => {
    const topPlate = shape('compute', 'plate', {
      label: 'Compute',
      children: [
        container(
          'row1',
          'row',
          [
            shape('cpu', 'chip', { size: [3, 2], label: 'CPU' }),
            shape('ram', 'store', { size: [3, 2], label: 'RAM' }),
          ],
          { gap: 1 },
        ),
      ],
    })
    const basePlate = shape('net', 'plate', {
      label: 'Network',
      size: [8, 6],
    })
    const stackNode = container('st', 'stack', [basePlate, topPlate], {
      dz: 4,
    })

    const scene = layoutLineform(
      make_analyzed([stackNode], { projection: 'iso' }),
    )
    expect(scene.iso).toBe(true)

    const net = find_part(scene, 'net')
    const compute = find_part(scene, 'compute')
    const cpu = find_part(scene, 'cpu')
    const ram = find_part(scene, 'ram')

    expect(net.z).toBe(0)
    expect(compute.z).toBe(4)
    expect(net.drop).toBeCloseTo(0.45 * UNIT, 3)
    expect(compute.plane).toContain('matrix(0.866 0.5 -0.866 0.5 0 0)')
    expect(cpu.plane).toBe(compute.plane)
    expect(ram.plane).toBe(compute.plane)
    expect(ram.rect.x).toBeGreaterThan(cpu.rect.x)
    // Every nested child floor rect stays 100% inside its parent plate rect
    for (const child of [cpu, ram]) {
      expect(child.rect.x).toBeGreaterThanOrEqual(compute.rect.x)
      expect(child.rect.y).toBeGreaterThanOrEqual(compute.rect.y)
      expect(child.rect.x + child.rect.w).toBeLessThanOrEqual(
        compute.rect.x + compute.rect.w,
      )
      expect(child.rect.y + child.rect.h).toBeLessThanOrEqual(
        compute.rect.y + compute.rect.h,
      )
    }
  })
})

describe('auto (Sugiyama) DAG layout', () => {
  test('assigns longest-path ranks, handles cycles, and extracts descendant edges', () => {
    const g1 = container('g1', 'group', [
      shape('g1.a', 'box', { size: [4, 2] }),
    ])
    const g2 = container('g2', 'group', [
      shape('g2.b', 'box', { size: [4, 2] }),
    ])
    const c = shape('c', 'box', { size: [4, 2] })
    const dag = container('dag', 'auto', [g1, g2, c], { dir: 'lr', gap: 2 })

    const scene = layoutLineform(
      make_analyzed([dag], {
        wires: [
          wire('w1', 'g1.a', 'g2.b'),
          wire('w2', 'g2.b', 'c'),
          wire('w3', 'c', 'g1.a'),
        ],
      }),
    )
    const a = find_part(scene, 'g1.a')
    const b = find_part(scene, 'g2.b')
    const cp = find_part(scene, 'c')
    expect(b.rect.x).toBeGreaterThan(a.rect.x)
    expect(cp.rect.x).toBeGreaterThan(b.rect.x)
  })

  test('supports tb, rl, and bt directions', () => {
    const nodes = [
      shape('a', 'box', { size: [4, 2] }),
      shape('b', 'box', { size: [4, 2] }),
    ]
    const wires = [wire('w', 'a', 'b')]
    const tb = layoutLineform(
      make_analyzed([container('d', 'auto', nodes, { dir: 'tb' })], {
        wires,
      }),
    )
    expect(find_part(tb, 'b').rect.y).toBeGreaterThan(
      find_part(tb, 'a').rect.y,
    )

    const rl = layoutLineform(
      make_analyzed([container('d', 'auto', nodes, { dir: 'rl' })], {
        wires,
      }),
    )
    expect(find_part(rl, 'b').rect.x).toBeLessThan(
      find_part(rl, 'a').rect.x,
    )

    const bt = layoutLineform(
      make_analyzed([container('d', 'auto', nodes, { dir: 'bt' })], {
        wires,
      }),
    )
    expect(find_part(bt, 'b').rect.y).toBeLessThan(
      find_part(bt, 'a').rect.y,
    )
  })
})

describe('manual layout, relative anchors, nudge, and auto-fit', () => {
  test('resolves topological relative anchors out of order and between', () => {
    const root = container('m', 'manual', [
      shape('mid', 'box', {
        size: [2, 2],
        anchor: { between: ['left', 'right'] },
      }),
      shape('right', 'box', {
        size: [4, 2],
        anchor: { rightOf: 'left', gap: 6 },
      }),
      shape('below', 'box', {
        size: [4, 2],
        anchor: { below: 'left', gap: 2, align: 'start' },
      }),
      shape('left', 'box', { at: [2, 2], size: [4, 2] }),
    ])
    const scene = layoutLineform(make_analyzed([root]))
    const left = find_part(scene, 'left')
    const right = find_part(scene, 'right')
    const mid = find_part(scene, 'mid')
    const below = find_part(scene, 'below')

    expect(right.rect.x).toBe(left.rect.x + left.rect.w + 6 * UNIT)
    expect(below.rect.y).toBe(left.rect.y + left.rect.h + 2 * UNIT)
    expect(below.rect.x).toBe(left.rect.x)
    expect(mid.rect.x + mid.rect.w / 2).toBeCloseTo(
      (left.rect.x + left.rect.w / 2 + right.rect.x + right.rect.w / 2) / 2,
      3,
    )
    expect(scene.diagnostics).toHaveLength(0)
  })

  test('emits LF3004 warning when manual non-group siblings overlap', () => {
    const root = container('m', 'manual', [
      shape('a', 'box', { at: [0, 0], size: [4, 2] }),
      shape('b', 'box', { at: [2, 1], size: [4, 2] }),
    ])
    const scene = layoutLineform(make_analyzed([root]))
    expect(scene.diagnostics.some((d) => d.code === 'LF3004')).toBe(true)
  })

  test('nests manual inside group without false overlap warnings', () => {
    const grp = container(
      'g',
      'group',
      [
        shape('g.a', 'box', { at: [0, 0], size: [4, 2] }),
        shape('g.b', 'box', {
          size: [4, 2],
          anchor: { rightOf: 'g.a', gap: 2 },
        }),
      ],
      { label: 'Manual Group', padding: 1 },
    )
    const scene = layoutLineform(make_analyzed([grp]))
    expect(scene.diagnostics).toHaveLength(0)
    const a = find_part(scene, 'g.a')
    const b = find_part(scene, 'g.b')
    expect(b.rect.x).toBe(a.rect.x + a.rect.w + 2 * UNIT)
  })

  test('applies nudge and auto-fits bounds with minimum grid floor', () => {
    const root = container('r', 'row', [
      shape('a', 'box', { size: [4, 2], nudge: [-3, -2] }),
      shape('b', 'box', { size: [4, 2], nudge: [1, 0] }),
    ])
    const scene = layoutLineform(
      make_analyzed([root], { canvas: [30, 12] }),
    )
    const a = find_part(scene, 'a')
    expect(a.rect.x).toBeGreaterThanOrEqual(MARGIN)
    expect(a.rect.y).toBeGreaterThanOrEqual(MARGIN)
    expect(scene.field.w).toBeGreaterThanOrEqual(30 * UNIT)
    expect(scene.field.h).toBeGreaterThanOrEqual(12 * UNIT)
  })
})

describe('visual quality regressions — labeled-wire auto-gaps, lanes, iso stacks, and technical margin', () => {
  test('auto-expands sibling gaps for labeled wires across row, col, auto, and manual layouts', () => {
    const rowRoot = container(
      'r',
      'row',
      [
        shape('a', 'box', { size: [4, 2] }),
        shape('b', 'box', { size: [4, 2] }),
      ],
      { gap: 2 },
    )
    const rowScene = layoutLineform(
      make_analyzed([rowRoot], {
        wires: [wire('w1', 'a', 'b', { label: 'xDS config' })],
      }),
    )
    const ra = find_part(rowScene, 'a')
    const rb = find_part(rowScene, 'b')
    expect(rb.rect.x - (ra.rect.x + ra.rect.w)).toBeGreaterThanOrEqual(
      6 * UNIT,
    )

    const colRoot = container(
      'c',
      'col',
      [
        shape('top', 'box', { size: [4, 2] }),
        shape('bot', 'box', { size: [4, 2] }),
      ],
      { gap: 1 },
    )
    const colScene = layoutLineform(
      make_analyzed([colRoot], {
        wires: [wire('w2', 'top', 'bot', { label: 'SQL' })],
      }),
    )
    const top = find_part(colScene, 'top')
    const bot = find_part(colScene, 'bot')
    expect(bot.rect.y - (top.rect.y + top.rect.h)).toBeGreaterThanOrEqual(
      2.5 * UNIT,
    )

    const manualRoot = container('m', 'manual', [
      shape('host', 'box', { at: [0, 0], size: [4, 2] }),
      shape('worker', 'box', {
        size: [4, 2],
        anchor: { rightOf: 'host' },
      }),
    ])
    const manualScene = layoutLineform(
      make_analyzed([manualRoot], {
        wires: [wire('w3', 'host', 'worker', { label: 'dispatch' })],
      }),
    )
    const host = find_part(manualScene, 'host')
    const worker = find_part(manualScene, 'worker')
    expect(
      worker.rect.x - (host.rect.x + host.rect.w),
    ).toBeGreaterThanOrEqual(5 * UNIT)
  })

  test('keeps lanes track width balanced for large numeric domains (0..100 and 0..1000) with 1.5u bar height', () => {
    const tl100 = container(
      't100',
      'lanes',
      [
        container(
          'l1',
          'lane',
          [shape('b1', 'bar', { from: 0, to: 100, label: 'Work' })],
          { label: 'Client' },
        ),
      ],
      { ticks: ['0', '20', '40', '60', '80', '100'] },
    )
    const scene100 = layoutLineform(make_analyzed([tl100]))
    expect(scene100.width).toBeLessThan(800)
    expect(scene100.width).toBeGreaterThanOrEqual(500)
    expect(find_part(scene100, 'b1').rect.h).toBe(1.5 * UNIT)

    const tl1000 = container(
      't1000',
      'lanes',
      [
        container(
          'l1',
          'lane',
          [shape('b2', 'bar', { from: 0, to: 1000, label: 'Batch' })],
          { label: 'Worker' },
        ),
      ],
      { ticks: ['0', '250', '500', '750', '1000'] },
    )
    const scene1000 = layoutLineform(make_analyzed([tl1000]))
    expect(scene1000.width).toBeLessThan(800)
  })

  test('auto-clears isometric stack elevation when dz is omitted and adds technical ruler margin', () => {
    const stackNode = container('st', 'stack', [
      shape('bot', 'plate', { size: [10, 6] }),
      shape('top', 'plate', { size: [10, 6] }),
    ])
    const isoScene = layoutLineform(
      make_analyzed([stackNode], { projection: 'iso' }),
    )
    const bot = find_part(isoScene, 'bot')
    const top = find_part(isoScene, 'top')
    expect((top.z ?? 0) - (bot.z ?? 0)).toBeGreaterThanOrEqual(6)

    const techAnalyzed: AnalyzedLineform = {
      ...make_analyzed([shape('a', 'box', { label: 'CRDT Sync' })]),
      variant: 'technical',
    }
    const techScene = layoutLineform(techAnalyzed)
    expect(techScene.field.x).toBeGreaterThan(MARGIN)
    expect(techScene.field.y).toBeGreaterThan(MARGIN)
  })
})

describe('Wave B smart layout upgrades — new shapes, Sugiyama alignment, group, lanes, sequence & iso', () => {
  test('measures region, diamond, cards, state circles, record, packet, bar+note, and href padding', () => {
    const region = measureShapeSize(shape('r', 'region', { label: 'Zone' }))
    expect(region[0]).toBeGreaterThanOrEqual(4)
    expect(region[1]).toBeGreaterThanOrEqual(2)

    const diamond = measureShapeSize(
      shape('d', 'diamond', { label: 'Cache Hit?' }),
    )
    expect(diamond[0]).toBeGreaterThanOrEqual(6)
    expect(diamond[1]).toBeGreaterThanOrEqual(3)

    const plainBox = measureShapeSize(shape('b', 'box', { label: 'Pool' }))
    const cards = measureShapeSize(shape('c', 'cards', { label: 'Pool' }))
    expect(cards[0]).toBeGreaterThan(plainBox[0])
    expect(cards[1]).toBeGreaterThan(plainBox[1])

    expect(
      measureShapeSize(shape('s0', 'circle', { state: 'initial' })),
    ).toEqual([1, 1])
    expect(
      measureShapeSize(shape('s1', 'circle', { state: 'terminal' })),
    ).toEqual([1, 1])

    const barNoted = measureShapeSize(
      shape('bn', 'bar', { from: 0, to: 5, label: 'Draw', sub: '4.2ms' }),
    )
    expect(barNoted[1]).toBeCloseTo(2.25, 3)

    const rec = measureShapeSize(
      shape('rec', 'record', {
        label: 'User',
        parsedFields: [
          { name: 'id', type: 'uuid' },
          { name: 'email', type: 'text' },
          { name: 'role', type: 'enum' },
        ],
      }),
    )
    expect(rec[1]).toBeGreaterThanOrEqual(
      RECORD_HEADER_H + 3 * RECORD_ROW_H,
    )

    const pkt = measureShapeSize(
      shape('pkt', 'packet', {
        label: 'ETCHFRM2',
        parsedFields: [
          { name: 'magic', bits: 16 },
          { name: 'ver', bits: 8 },
          { name: 'flags', bits: 8 },
          { name: 'len', bits: 32 },
        ],
      }),
    )
    expect(pkt[0]).toBeGreaterThanOrEqual(12)
    expect(pkt[0]).toBeLessThanOrEqual(28)
    expect(pkt[1]).toBe(2.5)

    const noHref = measureShapeSize(
      shape('nh', 'box', { label: 'Longer Service Name' }),
    )
    const withHref = measureShapeSize(
      shape('wh', 'box', {
        label: 'Longer Service Name',
        href: 'https://example.com',
      }),
    )
    expect(withHref[0]).toBeGreaterThan(noHref[0])
  })

  test('positions record field ports at exact row Y centers on east and west sides', () => {
    const leftRec = shape('user', 'record', {
      label: 'User',
      parsedFields: [
        { name: 'id', type: 'uuid' },
        { name: 'email', type: 'text' },
        { name: 'role', type: 'enum' },
      ],
      ports: [{ id: 'id' }, { id: 'email' }, { id: 'role' }],
    })
    const rightRec = shape('session', 'record', {
      label: 'Session',
      parsedFields: [
        { name: 'id', type: 'uuid' },
        { name: 'user_id', type: 'uuid' },
      ],
      ports: [{ id: 'id' }, { id: 'user_id' }],
    })
    const root = container('r', 'row', [leftRec, rightRec], { gap: 4 })
    const scene = layoutLineform(
      make_analyzed([root], {
        wires: [
          {
            id: 'fk',
            from: { raw: 'user.id', nodeId: 'user', portId: 'id' },
            to: {
              raw: 'session.user_id',
              nodeId: 'session',
              portId: 'user_id',
            },
            style: 'line',
            arrow: 'end',
            accent: false,
          },
        ],
      }),
    )
    const user = find_part(scene, 'user')
    const session = find_part(scene, 'session')
    const w = must(scene.wires[0], 'fk wire')
    const headerPx = RECORD_HEADER_H * UNIT
    const userRowH = (user.rect.h - headerPx) / 3
    const sessRowH = (session.rect.h - headerPx) / 2
    expect(w.points[0]?.[0]).toBeCloseTo(user.rect.x + user.rect.w, 1)
    expect(w.points[0]?.[1]).toBeCloseTo(
      user.rect.y + headerPx + 0.5 * userRowH,
      1,
    )
    expect(w.points.at(-1)?.[0]).toBeCloseTo(session.rect.x, 1)
    expect(w.points.at(-1)?.[1]).toBeCloseTo(
      session.rect.y + headerPx + 1.5 * sessRowH,
      1,
    )
  })

  test('aligns connected peers straight across Sugiyama ranks and reserves skip-edge channels', () => {
    const dag = container(
      'dag',
      'auto',
      [
        shape('a', 'box', { size: [4, 2] }),
        shape('b', 'box', { size: [4, 2] }),
        shape('c', 'box', { size: [4, 2] }),
        shape('d', 'box', { size: [4, 2] }),
      ],
      { dir: 'lr', gap: 2 },
    )
    const scene = layoutLineform(
      make_analyzed([dag], {
        wires: [
          wire('w1', 'a', 'c'),
          wire('w2', 'c', 'd'),
          wire('skip', 'a', 'd'),
        ],
      }),
    )
    const a = find_part(scene, 'a')
    const b = find_part(scene, 'b')
    const c = find_part(scene, 'c')
    const d = find_part(scene, 'd')
    expect(Math.abs(a.rect.y - c.rect.y)).toBeLessThan(1)
    expect(Math.abs(c.rect.y - d.rect.y)).toBeLessThan(1)
    expect(b.rect.y).not.toBe(a.rect.y)
    expect(c.rect.x - (a.rect.x + a.rect.w)).toBeGreaterThanOrEqual(
      2.25 * UNIT,
    )
  })

  test('defaults group inner align to center and reserves badge top overhang in bounds', () => {
    const grp = container(
      'g',
      'group',
      [
        shape('g.wide', 'box', { size: [8, 2] }),
        shape('g.narrow', 'box', { size: [4, 2] }),
      ],
      { label: 'Core', badge: 'V2', padding: 1 },
    )
    const scene = layoutLineform(make_analyzed([grp]))
    const wide = find_part(scene, 'g.wide')
    const narrow = find_part(scene, 'g.narrow')
    expect(wide.rect.x + wide.rect.w / 2).toBeCloseTo(
      narrow.rect.x + narrow.rect.w / 2,
      2,
    )
    const gp = must(scene.groups[0], 'group')
    expect(gp.rect.y - 8).toBeGreaterThanOrEqual(MARGIN)
  })

  test('supports region spans in lanes and expands cross-lane gaps for labeled wires', () => {
    const tl = container(
      'tl',
      'lanes',
      [
        container(
          'cpu',
          'lane',
          [
            shape('work', 'bar', {
              from: 0,
              to: 10,
              label: 'Work',
              sub: '4ms',
            }),
            shape('idle', 'region', {
              from: 10,
              to: 20,
              label: 'Headroom',
            }),
          ],
          { label: 'CPU' },
        ),
        container(
          'gpu',
          'lane',
          [shape('draw', 'bar', { from: 10, to: 20, label: 'Draw' })],
          { label: 'GPU' },
        ),
      ],
      { ticks: ['0ms', '10ms', '20ms'], gap: 1 },
    )
    const scene = layoutLineform(
      make_analyzed([tl], {
        wires: [wire('fence', 'work', 'draw', { label: 'fence' })],
      }),
    )
    const work = find_part(scene, 'work')
    const idle = find_part(scene, 'idle')
    const draw = find_part(scene, 'draw')
    expect(work.rect.h).toBeCloseTo(2.25 * UNIT, 1)
    expect(idle.rect.x - (work.rect.x + work.rect.w)).toBeCloseTo(3, 1)
    expect(idle.rect.w).toBeCloseTo(work.rect.w, 1)
    expect(
      draw.rect.y - (work.rect.y + work.rect.h),
    ).toBeGreaterThanOrEqual(2.5 * UNIT)
  })

  test('separates contiguous bar seams cleanly while keeping outer 0 and 100 ends flush with axis ticks', () => {
    const tl = container(
      'tl',
      'lanes',
      [
        container(
          'api',
          'lane',
          [
            shape('parse', 'bar', { from: 0, to: 30, label: 'Parse' }),
            shape('exec', 'bar', {
              from: 30,
              to: 65,
              label: 'Execute',
              accent: true,
            }),
            shape('stream', 'bar', { from: 65, to: 100, label: 'Stream' }),
          ],
          { label: 'API' },
        ),
      ],
      { ticks: ['0ms', '50ms', '100ms'] },
    )
    const scene = layoutLineform(make_analyzed([tl]))
    const parse = find_part(scene, 'parse')
    const exec = find_part(scene, 'exec')
    const stream = find_part(scene, 'stream')
    const axis = must(scene.marks[0], 'timeline axis')

    // Crisp 3px separation at both shared seams
    expect(exec.rect.x - (parse.rect.x + parse.rect.w)).toBeCloseTo(3, 1)
    expect(stream.rect.x - (exec.rect.x + exec.rect.w)).toBeCloseTo(3, 1)
    // Outer start (0ms) and outer end (100ms) remain flush with axis ticks
    expect(parse.rect.x).toBeCloseTo(axis.at[0], 1)
    expect(stream.rect.x + stream.rect.w).toBeCloseTo(axis.to![0], 1)
  })

  test('lays out sequence participants, lifelines, straight messages, self-calls, and alt/else frames', () => {
    const seq = container(
      'seq',
      'sequence',
      [
        shape('ui', 'box', { label: 'UI Tree' }),
        shape('l1', 'box', { label: 'L1 Layout' }),
        shape('rdg', 'box', { label: 'RDG' }),
      ],
      {
        frames: [
          {
            id: 'f1',
            kind: 'alt',
            label: 'dirty',
            wireIds: ['w3', 'w4', 'w5'],
            frames: [],
            branches: [
              { label: 'dirty', wireIds: ['w3', 'w4'], frames: [] },
              { label: 'cached', wireIds: ['w5'], frames: [] },
            ],
          },
        ],
      },
    )
    const scene = layoutLineform(
      make_analyzed([seq], {
        wires: [
          wire('w1', 'ui', 'l1', { label: 'measure()' }),
          wire('w2', 'l1', 'l1', { label: 'resolve flex' }),
          wire('w3', 'l1', 'rdg', { label: 'compile pass' }),
          wire('w4', 'rdg', 'ui', {
            label: 'frame ready',
            style: 'dashed',
          }),
          wire('w5', 'l1', 'ui', { label: 'reuse list', style: 'dashed' }),
        ],
      }),
    )
    expect(scene.lifelines).toHaveLength(3)
    expect(scene.frames).toHaveLength(1)
    const frame = must(scene.frames?.[0], 'alt frame')
    expect(frame.kind).toBe('alt')
    expect(frame.label).toBe('dirty')
    expect(frame.dividerYs).toHaveLength(1)
    expect(frame.dividerLabels).toEqual(['cached'])

    const w1 = must(
      scene.wires.find((w) => w.id === 'w1'),
      'w1',
    )
    const w2 = must(
      scene.wires.find((w) => w.id === 'w2'),
      'w2',
    )
    const w3 = must(
      scene.wires.find((w) => w.id === 'w3'),
      'w3',
    )
    const w5 = must(
      scene.wires.find((w) => w.id === 'w5'),
      'w5',
    )
    const divY = must(frame.dividerYs?.[0], 'dividerY')
    expect(w1.points).toHaveLength(2)
    expect(must(w1.points[0], 'w1p0')[1]).toBe(
      must(w1.points[1], 'w1p1')[1],
    )
    expect(w2.points).toHaveLength(4)
    expect(must(w2.points[1], 'w2p1')[0]).toBeGreaterThan(
      must(w2.points[0], 'w2p0')[0],
    )
    expect(must(w3.points[0], 'w3p0')[1]).toBeGreaterThan(frame.rect.y)
    expect(must(w5.points[0], 'w5p0')[1]).toBeGreaterThan(divY)
    expect(must(w5.points[0], 'w5p0')[1]).toBeLessThan(
      frame.rect.y + frame.rect.h,
    )
  })

  test('gives iso box shapes with z a drop slab and preserves plate bottom title padding', () => {
    const isoBoxes = container('m', 'manual', [
      shape('layer0', 'box', {
        at: [0, 0],
        size: [8, 4],
        z: 0,
        label: 'Metal',
      }),
      shape('layer1', 'box', {
        at: [0, 0],
        size: [8, 4],
        z: 4,
        label: 'RDG',
      }),
    ])
    const isoScene = layoutLineform(
      make_analyzed([isoBoxes], { projection: 'iso' }),
    )
    expect(find_part(isoScene, 'layer0').drop).toBeGreaterThan(0)
    expect(find_part(isoScene, 'layer1').drop).toBeGreaterThan(0)

    const compPlate = shape('p', 'plate', {
      label: 'Data Plane',
      children: [shape('child', 'box', { size: [4, 2] })],
    })
    const plateScene = layoutLineform(
      make_analyzed([compPlate], { projection: 'iso' }),
    )
    const p = find_part(plateScene, 'p')
    const ch = find_part(plateScene, 'child')
    const topGap = ch.rect.y - p.rect.y
    const botGap = p.rect.y + p.rect.h - (ch.rect.y + ch.rect.h)
    expect(botGap).toBeGreaterThan(topGap)
  })

  test('centers children symmetrically inside group frames widened by label + badge headers', () => {
    const inputs = container(
      'inputs',
      'group',
      [
        container(
          'inputs.col',
          'col',
          [
            shape('inputs.spec', 'box', { label: 'prophecy.toml' }),
            shape('inputs.docs', 'box', { label: 'content/*.md' }),
            shape('inputs.ext', 'box', { label: 'Plugins & Brands' }),
          ],
          { gap: 1, align: 'stretch' },
        ),
      ],
      { label: 'Authoring Inputs', badge: 'DATA' },
    )
    const outputs = container(
      'outputs',
      'group',
      [
        container(
          'outputs.col',
          'col',
          [
            shape('outputs.html', 'store', { label: 'Static HTML' }),
            shape('outputs.md', 'store', { label: 'Per-Page .md' }),
            shape('outputs.disco', 'store', {
              label: 'llms.txt & Sitemap',
            }),
          ],
          { gap: 1, align: 'stretch' },
        ),
      ],
      { label: 'Generated Artifacts', badge: 'STATIC' },
    )
    const startAligned = container(
      'lefty',
      'group',
      [shape('lefty.a', 'box', { size: [4, 2] })],
      { label: 'Very Long Group Header', badge: 'ALIGN', align: 'start' },
    )
    const scene = layoutLineform(
      make_analyzed([
        container('root', 'row', [inputs, outputs, startAligned], {
          gap: 2,
        }),
      ]),
    )
    const inGrp = must(
      scene.groups.find((g) => g.scopedId === 'inputs'),
      'inputs group',
    )
    const spec = find_part(scene, 'inputs.spec')
    const inLeft = spec.rect.x - inGrp.rect.x
    const inRight =
      inGrp.rect.x + inGrp.rect.w - (spec.rect.x + spec.rect.w)
    expect(Math.abs(inLeft - inRight)).toBeLessThan(1)
    expect(inLeft).toBeGreaterThan(UNIT)

    const outGrp = must(
      scene.groups.find((g) => g.scopedId === 'outputs'),
      'outputs group',
    )
    const html = find_part(scene, 'outputs.html')
    const outLeft = html.rect.x - outGrp.rect.x
    const outRight =
      outGrp.rect.x + outGrp.rect.w - (html.rect.x + html.rect.w)
    expect(Math.abs(outLeft - outRight)).toBeLessThan(1)
    expect(outLeft).toBeGreaterThan(UNIT)

    const leftGrp = must(
      scene.groups.find((g) => g.scopedId === 'lefty'),
      'lefty group',
    )
    const leftChild = find_part(scene, 'lefty.a')
    expect(leftChild.rect.x - leftGrp.rect.x).toBeCloseTo(UNIT, 1)
  })

  test('reserves at least 3.2u vertical col gap when labeled wires bridge into a group', () => {
    const upper = container(
      'top',
      'row',
      [
        shape('spec', 'record', { label: 'prophecy.toml', size: [10, 6] }),
        shape('docs', 'record', { label: 'content/', size: [10, 6] }),
      ],
      { gap: 1.8 },
    )
    const lower = container(
      'out',
      'group',
      [
        container(
          'out.row',
          'row',
          [
            shape('out.html', 'box', { label: 'Static HTML' }),
            shape('out.ai', 'store', { label: 'AI & SEO' }),
          ],
          { gap: 1.2 },
        ),
      ],
      { label: 'Compiled Site', badge: 'ZERO TS' },
    )
    const root = container('root', 'col', [upper, lower], {
      gap: 2.4,
      align: 'center',
    })
    const scene = layoutLineform(
      make_analyzed([root], {
        wires: [
          wire('w1', 'spec', 'out.html', { label: 'shell' }),
          wire('w2', 'docs', 'out.ai', { label: 'mirrors' }),
        ],
      }),
    )
    const specPart = find_part(scene, 'spec')
    const outGroup = must(
      scene.groups.find((g) => g.scopedId === 'out'),
      'out group',
    )
    const gapPx = outGroup.rect.y - (specPart.rect.y + specPart.rect.h)
    expect(gapPx).toBeGreaterThanOrEqual(3.2 * UNIT - 0.1)
  })
})
