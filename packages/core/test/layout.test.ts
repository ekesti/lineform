import { describe, expect, test } from 'bun:test'

import type {
  AnalyzedBlueprint,
  BlueprintAnalysis,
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
} from '#src/ir/index.ts'
import {
  MARGIN,
  UNIT,
  layoutBlueprint,
  measureShapeSize,
} from '#src/layout/index.ts'

const EMPTY_ANALYSIS: BlueprintAnalysis = {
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
  usedTones: [],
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

function indexTree(
  nodes: readonly ResolvedNode[],
  map: Map<string, ResolvedNode>,
): void {
  for (const node of nodes) {
    map.set(node.scopedId, node)
    indexTree(node.children, map)
  }
}

interface BuildOpts {
  readonly projection?: 'plan' | 'iso'
  readonly grid?: Point
  readonly origin?: Point
  readonly wires?: readonly ResolvedWire[]
  readonly dims?: readonly ResolvedDim[]
  readonly notes?: readonly ResolvedNote[]
  readonly marks?: readonly ResolvedMark[]
}

function makeAnalyzed(
  nodes: readonly ResolvedNode[],
  opts: BuildOpts = {},
): AnalyzedBlueprint {
  const nodeIndex = new Map<string, ResolvedNode>()
  indexTree(nodes, nodeIndex)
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
    ...(full.grid ? { grid: full.grid } : {}),
    ...(full.origin ? { origin: full.origin } : {}),
  }
}

function must<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error(`missing ${label}`)
  return value
}

