import { describe, expect, test } from 'bun:test'

import type {
  AnalyzedBlueprint,
  BlueprintAnalysis,
  Point,
  Rect,
  ResolvedContainerNode,
  ResolvedDim,
  ResolvedMark,
  ResolvedNode,
  ResolvedNote,
  ResolvedShapeNode,
  ResolvedWire,
  ShapeKind,
} from '#src/ir/index.ts'
import { layoutBlueprint } from '#src/layout/index.ts'
import {
  MARGIN,
  UNIT,
  facing,
  isoPoint,
  routeWire,
  roundedPath,
  segmentIntersectsRect,
  sidePoint,
} from '#src/route/index.ts'

const BASE_ANALYSIS: BlueprintAnalysis = {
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

function must<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error(`missing ${label}`)
  return value
}

function makeAnalyzed(
  nodes: readonly ResolvedNode[],
  extra: {
    projection?: 'plan' | 'iso'
    wires?: readonly ResolvedWire[]
    dims?: readonly ResolvedDim[]
    notes?: readonly ResolvedNote[]
    marks?: readonly ResolvedMark[]
  } = {},
): AnalyzedBlueprint {
  const nodeIndex = new Map<string, ResolvedNode>()
  indexTree(nodes, nodeIndex)
  const full = {
    projection: 'plan' as const,
    wires: [] as readonly ResolvedWire[],
    dims: [] as readonly ResolvedDim[],
    notes: [] as readonly ResolvedNote[],
    marks: [] as readonly ResolvedMark[],
    ...extra,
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
      ...BASE_ANALYSIS,
      hasIso: full.projection === 'iso',
      nodeCount: nodeIndex.size,
      wireCount: full.wires.length,
    },
    diagnostics: [],
  }
}

function assertNoObstacleIntersections(
  points: readonly Point[],
  obstacles: readonly Rect[],
): void {
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (!a || !b) continue
    for (const obs of obstacles) {
      expect(segmentIntersectsRect(a, b, obs, 0.5)).toBe(false)
    }
  }
}

describe('route geometry primitives', () => {
  test('sidePoint, facing, roundedPath, and isoPoint compute expected geometry', () => {
    const a: Rect = { x: 0, y: 0, w: 80, h: 40 }
    const b: Rect = { x: 160, y: 0, w: 80, h: 40 }
    expect(facing(a, b)).toBe('e')
    expect(facing(b, a)).toBe('w')
    expect(sidePoint(a, 'e', 0.25)).toEqual([80, 10])
    expect(sidePoint(a, 's', 0.5)).toEqual([40, 40])

    const d = roundedPath([
      [0, 0],
      [40, 0],
      [40, 40],
    ])
    expect(d).toContain('M 0 0')
    expect(d).toContain('Q 40 0')
    expect(d).toContain('L 40 40')

    const iso = isoPoint([2, 0], 2, [5, 2])
    expect(iso[0]).toBeGreaterThan(MARGIN + 5 * UNIT)
    expect(iso[1]).toBeCloseTo(MARGIN + UNIT, 3)
  })
})

