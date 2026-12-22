import { describe, expect, test } from 'bun:test'

import { compileLineform } from '#src/compile'
import type {
  AnalyzedLineform,
  LineformAnalysis,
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
} from '#src/ir'
import { layoutLineform } from '#src/layout'
import {
  ISO_STORE_LIFT,
  MARGIN,
  UNIT,
  auditSceneCollisions,
  facing,
  groupBadgeRect,
  groupHeaderRect,
  groupLabelObstacles,
  inflateRect,
  isoPoint,
  nodeBadgeRect,
  pointInRect,
  rectsOverlap,
  routeWire,
  roundedPath,
  segmentIntersectsRect,
  segmentNearRectBorder,
  segmentRidesRectBorder,
  sidePoint,
  wirePillRect,
} from '#src/route'
import { computeStraightOverlapAlong } from '#src/route/ports'

const BASE_ANALYSIS: LineformAnalysis = {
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

function must<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error(`missing ${label}`)
  return value
}

function make_analyzed(
  nodes: readonly ResolvedNode[],
  extra: {
    projection?: 'plan' | 'iso'
    wires?: readonly ResolvedWire[]
    dims?: readonly ResolvedDim[]
    notes?: readonly ResolvedNote[]
    marks?: readonly ResolvedMark[]
  } = {},
): AnalyzedLineform {
  const nodeIndex = new Map<string, ResolvedNode>()
  index_tree(nodes, nodeIndex)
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

function assert_no_obstacle_intersections(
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
    const scene = layoutLineform(
      make_analyzed([root], {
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
    assert_no_obstacle_intersections(w1.points, [blocker.rect])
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
    assert_no_obstacle_intersections(pts, obstacles)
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
    const scene = layoutLineform(
      make_analyzed([root], {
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
    assert_no_obstacle_intersections(around.points, [gMid.rect])
  })

  test('wraps around source and target boxes for reverse-facing sides', () => {
    const root = container('m', 'manual', [
      shape('a', 'box', { at: [2, 2], size: [4, 2] }),
      shape('b', 'box', { at: [10, 2], size: [4, 2] }),
    ])
    const scene = layoutLineform(
      make_analyzed([root], {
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
    assert_no_obstacle_intersections(
      wrap.points,
      scene.parts.map((p) => p.rect),
    )
  })

  test('honors explicit via waypoints verbatim', () => {
    const root = container('m', 'manual', [
      shape('a', 'box', { at: [0, 0], size: [4, 2] }),
      shape('b', 'box', { at: [10, 0], size: [4, 2] }),
    ])
    const scene = layoutLineform(
      make_analyzed([root], {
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

describe('port positioning and shared-trunk fan-out', () => {
  test('merges homogeneous 1-to-N fan-out onto a shared centered stem and orthogonal trunk', () => {
    const root = container('m', 'manual', [
      shape('hub', 'box', { at: [0, 4], size: [4, 4] }),
      shape('t1', 'box', { at: [10, 0], size: [4, 2] }),
      shape('t2', 'box', { at: [10, 5], size: [4, 2] }),
      shape('t3', 'box', { at: [10, 10], size: [4, 2] }),
    ])
    const scene = layoutLineform(
      make_analyzed([root], {
        wires: [
          wire('w1', 'hub', 't1'),
          wire('w2', 'hub', 't2'),
          wire('w3', 'hub', 't3'),
        ],
      }),
    )
    const startYs = scene.wires.map((w) => w.points[0]?.[1] ?? 0)
    expect(new Set(startYs).size).toBe(1)
    const bentTrunks = scene.wires
      .filter((w) => w.points.length >= 4)
      .map((w) => w.points[1]?.[0] ?? 0)
    expect(bentTrunks.length).toBe(2)
    expect(bentTrunks[0]).toBeCloseTo(bentTrunks[1]!, 1)
    const report = auditSceneCollisions(
      scene.wires,
      scene.parts,
      scene.groups,
    )
    expect(report.totalSeverity).toBe(0)
  })

  test('fans out distinct-colored wires sharing one side so colors never collide on a stem', () => {
    const root = container('m', 'manual', [
      shape('hub', 'box', { at: [0, 4], size: [4, 4] }),
      shape('t1', 'box', { at: [10, 0], size: [4, 2] }),
      shape('t2', 'box', { at: [10, 5], size: [4, 2] }),
      shape('t3', 'box', { at: [10, 10], size: [4, 2] }),
    ])
    const scene = layoutLineform(
      make_analyzed([root], {
        wires: [
          wire('w1', 'hub', 't1', { color: 'blue' }),
          wire('w2', 'hub', 't2', { color: 'green' }),
          wire('w3', 'hub', 't3', { color: 'yellow' }),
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
    const scene = layoutLineform(
      make_analyzed([root], {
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
    const scene = layoutLineform(
      make_analyzed([stack], {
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
    const scene = layoutLineform(
      make_analyzed([plate], {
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

    const scene = layoutLineform(
      make_analyzed([root], { dims, notes, marks }),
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
    const scene = layoutLineform(make_analyzed([root], { dims }))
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
    const scene = layoutLineform(make_analyzed([root], { notes }))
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

function parse_iso_plane_projector(
  plane: string | undefined,
): (u: number, v: number) => Point {
  const src = must(plane, 'plane')
  const tm = must(
    src.match(/translate\(([-\d.]+)\s+([-\d.]+)\)/) ?? undefined,
    'translate',
  )
  const mm = must(
    src.match(/matrix\(([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/) ??
      undefined,
    'matrix',
  )
  const tx = Number(tm[1])
  const ty = Number(tm[2])
  const a = Number(mm[1])
  const b = Number(mm[2])
  const c = Number(mm[3])
  const d = Number(mm[4])
  return (u, v) => [a * u + c * v + tx, b * u + d * v + ty]
}

describe('Wave B smart routing intelligence — multi-side, straight snap, asymmetric elbows, self-loops, parallel & smooth curves', () => {
  test('routes Monitor -> Host (health) as clean 1-bend Monitor.w -> Host.s L-route clearing group borders and dispatch pill', () => {
    const grp = container(
      'pool',
      'group',
      [
        shape('pool.w1', 'box', { size: [4, 2], label: 'Worker 1' }),
        shape('pool.w2', 'box', { size: [4, 2], label: 'Worker 2' }),
      ],
      {
        label: 'Worker Pool',
        padding: 1,
        anchor: { rightOf: 'host', gap: 5 },
      },
    )
    const root = container('m', 'manual', [
      shape('host', 'box', { at: [0, 0], size: [4, 2], label: 'Host' }),
      grp,
      shape('monitor', 'box', {
        size: [4, 2],
        label: 'Monitor',
        anchor: { below: 'pool', gap: 2 },
      }),
    ])
    const scene = layoutLineform(
      make_analyzed([root], {
        wires: [
          wire('w-dispatch', 'host', 'pool.w1', { label: 'dispatch' }),
          wire('w-health', 'monitor', 'host', { label: 'health' }),
        ],
      }),
    )
    const dispatch = must(
      scene.wires.find((w) => w.id === 'w-dispatch'),
      'dispatch',
    )
    const health = must(
      scene.wires.find((w) => w.id === 'w-health'),
      'health',
    )
    const host = must(
      scene.parts.find((p) => p.scopedId === 'host'),
      'host',
    )
    const monitor = must(
      scene.parts.find((p) => p.scopedId === 'monitor'),
      'monitor',
    )
    const pool = must(
      scene.groups.find((g) => g.scopedId === 'pool'),
      'pool',
    )
    expect(health.points).toHaveLength(3)
    expect(health.points[0]?.[0]).toBeCloseTo(monitor.rect.x, 1)
    expect(health.points.at(-1)?.[1]).toBeCloseTo(
      host.rect.y + host.rect.h,
      1,
    )
    for (let i = 0; i < health.points.length - 1; i += 1) {
      expect(
        segmentNearRectBorder(
          health.points[i]!,
          health.points[i + 1]!,
          pool.rect,
          6,
        ),
      ).toBe(false)
    }
    const dispatchPill = wirePillRect(dispatch.labelAt!, 'dispatch')
    const healthPill = wirePillRect(health.labelAt!, 'health')
    expect(rectsOverlap(dispatchPill, healthPill, 0)).toBe(false)
  })

  test('snaps overlapping-peer ports straight between 40px box and 50px store/chip with zero Z-jog', () => {
    const root = container('m', 'manual', [
      shape('svc', 'box', { at: [0, 0], size: [4, 2], label: 'Service' }),
      shape('db', 'store', {
        at: [8, 0],
        size: [4, 2.5],
        label: 'Metrics',
      }),
      shape('agent', 'chip', {
        at: [16, 0],
        size: [4, 2.5],
        label: 'OTel',
      }),
    ])
    const scene = layoutLineform(
      make_analyzed([root], {
        wires: [
          wire('otlp', 'svc', 'db', { label: 'OTLP' }),
          wire('scrape', 'db', 'agent', { label: 'scrape' }),
        ],
      }),
    )
    for (const w of scene.wires) {
      expect(w.points).toHaveLength(2)
      expect(w.points[0]?.[1]).toBeCloseTo(w.points[1]?.[1] ?? -1, 3)
    }
  })

  test('shifts labeled hh elbow asymmetrically so xDS config sits on a wide horizontal run', () => {
    const root = container('m', 'manual', [
      shape('cp', 'box', { at: [0, 0], size: [4, 2], label: 'Control' }),
      shape('dp', 'box', { at: [10, 3], size: [4, 2], label: 'Proxy' }),
    ])
    const scene = layoutLineform(
      make_analyzed([root], {
        wires: [
          {
            id: 'xds',
            from: { raw: 'cp.e', nodeId: 'cp', side: 'e' },
            to: { raw: 'dp.w', nodeId: 'dp', side: 'w' },
            label: 'xDS config',
            style: 'line',
            arrow: 'end',
            accent: false,
          },
        ],
      }),
    )
    const xds = must(scene.wires[0], 'xds')
    const p0 = must(xds.points[0], 'p0')
    const p1 = must(xds.points[1], 'p1')
    const pEnd = must(xds.points.at(-1), 'pEnd')
    const lbl = must(xds.labelAt, 'labelAt')
    const midX = (p0[0] + pEnd[0]) / 2
    expect(Math.abs(p1[0] - midX)).toBeGreaterThan(10)
    const distY = Math.min(
      Math.abs(lbl[1] - p0[1]),
      Math.abs(lbl[1] - pEnd[1]),
    )
    expect(distY).toBeLessThan(1)
  })

  test('routes self-loops cleanly outside the box with unobstructed labelAt', () => {
    const root = container('m', 'manual', [
      shape('retry', 'box', { at: [4, 4], size: [4, 2], label: 'Retry' }),
    ])
    const scene = layoutLineform(
      make_analyzed([root], {
        wires: [wire('self', 'retry', 'retry', { label: 'backoff' })],
      }),
    )
    const box = must(scene.parts[0], 'retry')
    const loop = must(scene.wires[0], 'self')
    expect(loop.points).toHaveLength(4)
    expect(loop.labelAt).toBeDefined()
    const pill = wirePillRect(loop.labelAt!, 'backoff')
    expect(rectsOverlap(pill, box.rect, 0)).toBe(false)
  })

  test('separates bidirectional parallel edges and curves smooth cubic Beziers apart', () => {
    const root = container('m', 'manual', [
      shape('a', 'box', { at: [0, 2], size: [5, 3], label: 'ActiveGPU' }),
      shape('b', 'box', {
        at: [12, 2],
        size: [5, 3],
        label: 'SingleRetry',
      }),
    ])
    const orthoScene = layoutLineform(
      make_analyzed([root], {
        wires: [
          wire('ab', 'a', 'b', { label: 'fault' }),
          wire('ba', 'b', 'a', { label: 'recover' }),
        ],
      }),
    )
    const o1Start = must(
      must(orthoScene.wires[0], 'o1').points[0],
      'o1Start',
    )
    const o2Start = must(
      must(orthoScene.wires[1], 'o2').points[0],
      'o2Start',
    )
    expect(Math.abs(o1Start[1] - o2Start[1])).toBeGreaterThan(10)

    const smoothScene = layoutLineform(
      make_analyzed([root], {
        wires: [
          wire('s1', 'a', 'b', { label: 'fault', curve: 'smooth' }),
          wire('s2', 'b', 'a', { label: 'recover', curve: 'smooth' }),
        ],
      }),
    )
    const s1 = must(smoothScene.wires[0], 's1')
    const s2 = must(smoothScene.wires[1], 's2')
    const s1Lbl = must(s1.labelAt, 's1Lbl')
    const s2Lbl = must(s2.labelAt, 's2Lbl')
    expect(s1.d).toContain(' C ')
    expect(s2.d).toContain(' C ')
    expect(Math.abs(s1Lbl[1] - s2Lbl[1])).toBeGreaterThan(20)
  })

  test('honors explicit dim offset=0 verbatim and anchors iso notes to diamond tips on an aligned rail', () => {
    const root = container('m', 'manual', [
      shape('a', 'box', { at: [2, 2], size: [8, 2] }),
    ])
    const dimScene = layoutLineform(
      make_analyzed([root], {
        dims: [
          {
            id: 'd-zero',
            from: [2, 0.5],
            to: [10, 0.5],
            label: 'Header',
            offset: 0,
            accent: false,
          },
        ],
      }),
    )
    const d0 = must(dimScene.dims[0], 'd-zero')
    const ext0 = must(d0.extensions[0], 'ext0')
    expect(d0.line[0][1]).toBeCloseTo(MARGIN + 0.5 * UNIT, 2)
    expect(ext0[0][1]).toBeCloseTo(d0.line[0][1], 2)

    const isoStack = container('st', 'stack', [
      shape('p0', 'box', { size: [8, 4], z: 0, label: 'Bottom' }),
      shape('p1', 'box', { size: [8, 4], z: 4, label: 'Mid' }),
      shape('p2', 'box', { size: [8, 4], z: 8, label: 'Top' }),
    ])
    const isoScene = layoutLineform(
      make_analyzed([isoStack], {
        projection: 'iso',
        notes: [
          {
            id: 'n0',
            to: { raw: 'p0', nodeId: 'p0' },
            side: 'e',
            text: 'Layer 0',
          },
          {
            id: 'n1',
            to: { raw: 'p1', nodeId: 'p1' },
            side: 'e',
            text: 'Layer 1',
          },
          {
            id: 'n2',
            to: { raw: 'p2', nodeId: 'p2' },
            side: 'e',
            text: 'Layer 2',
          },
        ],
      }),
    )
    const n0 = must(isoScene.notes[0], 'n0')
    const n1 = must(isoScene.notes[1], 'n1')
    const n2 = must(isoScene.notes[2], 'n2')
    expect(n0.anchor[0]).toBeCloseTo(n1.anchor[0], 2)
    expect(n1.anchor[0]).toBeCloseTo(n2.anchor[0], 2)
    const p0 = must(
      isoScene.parts.find((p) => p.scopedId === 'p0'),
      'p0',
    )
    expect(n0.target[0]).toBeGreaterThan(p0.rect.x)
  })

  test('offsets defaultRiserAt away from nested child label centers', () => {
    const lower = shape('data', 'plate', {
      label: 'Data',
      children: [
        shape('pg', 'store', { size: [4, 2.5], label: 'Postgres' }),
      ],
    })
    const upper = shape('app', 'plate', {
      label: 'App',
      children: [shape('api', 'box', { size: [4, 2], label: 'API' })],
    })
    const st = container('st', 'stack', [lower, upper], { dz: 5 })
    const scene = layoutLineform(
      make_analyzed([st], {
        projection: 'iso',
        wires: [wire('r', 'api', 'pg', { style: 'signal' })],
      }),
    )
    const pg = must(
      scene.parts.find((p) => p.scopedId === 'pg'),
      'pg',
    )
    const riser = must(scene.wires[0], 'riser')
    expect(riser.under).toBe('app')
    const centerPt = isoPoint(
      [
        (pg.rect.x + pg.rect.w / 2) / UNIT,
        (pg.rect.y + pg.rect.h / 2) / UNIT,
      ],
      pg.z ?? 0,
      [0, 0],
    )
    expect(riser.points.at(-1)?.[0]).not.toBeCloseTo(centerPt[0], 0)
  })

  test('clamps unconstrained straight overlap ports strictly inside [0.22, 0.78]', () => {
    const cornerOnly = computeStraightOverlapAlong(
      { x: 0, y: 0, w: 100, h: 40 },
      'e',
      { x: 140, y: 35, w: 100, h: 40 },
      'w',
    )
    expect(cornerOnly).toBeUndefined()

    const overlap = must(
      computeStraightOverlapAlong(
        { x: 0, y: 0, w: 100, h: 40 },
        'e',
        { x: 140, y: 10, w: 100, h: 40 },
        'w',
      ),
      'overlap',
    )
    expect(overlap.alongA).toBeGreaterThanOrEqual(0.22)
    expect(overlap.alongA).toBeLessThanOrEqual(0.78)
    expect(overlap.alongB).toBeGreaterThanOrEqual(0.22)
    expect(overlap.alongB).toBeLessThanOrEqual(0.78)
  })

  test('routes symmetric Queue.e -> Worker 1/2.w LR fork while preserving 1-bend Monitor.w -> Host.s L-route', () => {
    const autoPool = container(
      'pool.auto',
      'auto',
      [
        shape('pool.q', 'bus', { label: 'Queue' }),
        shape('pool.w1', 'box', { label: 'Worker 1' }),
        shape('pool.w2', 'box', { label: 'Worker 2' }),
      ],
      { dir: 'lr', gap: 1.5 },
    )
    const grp = container('pool', 'group', [autoPool], {
      label: 'Worker Pool',
      anchor: { rightOf: 'host' },
    })
    const root = container('m', 'manual', [
      shape('host', 'box', { at: [0, 0], label: 'Host' }),
      grp,
      shape('mon', 'box', {
        label: 'Monitor',
        anchor: { below: 'pool', align: 'center' },
      }),
    ])
    const scene = layoutLineform(
      make_analyzed([root], {
        wires: [
          wire('q-w1', 'pool.q', 'pool.w1'),
          wire('q-w2', 'pool.q', 'pool.w2'),
          wire('dispatch', 'host', 'pool.q', { label: 'dispatch' }),
          wire('health', 'mon', 'host', { label: 'health' }),
        ],
      }),
    )
    const q = must(
      scene.parts.find((p) => p.scopedId === 'pool.q'),
      'pool.q',
    )
    const w1Part = must(
      scene.parts.find((p) => p.scopedId === 'pool.w1'),
      'pool.w1',
    )
    const w2Part = must(
      scene.parts.find((p) => p.scopedId === 'pool.w2'),
      'pool.w2',
    )
    const host = must(
      scene.parts.find((p) => p.scopedId === 'host'),
      'host',
    )
    const mon = must(
      scene.parts.find((p) => p.scopedId === 'mon'),
      'mon',
    )
    const fw1 = must(
      scene.wires.find((w) => w.id === 'q-w1'),
      'q-w1',
    )
    const fw2 = must(
      scene.wires.find((w) => w.id === 'q-w2'),
      'q-w2',
    )
    const health = must(
      scene.wires.find((w) => w.id === 'health'),
      'health',
    )

    const fw1Start = must(fw1.points[0], 'fw1Start')
    const fw2Start = must(fw2.points[0], 'fw2Start')
    const fw1End = must(fw1.points.at(-1), 'fw1End')
    const fw2End = must(fw2.points.at(-1), 'fw2End')
    expect(fw1Start[0]).toBeCloseTo(q.rect.x + q.rect.w, 1)
    expect(fw2Start[0]).toBeCloseTo(q.rect.x + q.rect.w, 1)
    expect(fw1End[0]).toBeCloseTo(w1Part.rect.x, 1)
    expect(fw2End[0]).toBeCloseTo(w2Part.rect.x, 1)
    const along1 = (fw1Start[1] - q.rect.y) / q.rect.h
    const along2 = (fw2Start[1] - q.rect.y) / q.rect.h
    expect(along1).toBeCloseTo(0.5, 2)
    expect(along2).toBeCloseTo(0.5, 2)
    expect(fw1.points[1]![0]).toBeCloseTo(fw2.points[1]![0], 1)

    const hStart = must(health.points[0], 'hStart')
    const hEnd = must(health.points.at(-1), 'hEnd')
    expect(health.points).toHaveLength(3)
    expect(hStart[0]).toBeCloseTo(mon.rect.x, 1)
    expect(hEnd[1]).toBeCloseTo(host.rect.y + host.rect.h, 1)
  })

  test('pushes ancestor-group exit bends >= 14px clear of dashed group borders', () => {
    const edgeAuto = container(
      'edge.auto',
      'auto',
      [
        shape('edge.waf', 'box', { label: 'WAF' }),
        shape('edge.cdn', 'box', { label: 'CDN' }),
        shape('edge.auth', 'box', { label: 'Auth' }),
      ],
      { dir: 'tb', gap: 1 },
    )
    const edge = container('edge', 'group', [edgeAuto], {
      label: 'Edge Layer',
      badge: 'TLS',
    })
    const rightCol = container(
      'right',
      'col',
      [
        shape('api', 'box', {
          label: 'API',
          ports: [{ id: 'in' }, { id: 'db' }, { id: 'err' }],
        }),
        shape('db', 'store', { label: 'Postgres', badge: 'PG16' }),
      ],
      { gap: 1.5, align: 'center' },
    )
    const root = container(
      'row',
      'row',
      [shape('client', 'box', { label: 'Client' }), edge, rightCol],
      { gap: 2, align: 'center' },
    )
    const scene = layoutLineform(
      make_analyzed([root], {
        wires: [
          wire('w1', 'edge.waf', 'edge.cdn'),
          wire('w2', 'edge.cdn', 'edge.auth'),
          wire('w3', 'client', 'edge.waf', { label: 'HTTPS' }),
          {
            id: 'jwt',
            from: { raw: 'edge.auth', nodeId: 'edge.auth' },
            to: { raw: 'api.in', nodeId: 'api', portId: 'in' },
            label: 'JWT',
            style: 'line',
            arrow: 'end',
            accent: false,
          },
          {
            id: 'sql',
            from: { raw: 'api.db', nodeId: 'api', portId: 'db' },
            to: { raw: 'db', nodeId: 'db' },
            label: 'SQL',
            style: 'line',
            arrow: 'end',
            accent: false,
          },
        ],
        dims: [
          {
            id: 'req',
            from: { raw: 'client.w', nodeId: 'client', side: 'w' },
            to: { raw: 'api.e', nodeId: 'api', side: 'e' },
            label: 'request path',
            accent: false,
          },
        ],
      }),
    )
    const edgeGrp = must(
      scene.groups.find((g) => g.scopedId === 'edge'),
      'edge group',
    )
    const jwt = must(
      scene.wires.find((w) => w.id === 'jwt'),
      'jwt wire',
    )
    const api = must(
      scene.parts.find((p) => p.scopedId === 'api'),
      'api',
    )
    const db = must(
      scene.parts.find((p) => p.scopedId === 'db'),
      'db',
    )
    const edgeRight = edgeGrp.rect.x + edgeGrp.rect.w
    for (let i = 0; i < jwt.points.length - 1; i += 1) {
      const a = must(jwt.points[i], 'seg a')
      const b = must(jwt.points[i + 1], 'seg b')
      expect(segmentRidesRectBorder(a, b, edgeGrp.rect, 14)).toBe(false)
      if (Math.abs(a[0] - b[0]) <= 0.5) {
        expect(Math.abs(a[0] - edgeRight)).toBeGreaterThanOrEqual(14)
        expect(a[0]).toBeGreaterThan(edgeRight)
        expect(a[0]).toBeLessThan(api.rect.x)
      }
    }

    const reqDim = must(scene.dims[0], 'req dim')
    const rightExt = must(reqDim.extensions[1], 'right dim extension')
    // Right extension from api.e must be trimmed past Postgres bottom edge (+6px)
    expect(rightExt[0][1]).toBeGreaterThanOrEqual(
      db.rect.y + db.rect.h + 5.5,
    )
    expect(
      segmentIntersectsRect(rightExt[0], rightExt[1], db.rect, 0.5),
    ).toBe(false)
  })

  test('lands isometric risers targeting 2.5D lifted store volumes cleanly on their lifted top face', () => {
    const bottom = shape('bottom', 'plate', {
      label: 'Storage Plane',
      children: [
        container(
          'bottom.row',
          'row',
          [
            shape('bottom.pg', 'store', { label: 'Postgres' }),
            shape('bottom.s3', 'store', { label: 'Object Store' }),
          ],
          { gap: 1 },
        ),
      ],
    })
    const top = shape('top', 'plate', {
      label: 'Compute Plane',
      children: [
        container(
          'top.row',
          'row',
          [
            shape('top.web', 'box', { label: 'Web SSR' }),
            shape('top.jobs', 'box', { label: 'Jobs' }),
          ],
          { gap: 1 },
        ),
      ],
    })
    const st = container('st', 'stack', [bottom, top])
    const scene = layoutLineform(
      make_analyzed([st], {
        projection: 'iso',
        wires: [
          wire('w-pg', 'top.web', 'bottom.pg'),
          wire('w-s3', 'top.jobs', 'bottom.s3'),
        ],
      }),
    )
    const liftPx = ISO_STORE_LIFT * UNIT
    for (const [wireId, storeId] of [
      ['w-pg', 'bottom.pg'],
      ['w-s3', 'bottom.s3'],
    ] as const) {
      const w = must(
        scene.wires.find((item) => item.id === wireId),
        wireId,
      )
      const store = must(
        scene.parts.find((p) => p.scopedId === storeId),
        storeId,
      )
      const p0 = must(w.points[0], 'start')
      const p1 = must(w.points[1], 'end')
      expect(p0[0]).toBeCloseTo(p1[0], 2)
      expect(p1[1]).toBeGreaterThan(p0[1])
      // Invert lifted top-face projection: [p1[0], p1[1] + liftPx] lies on store's plane inside store.rect
      const project = parse_iso_plane_projector(store.plane)
      const [ox, oy] = project(0, 0)
      const [ax, ay] = project(1, 0)
      const [bx, by] = project(0, 1)
      const det = (ax - ox) * (by - oy) - (bx - ox) * (ay - oy)
      const dx = p1[0] - ox
      const dy = p1[1] + liftPx - oy
      const u = (dx * (by - oy) - (bx - ox) * dy) / det
      const v = ((ax - ox) * dy - dx * (ay - oy)) / det
      expect(u).toBeGreaterThan(store.rect.x + 4)
      expect(u).toBeLessThan(store.rect.x + store.rect.w - 4)
      expect(v).toBeGreaterThan(store.rect.y + 4)
      expect(v).toBeLessThan(store.rect.y + store.rect.h - 4)
      // Must land cleanly outside the store's centered label area
      const labelW = Math.min(
        store.rect.w - 16,
        (store.label?.length ?? 6) * 7,
      )
      const labelBox: Rect = {
        x: store.rect.x + (store.rect.w - labelW) / 2,
        y: store.rect.y + store.rect.h / 2 - 8,
        w: labelW,
        h: 16,
      }
      expect(pointInRect([u, v], labelBox, 0)).toBe(false)
    }
  })

  test('aligns inter-column corridor wire pills on one axis with zero sibling wire or pill overlaps', () => {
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
    const compiler = container(
      'compiler',
      'group',
      [
        container(
          'compiler.auto',
          'auto',
          [
            shape('compiler.parse', 'box', { label: 'Comark + Limn' }),
            shape('compiler.lf', 'box', { label: 'Lineform + Mermaid' }),
            shape('compiler.idx', 'box', { label: 'Search Index' }),
          ],
          { dir: 'tb', gap: 1 },
        ),
      ],
      { label: 'Build Pipeline', badge: 'v0.2' },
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
    const root = container('row', 'row', [inputs, compiler, outputs], {
      gap: 2,
      align: 'center',
    })
    const scene = layoutLineform(
      make_analyzed([root], {
        wires: [
          wire('c1', 'compiler.parse', 'compiler.lf'),
          wire('c2', 'compiler.lf', 'compiler.idx'),
          wire('validate', 'inputs.spec', 'compiler.parse', {
            label: 'validate',
          }),
          wire('parse', 'inputs.docs', 'compiler.parse', {
            label: 'parse',
          }),
          wire('extend', 'inputs.ext', 'compiler.parse', {
            label: 'extend',
          }),
          wire('prerender', 'compiler.lf', 'outputs.html', {
            label: 'prerender',
          }),
          wire('chunk', 'compiler.idx', 'outputs.html', { label: 'chunk' }),
          wire('mirror', 'compiler.parse', 'outputs.md', {
            label: 'mirror',
          }),
          wire('index', 'compiler.parse', 'outputs.disco', {
            label: 'index',
          }),
        ],
      }),
    )

    const labeled = scene.wires.filter((w) => Boolean(w.label && w.labelAt))
    const byId = new Map(labeled.map((w) => [w.id, w]))
    const c1Xs = ['validate', 'parse', 'extend'].map(
      (id) => must(byId.get(id)?.labelAt, id)[0],
    )
    const c2Xs = ['mirror', 'index', 'prerender', 'chunk'].map(
      (id) => must(byId.get(id)?.labelAt, id)[0],
    )
    expect(Math.max(...c1Xs) - Math.min(...c1Xs)).toBeLessThanOrEqual(0.5)
    expect(Math.max(...c2Xs) - Math.min(...c2Xs)).toBeLessThanOrEqual(0.5)

    const assert_pill_clear_of_wire = (
      pill: Rect,
      otherPts: readonly Point[],
    ) => {
      for (let i = 0; i < otherPts.length - 1; i += 1) {
        const a = must(otherPts[i], 'seg a')
        const b = must(otherPts[i + 1], 'seg b')
        expect(segmentIntersectsRect(a, b, pill, 0)).toBe(false)
      }
    }
    const assert_pill_clear_of_all = (
      w: (typeof labeled)[number],
      all: typeof scene.wires,
    ) => {
      const pill = wirePillRect(must(w.labelAt, w.id), w.label)
      for (const other of all) {
        if (other.id !== w.id) assert_pill_clear_of_wire(pill, other.points)
      }
    }
    const assert_no_pill_pair_overlap = (pills: readonly Rect[]) => {
      for (let i = 0; i < pills.length; i += 1) {
        for (let j = i + 1; j < pills.length; j += 1) {
          expect(
            rectsOverlap(must(pills[i], 'a'), must(pills[j], 'b'), 0),
          ).toBe(false)
        }
      }
    }
    for (const w of labeled) assert_pill_clear_of_all(w, scene.wires)
    assert_no_pill_pair_overlap(
      labeled.map((w) => wirePillRect(must(w.labelAt, w.id), w.label)),
    )
  })

  test('aligns 1-to-3 fan-out corridor pills cleanly on the uncrowded destination side', () => {
    const src = container(
      'src',
      'group',
      [shape('src.hub', 'box', { label: 'Router' })],
      { label: 'Dispatcher', badge: 'HUB' },
    )
    const dst = container(
      'dst',
      'group',
      [
        container(
          'dst.col',
          'col',
          [
            shape('dst.a', 'box', { label: 'Worker A' }),
            shape('dst.b', 'box', { label: 'Worker B' }),
            shape('dst.c', 'box', { label: 'Worker C' }),
          ],
          { gap: 1 },
        ),
      ],
      { label: 'Workers', badge: 'POOL' },
    )
    const scene = layoutLineform(
      make_analyzed(
        [container('row', 'row', [src, dst], { gap: 2, align: 'center' })],
        {
          wires: [
            wire('a', 'src.hub', 'dst.a', { label: 'alpha' }),
            wire('b', 'src.hub', 'dst.b', { label: 'beta' }),
            wire('c', 'src.hub', 'dst.c', { label: 'gamma' }),
          ],
        },
      ),
    )
    const xs = scene.wires.map((w) => must(w.labelAt, w.id)[0])
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(0.5)
  })

  test('Prophecy Workspace hero aligns vertical corridor pills clear of Compiled Site header, ZERO TS badge, and group borders with straight overlap snap', () => {
    const heroDsl = `
@title "Prophecy Workspace"

col gap=2.4 align=center {
  row gap=1.8 align=stretch {
    spec: record "prophecy.toml" color=blue badge="SPEC v1" detail="Single declarative spec for metadata, navigation, theming, and discovery" {
      site: "title, nav"
      theme: "accent, brand"
      vars: "version"
      seo: "llms, markdown"
    }
    docs: record "content/" color=cyan badge="COMARK" detail="Flat single-locale Markdown with typed +++ props and underscore infrastructure" {
      index: "landing"
      guides: "docs"
      _partials: "includes"
      _theme: "user CSS"
    }
  }
  out: group "Compiled Site" badge="ZERO TS" {
    row gap=1.2 align=center {
      html: box "Static HTML" accent detail="Prerendered SvelteKit sheets, sidebar, ToC, Limn & Lineform SVG"
      search: box "Search Chunks" color=yellow detail="Lazy per-locale inverted index with typo tolerance"
      ai: store "AI & SEO" fill=hatch color=green detail="Per-page .md mirrors, llms.txt & sitemap.xml"
    }
  }
}

spec::s -> out.html::n "shell"
docs::s -> out.search::n "index"
docs::s -> out.ai::n "mirrors"
`
    const { scene } = compileLineform(heroDsl)
    const outGroup = must(
      scene.groups.find((g) => g.scopedId === 'out'),
      'out group',
    )
    const spec = must(
      scene.parts.find((p) => p.scopedId === 'spec'),
      'spec record',
    )
    const headerRect = must(groupHeaderRect(outGroup), 'group header rect')
    const badgeRect = must(groupBadgeRect(outGroup), 'group badge rect')
    const forbidden = groupLabelObstacles(outGroup)

    const byLabel = new Map(scene.wires.map((w) => [w.label, w]))
    const shell = must(byLabel.get('shell'), 'shell wire')
    const index = must(byLabel.get('index'), 'index wire')
    const mirrors = must(byLabel.get('mirrors'), 'mirrors wire')

    // Straight vertical drops for spec -> html and docs -> ai (zero ugly horizontal jog)
    expect(shell.points).toHaveLength(2)
    expect(must(shell.points[0], 's0')[0]).toBeCloseTo(
      must(shell.points[1], 's1')[0],
      2,
    )
    expect(mirrors.points).toHaveLength(2)
    expect(must(mirrors.points[0], 'm0')[0]).toBeCloseTo(
      must(mirrors.points[1], 'm1')[0],
      2,
    )

    // All three vertical corridor pills align on ONE crisp horizontal Y baseline
    const ys = [shell, index, mirrors].map((w) => must(w.labelAt, w.id)[1])
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(0.5)

    // Every pill sits strictly in the open corridor above the group header, badge, and top border band
    const topFloor = spec.rect.y + spec.rect.h
    const assert_clear = (pill: Rect) => {
      expect(pill.y).toBeGreaterThanOrEqual(topFloor)
      expect(pill.y + pill.h).toBeLessThanOrEqual(outGroup.rect.y - 10)
      expect(rectsOverlap(pill, headerRect, 0)).toBe(false)
      expect(rectsOverlap(pill, badgeRect, 0)).toBe(false)
      expect(forbidden.some((obs) => rectsOverlap(pill, obs, 0))).toBe(
        false,
      )
    }
    for (const w of [shell, index, mirrors]) {
      assert_clear(wirePillRect(must(w.labelAt, w.id), w.label))
    }

    // Wire segments themselves strictly clear Compiled Site header & ZERO TS badge (with >= 4px margin)
    const paddedHeader = inflateRect(headerRect, 4)
    const paddedBadge = inflateRect(badgeRect, 4)
    for (const w of [shell, index, mirrors]) {
      for (let i = 0; i < w.points.length - 1; i += 1) {
        const a = must(w.points[i], 'a')
        const b = must(w.points[i + 1], 'b')
        expect(segmentIntersectsRect(a, b, paddedHeader, 0.5)).toBe(false)
        expect(segmentIntersectsRect(a, b, paddedBadge, 0.5)).toBe(false)
      }
    }
    expect(
      auditSceneCollisions(scene.wires, scene.parts, scene.groups)
        .totalSeverity,
    ).toBe(0)
  })
})

describe('unified multi-pass collision solver', () => {
  test('separates collinear parallel trunks in multi-group pipelines with zero audit collisions', () => {
    const dsl = `
row gap=2 align=center {
  inputs: group "Authoring Inputs" badge="DATA" {
    col gap=1 align=stretch {
      spec: box "prophecy.toml"
      docs: box "content/*.md"
      ext: box "Plugins & Brands"
    }
  }
  compiler: group "Build Pipeline" badge="CHECK" {
    auto dir=tb gap=1 {
      parse: box "Comark + Limn"
      lf: box "Lineform + Mermaid"
      idx: box "Search Index"
      parse -> lf
      lf -> idx
    }
  }
  outputs: group "Generated Artifacts" badge="STATIC" {
    col gap=1 align=stretch {
      html: store "Static HTML"
      md: store "Per-Page .md"
      disco: store "llms.txt & Sitemap"
    }
  }
}
inputs.spec -> compiler.parse "validate"
inputs.docs -> compiler.parse "parse"
inputs.ext -> compiler.parse "extend"
compiler.lf -> outputs.html "prerender"
compiler.idx -> outputs.html "chunk"
compiler.parse -> outputs.md "mirror"
compiler.parse -> outputs.disco "index"
`
    const { scene } = compileLineform(dsl)
    const report = auditSceneCollisions(
      scene.wires,
      scene.parts,
      scene.groups,
    )
    expect(report.totalSeverity).toBe(0)
    expect(report.collidingWires).toEqual([])
  })

  test('routes around wide group headers and top-right node badges without slicing text', () => {
    const dsl = `
col gap=2.4 align=center {
  top: box "Upstream Controller"
  target: group "Very Long Group Header Banner" badge="LIVE" {
    svc: box "Worker" badge="V2"
  }
}
top::s -> target.svc::n "dispatch"
`
    const { scene } = compileLineform(dsl)
    const grp = must(scene.groups[0], 'target group')
    const svc = must(
      scene.parts.find((p) => p.scopedId === 'target.svc'),
      'svc',
    )
    const headerRect = must(groupHeaderRect(grp), 'header rect')
    const nodeBadge = must(nodeBadgeRect(svc), 'node badge rect')
    const wireObj = must(scene.wires[0], 'dispatch wire')
    for (let i = 0; i < wireObj.points.length - 1; i += 1) {
      const a = must(wireObj.points[i], 'a')
      const b = must(wireObj.points[i + 1], 'b')
      expect(segmentIntersectsRect(a, b, headerRect, 0.5)).toBe(false)
      expect(segmentIntersectsRect(a, b, nodeBadge, 0.5)).toBe(false)
    }
    expect(
      auditSceneCollisions(scene.wires, scene.parts, scene.groups)
        .totalSeverity,
    ).toBe(0)
  })
})