function findPart(scene: ReturnType<typeof layoutBlueprint>, id: string) {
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
        note: 'v2',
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
    const scene = layoutBlueprint(makeAnalyzed([root]))
    const a = findPart(scene, 'a')
    const b = findPart(scene, 'b')
    expect(b.rect.x - (a.rect.x + a.rect.w)).toBe(2 * UNIT)
    expect(a.rect.y + a.rect.h / 2).toBe(b.rect.y + b.rect.h / 2)

    const stretched = layoutBlueprint(
      makeAnalyzed([{ ...root, align: 'stretch' }]),
    )
    expect(findPart(stretched, 'a').rect.h).toBe(4 * UNIT)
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
    const s1 = layoutBlueprint(makeAnalyzed([spaced]))
    expect(findPart(s1, 'b').rect.x - findPart(s1, 'a').rect.x).toBe(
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
    const s2 = layoutBlueprint(makeAnalyzed([wrapped]))
    expect(findPart(s2, 'c').rect.y).toBeGreaterThan(
      findPart(s2, 'a').rect.y,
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
    const scene = layoutBlueprint(makeAnalyzed([root]))
    const header = findPart(scene, 'header')
    const side = findPart(scene, 'side')
    const top = findPart(scene, 'top')
    const bot = findPart(scene, 'bot')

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
    const scene = layoutBlueprint(
      makeAnalyzed([root], { wires: [wire('w1', 'edge', 'db')] }),
    )
    expect(scene.groups).toHaveLength(1)
    const [groupPart] = scene.groups
    const gp = must(groupPart, 'group')
    expect(gp.isGroup).toBe(true)
    expect(gp.badge).toBe('DMZ')
    const waf = findPart(scene, 'edge.waf')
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
    const scene = layoutBlueprint(
      makeAnalyzed([root], {
        wires: [wire('w1', 'a', 'b'), wire('w2', 'b', 'sink')],
      }),
    )
    const a = findPart(scene, 'a')
    const b = findPart(scene, 'b')
    const sink = findPart(scene, 'sink')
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
    const scene = layoutBlueprint(
      makeAnalyzed([root], { wires: [wire('w1', 'x', 'y')] }),
    )
    const anchor = findPart(scene, 'anchor')
    const x = findPart(scene, 'x')
    const y = findPart(scene, 'y')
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
    const scene = layoutBlueprint(makeAnalyzed([timeline]))
    const parseBar = findPart(scene, 'parse')
    const routeBar = findPart(scene, 'route')
    const shadeBar = findPart(scene, 'shade')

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
    const scene = layoutBlueprint(makeAnalyzed([tl]))
    const b1 = findPart(scene, 'b1')
    const b2 = findPart(scene, 'b2')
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

    const scene = layoutBlueprint(
      makeAnalyzed([stackNode], { projection: 'iso' }),
    )
    expect(scene.iso).toBe(true)

    const net = findPart(scene, 'net')
    const compute = findPart(scene, 'compute')
    const cpu = findPart(scene, 'cpu')
    const ram = findPart(scene, 'ram')

    expect(net.z).toBe(0)
    expect(compute.z).toBe(4)
    expect(net.drop).toBeCloseTo(0.45 * UNIT, 3)
    expect(compute.plane).toContain('matrix(0.866 0.5 -0.866 0.5 0 0)')
    expect(cpu.plane).toBe(compute.plane)
    expect(ram.plane).toBe(compute.plane)
    expect(ram.rect.x).toBeGreaterThan(cpu.rect.x)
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

    const scene = layoutBlueprint(
      makeAnalyzed([dag], {
        wires: [
          wire('w1', 'g1.a', 'g2.b'),
          wire('w2', 'g2.b', 'c'),
          wire('w3', 'c', 'g1.a'),
        ],
      }),
    )
    const a = findPart(scene, 'g1.a')
    const b = findPart(scene, 'g2.b')
    const cp = findPart(scene, 'c')
    expect(b.rect.x).toBeGreaterThan(a.rect.x)
    expect(cp.rect.x).toBeGreaterThan(b.rect.x)
  })

  test('supports tb, rl, and bt directions', () => {
    const nodes = [
      shape('a', 'box', { size: [4, 2] }),
      shape('b', 'box', { size: [4, 2] }),
    ]
    const wires = [wire('w', 'a', 'b')]
    const tb = layoutBlueprint(
      makeAnalyzed([container('d', 'auto', nodes, { dir: 'tb' })], {
        wires,
      }),
    )
    expect(findPart(tb, 'b').rect.y).toBeGreaterThan(
      findPart(tb, 'a').rect.y,
    )

    const rl = layoutBlueprint(
      makeAnalyzed([container('d', 'auto', nodes, { dir: 'rl' })], {
        wires,
      }),
    )
    expect(findPart(rl, 'b').rect.x).toBeLessThan(findPart(rl, 'a').rect.x)

    const bt = layoutBlueprint(
      makeAnalyzed([container('d', 'auto', nodes, { dir: 'bt' })], {
        wires,
      }),
    )
    expect(findPart(bt, 'b').rect.y).toBeLessThan(findPart(bt, 'a').rect.y)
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
    const scene = layoutBlueprint(makeAnalyzed([root]))
    const left = findPart(scene, 'left')
    const right = findPart(scene, 'right')
    const mid = findPart(scene, 'mid')
    const below = findPart(scene, 'below')

    expect(right.rect.x).toBe(left.rect.x + left.rect.w + 6 * UNIT)
    expect(below.rect.y).toBe(left.rect.y + left.rect.h + 2 * UNIT)
    expect(below.rect.x).toBe(left.rect.x)
    expect(mid.rect.x + mid.rect.w / 2).toBeCloseTo(
      (left.rect.x + left.rect.w / 2 + right.rect.x + right.rect.w / 2) / 2,
      3,
    )
    expect(scene.diagnostics).toHaveLength(0)
  })

  test('emits BP3004 warning when manual non-group siblings overlap', () => {
    const root = container('m', 'manual', [
      shape('a', 'box', { at: [0, 0], size: [4, 2] }),
      shape('b', 'box', { at: [2, 1], size: [4, 2] }),
    ])
    const scene = layoutBlueprint(makeAnalyzed([root]))
    expect(scene.diagnostics.some((d) => d.code === 'BP3004')).toBe(true)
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
    const scene = layoutBlueprint(makeAnalyzed([grp]))
    expect(scene.diagnostics).toHaveLength(0)
    const a = findPart(scene, 'g.a')
    const b = findPart(scene, 'g.b')
    expect(b.rect.x).toBe(a.rect.x + a.rect.w + 2 * UNIT)
  })

  test('applies nudge and auto-fits bounds with minimum grid floor', () => {
    const root = container('r', 'row', [
      shape('a', 'box', { size: [4, 2], nudge: [-3, -2] }),
      shape('b', 'box', { size: [4, 2], nudge: [1, 0] }),
    ])
    const scene = layoutBlueprint(makeAnalyzed([root], { grid: [30, 12] }))
    const a = findPart(scene, 'a')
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
    const rowScene = layoutBlueprint(
      makeAnalyzed([rowRoot], {
        wires: [wire('w1', 'a', 'b', { label: 'xDS config' })],
      }),
    )
    const ra = findPart(rowScene, 'a')
    const rb = findPart(rowScene, 'b')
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
    const colScene = layoutBlueprint(
      makeAnalyzed([colRoot], {
        wires: [wire('w2', 'top', 'bot', { label: 'SQL' })],
      }),
    )
    const top = findPart(colScene, 'top')
    const bot = findPart(colScene, 'bot')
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
    const manualScene = layoutBlueprint(
      makeAnalyzed([manualRoot], {
        wires: [wire('w3', 'host', 'worker', { label: 'dispatch' })],
      }),
    )
    const host = findPart(manualScene, 'host')
    const worker = findPart(manualScene, 'worker')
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
    const scene100 = layoutBlueprint(makeAnalyzed([tl100]))
    expect(scene100.width).toBeLessThan(800)
    expect(scene100.width).toBeGreaterThanOrEqual(500)
    expect(findPart(scene100, 'b1').rect.h).toBe(1.5 * UNIT)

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
    const scene1000 = layoutBlueprint(makeAnalyzed([tl1000]))
    expect(scene1000.width).toBeLessThan(800)
  })

  test('auto-clears isometric stack elevation when dz is omitted and adds technical ruler margin', () => {
    const stackNode = container('st', 'stack', [
      shape('bot', 'plate', { size: [10, 6] }),
      shape('top', 'plate', { size: [10, 6] }),
    ])
    const isoScene = layoutBlueprint(
      makeAnalyzed([stackNode], { projection: 'iso' }),
    )
    const bot = findPart(isoScene, 'bot')
    const top = findPart(isoScene, 'top')
    expect((top.z ?? 0) - (bot.z ?? 0)).toBeGreaterThanOrEqual(6)

    const techAnalyzed: AnalyzedBlueprint = {
      ...makeAnalyzed([shape('a', 'box', { label: 'CRDT Sync' })]),
      variant: 'technical',
    }
    const techScene = layoutBlueprint(techAnalyzed)
    expect(techScene.field.x).toBeGreaterThan(MARGIN)
    expect(techScene.field.y).toBeGreaterThan(MARGIN)
  })
})