describe('obstacle-aware orthogonal routing', () => {
  test('routes around blocking middle box with zero box intersections', () => {
    const root = container('m', 'manual', [
      shape('a', 'box', { at: [0, 2], size: [4, 2] }),
      shape('blocker', 'box', { at: [7, 1], size: [4, 4] }),
      shape('b', 'box', { at: [14, 2], size: [4, 2] }),
    ])
    const scene = layoutBlueprint(
      makeAnalyzed([root], {
        wires: [wire('w1', 'a', 'b', { label: 'Bypass' })],
      }),
    )
    const [rawW1] = scene.wires
    const w1 = must(rawW1, 'w1')
    expect(w1.points.length).toBeGreaterThan(2)
    const blocker = must(
      scene.parts.find((p) => p.scopedId === 'blocker'),
      'blocker',
    )
    assertNoObstacleIntersections(w1.points, [blocker.rect])
    expect(w1.labelAt).toBeDefined()
  })

  test('routes cleanly around multiple staggered obstacle boxes', () => {
    const obstacles: Rect[] = [
      { x: 100, y: 20, w: 60, h: 80 },
      { x: 200, y: 60, w: 60, h: 80 },
    ]
    const pts = routeWire({
      start: [60, 60],
      startSide: 'e',
      end: [300, 100],
      endSide: 'w',
      obstacles,
    })
    expect(pts.length).toBeGreaterThan(2)
    assertNoObstacleIntersections(pts, obstacles)
  })

  test('avoids non-ancestor group frames while allowing internal group wires', () => {
    const grpA = container('gA', 'group', [
      shape('gA.x', 'box', { at: [0, 0], size: [4, 2] }),
      shape('gA.y', 'box', { at: [6, 0], size: [4, 2] }),
    ])
    const midGrp = container('gMid', 'group', [
      shape('gMid.m', 'box', { size: [4, 4] }),
    ])
    const root = container('m', 'manual', [
      { ...grpA, at: [0, 2] },
      { ...midGrp, at: [14, 0] },
      shape('dest', 'box', { at: [24, 2], size: [4, 2] }),
    ])
    const scene = layoutBlueprint(
      makeAnalyzed([root], {
        wires: [
          wire('internal', 'gA.x', 'gA.y'),
          wire('around', 'gA.y', 'dest'),
        ],
      }),
    )
    const internal = must(
      scene.wires.find((w) => w.id === 'internal'),
      'internal',
    )
    const around = must(
      scene.wires.find((w) => w.id === 'around'),
      'around',
    )
    const gMid = must(
      scene.groups.find((g) => g.scopedId === 'gMid'),
      'gMid',
    )
    expect(internal.points).toHaveLength(2)
    assertNoObstacleIntersections(around.points, [gMid.rect])
  })

  test('wraps around source and target boxes for reverse-facing sides', () => {
    const root = container('m', 'manual', [
      shape('a', 'box', { at: [2, 2], size: [4, 2] }),
      shape('b', 'box', { at: [10, 2], size: [4, 2] }),
    ])
    const scene = layoutBlueprint(
      makeAnalyzed([root], {
        wires: [
          {
            id: 'wrap',
            from: { raw: 'a.w', nodeId: 'a', side: 'w' },
            to: { raw: 'b.e', nodeId: 'b', side: 'e' },
            style: 'line',
            arrow: 'end',
            accent: false,
          },
        ],
      }),
    )
    const [rawWrap] = scene.wires
    const wrap = must(rawWrap, 'wrap')
    expect(wrap.points.length).toBeGreaterThan(3)
    assertNoObstacleIntersections(
      wrap.points,
      scene.parts.map((p) => p.rect),
    )
  })

  test('honors explicit via waypoints verbatim', () => {
    const root = container('m', 'manual', [
      shape('a', 'box', { at: [0, 0], size: [4, 2] }),
      shape('b', 'box', { at: [10, 0], size: [4, 2] }),
    ])
    const scene = layoutBlueprint(
      makeAnalyzed([root], {
        wires: [
          wire('w1', 'a', 'b', {
            via: [
              [6, 5],
              [9, 5],
            ],
          }),
        ],
      }),
    )
    const pts = scene.wires[0]?.points ?? []
    expect(pts).toContainEqual([MARGIN + 6 * UNIT, MARGIN + 5 * UNIT])
    expect(pts).toContainEqual([MARGIN + 9 * UNIT, MARGIN + 5 * UNIT])
  })
})

describe('port positioning and automatic fan-out', () => {
  test('fans out multiple wires sharing one side so arrowheads never collide', () => {
    const root = container('m', 'manual', [
      shape('hub', 'box', { at: [0, 4], size: [4, 4] }),
      shape('t1', 'box', { at: [10, 0], size: [4, 2] }),
      shape('t2', 'box', { at: [10, 5], size: [4, 2] }),
      shape('t3', 'box', { at: [10, 10], size: [4, 2] }),
    ])
    const scene = layoutBlueprint(
      makeAnalyzed([root], {
        wires: [
          wire('w1', 'hub', 't1'),
          wire('w2', 'hub', 't2'),
          wire('w3', 'hub', 't3'),
        ],
      }),
    )
    const startYs = scene.wires.map((w) => w.points[0]?.[1] ?? 0)
    expect(new Set(startYs).size).toBe(3)
    expect(startYs[0]).toBeLessThan(startYs[1] ?? 0)
    expect(startYs[1]).toBeLessThan(startYs[2] ?? 0)
  })

  test('resolves declared named ports on parts', () => {
    const root = container('row', 'row', [
      shape('src', 'chip', {
        size: [4, 3],
        ports: [
          { id: 'outA', side: 'e', label: 'A' },
          { id: 'outB', side: 'e', label: 'B' },
        ],
      }),
      shape('dst', 'box', {
        size: [4, 3],
        ports: [{ id: 'in', side: 'w', along: 0.25 }],
      }),
    ])
    const scene = layoutBlueprint(
      makeAnalyzed([root], {
        wires: [
          {
            id: 'w1',
            from: { raw: 'src.outB', nodeId: 'src', portId: 'outB' },
            to: { raw: 'dst.in', nodeId: 'dst', portId: 'in' },
            style: 'line',
            arrow: 'end',
            accent: false,
          },
        ],
      }),
    )
    const src = must(
      scene.parts.find((p) => p.scopedId === 'src'),
      'src',
    )
    const dst = must(
      scene.parts.find((p) => p.scopedId === 'dst'),
      'dst',
    )
    const outB = must(
      src.ports.find((p) => p.id === 'outB'),
      'outB',
    )
    const inPort = must(
      dst.ports.find((p) => p.id === 'in'),
      'in',
    )
    const [rawW] = scene.wires
    const w = must(rawW, 'wire')
    expect(inPort.along).toBe(0.25)
    expect(w.points[0]).toEqual(outB.at)
    expect(w.points.at(-1)).toEqual(inPort.at)
  })
})

describe('isometric risers', () => {
  test('plans vertical riser between stacked plates with under Z-order metadata', () => {
    const stack = container(
      'st',
      'stack',
      [
        shape('low', 'plate', { size: [6, 6] }),
        shape('high', 'plate', { size: [6, 6] }),
      ],
      { dz: 4 },
    )
    const scene = layoutBlueprint(
      makeAnalyzed([stack], {
        projection: 'iso',
        wires: [wire('r1', 'high', 'low', { at: [3, 3], label: 'PCIe' })],
      }),
    )
    const [rawRiser] = scene.wires
    const riser = must(rawRiser, 'riser')
    expect(riser.under).toBe('high')
    expect(riser.points).toHaveLength(2)
    const [p0, p1] = riser.points
    expect(must(p0, 'p0')[0]).toBeCloseTo(must(p1, 'p1')[0], 3)
    expect(must(p1, 'p1')[1]).toBeGreaterThan(must(p0, 'p0')[1])
    expect(riser.labelAt).toBeDefined()
  })

  test('projects wires between sibling shapes nested on the same isometric plate', () => {
    const plate = shape('p1', 'plate', {
      label: 'Board',
      children: [
        container(
          'r',
          'row',
          [
            shape('cpu', 'chip', { size: [3, 2] }),
            shape('mem', 'store', { size: [3, 2] }),
          ],
          { gap: 2 },
        ),
      ],
    })
    const scene = layoutBlueprint(
      makeAnalyzed([plate], {
        projection: 'iso',
        wires: [wire('bus', 'cpu', 'mem', { style: 'signal' })],
      }),
    )
    const [rawW] = scene.wires
    const w = must(rawW, 'iso wire')
    expect(w.under).toBeUndefined()
    expect(w.points.length).toBeGreaterThanOrEqual(2)
    expect(w.d).toContain('M ')
  })
})

describe('semantic attachments (dim, note, mark)', () => {
  test('plans part-edge dims, directional & least-crowded notes, and part-anchored marks', () => {
    const root = container('m', 'manual', [
      shape('a', 'box', { at: [2, 4], size: [4, 2] }),
      shape('b', 'box', { at: [10, 4], size: [4, 2] }),
      shape('crowd', 'box', { at: [6, 2], size: [4, 2] }),
    ])
    const dims: ResolvedDim[] = [
      {
        id: 'd1',
        from: { raw: 'a.w', nodeId: 'a', side: 'w' },
        to: { raw: 'b.e', nodeId: 'b', side: 'e' },
        label: 'Total Span',
        offset: -1.5,
        accent: true,
      },
      {
        id: 'd2',
        from: [2, 6],
        to: [2, 10],
        offset: -1,
        accent: false,
      },
    ]
    const notes: ResolvedNote[] = [
      {
        id: 'n1',
        to: { raw: 'a', nodeId: 'a' },
        side: 'sw',
        dist: 2,
        text: 'Ingress',
        n: '1',
      },
      {
        id: 'n2',
        to: { raw: 'a', nodeId: 'a' },
        text: 'Auto Side',
      },
    ]
    const marks: ResolvedMark[] = [
      {
        id: 'm1',
        kind: 'orbit',
        at: { raw: 'b', nodeId: 'b' },
        r: 2,
        accent: true,
      },
    ]

    const scene = layoutBlueprint(
      makeAnalyzed([root], { dims, notes, marks }),
    )
    expect(scene.dims).toHaveLength(2)
    const [d1, d2] = scene.dims
    expect(must(d1, 'd1').vertical).toBe(false)
    expect(must(d1, 'd1').label).toBe('Total Span')
    expect(must(d2, 'd2').vertical).toBe(true)

    expect(scene.notes).toHaveLength(2)
    const [n1, n2] = scene.notes
    expect(must(n1, 'n1').flip).toBe(true)
    expect(must(n1, 'n1').part).toBe('a')
    expect(must(n2, 'n2').anchor).toBeDefined()

    expect(scene.marks).toHaveLength(1)
    const [m1] = scene.marks
    expect(must(m1, 'm1').kind).toBe('orbit')
    expect(must(m1, 'm1').r).toBe(2 * UNIT)
  })

  test('planDim automatically clears intermediate boxes and groups', () => {
    const grp = container(
      'edge',
      'group',
      [
        shape('edge.waf', 'box', { size: [4, 2] }),
        shape('edge.cdn', 'box', { size: [4, 2] }),
        shape('edge.auth', 'box', { size: [4, 2] }),
      ],
      { label: 'Edge Layer', padding: 1 },
    )
    const root = container(
      'r',
      'row',
      [
        shape('client', 'box', { size: [4, 2] }),
        grp,
        shape('api', 'box', { size: [4, 2] }),
      ],
      { gap: 2, align: 'center' },
    )
    const dims: ResolvedDim[] = [
      {
        id: 'd-span',
        from: { raw: 'client.w', nodeId: 'client', side: 'w' },
        to: { raw: 'api.e', nodeId: 'api', side: 'e' },
        label: 'request path',
        accent: false,
      },
    ]
    const scene = layoutBlueprint(makeAnalyzed([root], { dims }))
    const dim = must(scene.dims[0], 'dim')
    const edgeGroup = must(
      scene.groups.find((g) => g.scopedId === 'edge'),
      'edge group',
    )
    expect(dim.line[0][1]).toBeGreaterThanOrEqual(
      edgeGroup.rect.y + edgeGroup.rect.h + UNIT,
    )
    for (const part of scene.parts) {
      expect(
        segmentIntersectsRect(dim.line[0], dim.line[1], part.rect, 0.5),
      ).toBe(false)
    }
  })

  test('planNote dodges port pins on the targeted part edge', () => {
    const root = container('m', 'manual', [
      shape('api', 'box', {
        at: [2, 4],
        size: [4, 3],
        ports: [{ id: 'err', side: 'n', along: 0.5 }],
      }),
    ])
    const notes: ResolvedNote[] = [
      {
        id: 'n-api',
        to: { raw: 'api', nodeId: 'api' },
        side: 'n',
        text: 'Primary handler',
        n: '1',
      },
    ]
    const scene = layoutBlueprint(makeAnalyzed([root], { notes }))
    const api = must(
      scene.parts.find((p) => p.scopedId === 'api'),
      'api',
    )
    const errPort = must(
      api.ports.find((p) => p.id === 'err'),
      'err port',
    )
    const note = must(scene.notes[0], 'note')
    const dist = Math.hypot(
      note.target[0] - errPort.at[0],
      note.target[1] - errPort.at[1],
    )
    expect(dist).toBeGreaterThanOrEqual(10)
  })
})
