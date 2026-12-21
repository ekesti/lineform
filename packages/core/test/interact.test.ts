import { describe, expect, test } from 'bun:test'

import {
  buildAdjacencyGraph,
  clearHover,
  clearPin,
  clearStep,
  createInteractionState,
  createViewport,
  fitToBox,
  getInspectorInfo,
  getInteractionSnapshot,
  goToStep,
  hoverPart,
  hoverWire,
  nextStep,
  panBy,
  pinPart,
  prevStep,
  resetLayers,
  resetViewport,
  setLayerVisible,
  setTraceMode,
  toggleLayer,
  togglePinPart,
  traceFromPart,
  traceFromWire,
  viewportTransform,
  zoomAt,
  zoomIn,
  zoomOut,
} from '#src/interact'
import type { BlueprintScene } from '#src/ir'

function make_graph_scene(): BlueprintScene {
  return {
    width: 600,
    height: 300,
    field: { x: 20, y: 20, w: 560, h: 260 },
    variant: 'draft',
    iso: false,
    seed: 1,
    parts: [
      {
        key: 'a',
        scopedId: 'a',
        shape: 'box',
        rect: { x: 20, y: 40, w: 80, h: 40 },
        fill: 'none',
        accent: false,
        label: 'Client',
        note: 'Browser',
        detail: 'Sends HTTP requests',
        href: 'https://ekesti.dev/client',
        layer: 'edge',
        ports: [{ id: 'out', side: 'e', at: [100, 60], along: 0.5 }],
      },
      {
        key: 'b',
        scopedId: 'b',
        shape: 'box',
        rect: { x: 160, y: 40, w: 80, h: 40 },
        fill: 'none',
        accent: false,
        label: 'Gateway',
        layer: 'edge',
        ports: [],
      },
      {
        key: 'c',
        scopedId: 'c',
        shape: 'chip',
        rect: { x: 300, y: 40, w: 80, h: 40 },
        fill: 'none',
        accent: false,
        label: 'Service',
        layer: 'core',
        ports: [],
      },
      {
        key: 'd',
        scopedId: 'd',
        shape: 'store',
        rect: { x: 440, y: 40, w: 80, h: 40 },
        fill: 'none',
        accent: false,
        label: 'Database',
        layer: 'data',
        ports: [],
      },
      {
        key: 'isolated',
        scopedId: 'isolated',
        shape: 'circle',
        rect: { x: 20, y: 180, w: 50, h: 50 },
        fill: 'none',
        accent: false,
        label: 'Metrics',
        layer: 'obs',
        ports: [],
      },
    ],
    groups: [],
    wires: [
      {
        id: 'w1',
        points: [
          [100, 60],
          [160, 60],
        ],
        d: 'M 100 60 L 160 60',
        style: 'line',
        arrow: 'end',
        ends: ['a', 'b'],
        label: 'HTTPS',
        accent: false,
      },
      {
        id: 'w2',
        points: [
          [240, 60],
          [300, 60],
        ],
        d: 'M 240 60 L 300 60',
        style: 'signal',
        arrow: 'end',
        ends: ['b', 'c'],
        label: 'RPC',
        accent: true,
      },
      {
        id: 'w3',
        points: [
          [380, 60],
          [440, 60],
        ],
        d: 'M 380 60 L 440 60',
        style: 'line',
        arrow: 'end',
        ends: ['c', 'd'],
        label: 'SQL',
        accent: false,
      },
      {
        id: 'w-cycle',
        points: [
          [340, 80],
          [200, 80],
        ],
        d: 'M 340 80 L 200 80',
        style: 'dashed',
        arrow: 'end',
        ends: ['c', 'b'],
        label: 'retry',
        accent: false,
      },
    ],
    dims: [],
    notes: [],
    marks: [],
    steps: [
      {
        id: 's1',
        index: 0,
        title: 'Ingress',
        caption: 'Requests enter through Gateway',
        focus: ['a', 'b'],
        wires: ['w1'],
        layers: ['edge'],
      },
      {
        id: 's2',
        index: 1,
        title: 'Persistence',
        caption: 'Service writes to Database',
        focus: ['c', 'd'],
        wires: ['w3'],
        layers: ['core', 'data', 'obs'],
      },
    ],
    layers: [
      { id: 'edge', label: 'Edge', visible: true },
      { id: 'core', label: 'Core', visible: true },
      { id: 'data', label: 'Data', visible: true },
      { id: 'obs', label: 'Observability', visible: false },
    ],
    analysis: {
      staticOnly: false,
      hasAnimations: true,
      hasSignals: true,
      hasIso: false,
      hasSteps: true,
      hasLayers: true,
      hasLinks: true,
      hasDetails: true,
      usedPatterns: [],
      usedMarkers: ['arrow'],
      usedShapes: ['box', 'chip', 'store', 'circle'],
      usedColors: [],
      hasSequence: false,
      hasSmoothCurves: false,
      nodeCount: 5,
      wireCount: 4,
      groupCount: 0,
      routingComplexity: 'trivial',
    },
    diagnostics: [],
  }
}

describe('graph BFS tracing', () => {
  test('supports direct, downstream, upstream, and all modes safely with cycles', () => {
    const graph = buildAdjacencyGraph(make_graph_scene())

    const directB = traceFromPart(graph, 'b', 'direct')
    expect([...directB.parts].sort()).toEqual(['a', 'b', 'c'])
    expect([...directB.wires].sort()).toEqual(['w-cycle', 'w1', 'w2'])

    const downB = traceFromPart(graph, 'b', 'downstream')
    expect([...downB.parts].sort()).toEqual(['b', 'c', 'd'])
    expect([...downB.wires].sort()).toEqual(['w-cycle', 'w2', 'w3'])

    const upC = traceFromPart(graph, 'c', 'upstream')
    expect([...upC.parts].sort()).toEqual(['a', 'b', 'c'])
    expect([...upC.wires].sort()).toEqual(['w-cycle', 'w1', 'w2'])

    const allA = traceFromPart(graph, 'a', 'all')
    expect([...allA.parts].sort()).toEqual(['a', 'b', 'c', 'd'])
    expect(allA.parts.has('isolated')).toBe(false)

    const wireTrace = traceFromWire(graph, 'w2')
    expect([...wireTrace.parts].sort()).toEqual(['b', 'c'])
    expect([...wireTrace.wires]).toEqual(['w2'])

    expect(traceFromPart(graph, 'missing', 'all').parts.size).toBe(0)
    expect(traceFromWire(graph, 'missing').wires.size).toBe(0)
  })
})

describe('hover vs pin precedence and inspector', () => {
  test('pin takes precedence over hover and respects traceMode', () => {
    let state = createInteractionState(make_graph_scene())

    state = hoverPart(state, 'a')
    let snap = getInteractionSnapshot(state)
    expect(snap.dimmed).toBe(true)
    expect([...snap.activeParts].sort()).toEqual(['a', 'b'])
    expect(snap.inspectedPart?.label).toBe('Client')

    state = pinPart(state, 'c')
    state = hoverPart(state, 'a')
    snap = getInteractionSnapshot(state)
    expect(snap.pinnedPart).toBe('c')
    expect(snap.hoveredPart).toBe('a')
    expect(snap.inspectedPart?.id).toBe('c')
    expect(snap.activeParts.has('d')).toBe(true)

    state = setTraceMode(state, 'downstream')
    snap = getInteractionSnapshot(state)
    expect([...snap.activeParts].sort()).toEqual(['b', 'c', 'd'])

    state = togglePinPart(state, 'c')
    snap = getInteractionSnapshot(state)
    expect(snap.pinnedPart).toBeUndefined()
    expect(snap.hoveredPart).toBe('a')

    state = hoverWire(state, 'w3')
    snap = getInteractionSnapshot(state)
    expect([...snap.activeParts].sort()).toEqual(['c', 'd'])
    expect([...snap.activeWires]).toEqual(['w3'])

    state = clearHover(clearPin(state))
    snap = getInteractionSnapshot(state)
    expect(snap.dimmed).toBe(false)
    expect(snap.inspectedPart).toBeUndefined()
  })

  test('getInspectorInfo resolves part metadata and neighbor labels', () => {
    const info = getInspectorInfo(make_graph_scene(), 'b')
    expect(info).toBeDefined()
    expect(info?.label).toBe('Gateway')
    expect(info?.shape).toBe('box')
    expect(info?.incoming).toEqual([
      { partId: 'a', label: 'Client', wireId: 'w1', wireLabel: 'HTTPS' },
      {
        partId: 'c',
        label: 'Service',
        wireId: 'w-cycle',
        wireLabel: 'retry',
      },
    ])
    expect(info?.outgoing).toEqual([
      { partId: 'c', label: 'Service', wireId: 'w2', wireLabel: 'RPC' },
    ])
    expect(getInspectorInfo(make_graph_scene(), 'nope')).toBeUndefined()
  })

  test('getInspectorInfo surfaces color, badge, state, and parsedFields', () => {
    const base = make_graph_scene()
    const enriched: BlueprintScene = {
      ...base,
      parts: [
        ...base.parts,
        {
          key: 'user',
          scopedId: 'user',
          shape: 'record',
          rect: { x: 20, y: 240, w: 140, h: 72 },
          fill: 'none',
          accent: false,
          color: 'blue',
          badge: 'PK',
          label: 'User',
          parsedFields: [
            { name: 'id', type: 'uuid' },
            { name: 'email', type: 'text' },
          ],
          ports: [],
        },
        {
          key: 'endState',
          scopedId: 'endState',
          shape: 'circle',
          rect: { x: 200, y: 240, w: 24, h: 24 },
          fill: 'none',
          accent: false,
          color: 'green',
          state: 'terminal',
          ports: [],
        },
      ],
    }

    const userInfo = getInspectorInfo(enriched, 'user')
    expect(userInfo).toMatchObject({
      color: 'blue',
      badge: 'PK',
      fields: [
        { name: 'id', type: 'uuid' },
        { name: 'email', type: 'text' },
      ],
    })

    const endInfo = getInspectorInfo(enriched, 'endState')
    expect(endInfo).toMatchObject({ color: 'green', state: 'terminal' })
  })

  test('traces self-loops and multi-message sequence wires without infinite loops', () => {
    const base = make_graph_scene()
    const seqScene: BlueprintScene = {
      ...base,
      wires: [
        {
          id: 'self-call',
          points: [
            [60, 100],
            [90, 100],
            [90, 120],
            [60, 120],
          ],
          d: 'M 60 100 H 90 V 120 H 60',
          style: 'line',
          arrow: 'end',
          ends: ['a', 'a'],
          label: 'validate',
          accent: false,
        },
        {
          id: 'req-1',
          points: [
            [60, 140],
            [200, 140],
          ],
          d: 'M 60 140 L 200 140',
          style: 'line',
          arrow: 'end',
          ends: ['a', 'b'],
          label: 'req',
          accent: false,
        },
        {
          id: 'res-1',
          points: [
            [200, 170],
            [60, 170],
          ],
          d: 'M 200 170 L 60 170',
          style: 'dashed',
          arrow: 'end',
          ends: ['b', 'a'],
          label: 'res',
          accent: false,
        },
      ],
    }

    const graph = buildAdjacencyGraph(seqScene)
    const directA = traceFromPart(graph, 'a', 'direct')
    expect([...directA.parts].sort()).toEqual(['a', 'b'])
    expect([...directA.wires].sort()).toEqual([
      'req-1',
      'res-1',
      'self-call',
    ])

    const downA = traceFromPart(graph, 'a', 'downstream')
    expect([...downA.parts].sort()).toEqual(['a', 'b'])
    expect([...downA.wires].sort()).toEqual(['req-1', 'res-1', 'self-call'])

    const selfWire = traceFromWire(graph, 'self-call')
    expect([...selfWire.parts]).toEqual(['a'])
    expect([...selfWire.wires]).toEqual(['self-call'])
  })
})

describe('walkthrough steps and layers', () => {
  test('navigates and wraps steps while applying focus, wires, and step layers', () => {
    let state = createInteractionState(make_graph_scene())
    expect(state.hiddenLayers.has('obs')).toBe(true)

    state = nextStep(state)
    let snap = getInteractionSnapshot(state)
    expect(snap.activeStepIndex).toBe(0)
    expect(snap.activeStep?.caption).toBe('Requests enter through Gateway')
    expect([...snap.activeParts].sort()).toEqual(['a', 'b'])
    expect([...snap.activeWires]).toEqual(['w1'])
    expect(snap.hiddenLayers.has('edge')).toBe(false)
    expect(snap.hiddenLayers.has('core')).toBe(true)

    state = nextStep(state)
    snap = getInteractionSnapshot(state)
    expect(snap.activeStepIndex).toBe(1)
    expect(snap.hiddenLayers.has('obs')).toBe(false)
    expect(snap.hiddenLayers.has('edge')).toBe(true)

    state = nextStep(state)
    expect(state.activeStepIndex).toBe(0)

    state = prevStep(state)
    expect(state.activeStepIndex).toBe(1)

    state = goToStep(state, 99)
    expect(state.activeStepIndex).toBe(1)

    state = clearStep(state)
    expect(state.activeStepIndex).toBe(-1)
  })

  test('toggles, sets, and resets layers cleanly', () => {
    let state = createInteractionState(make_graph_scene())
    expect(state.hiddenLayers.has('obs')).toBe(true)

    state = toggleLayer(state, 'obs')
    expect(state.hiddenLayers.has('obs')).toBe(false)

    state = setLayerVisible(state, 'core', false)
    expect(state.hiddenLayers.has('core')).toBe(true)

    state = resetLayers(state)
    expect(state.hiddenLayers.has('obs')).toBe(true)
    expect(state.hiddenLayers.has('core')).toBe(false)
  })
})

describe('viewport pan and zoom', () => {
  test('clamps zoom bounds, anchors zoomAt, fits box, and formats transform', () => {
    let vp = createViewport({ minScale: 0.5, maxScale: 2 })
    expect(viewportTransform(vp)).toBe('translate(0 0) scale(1)')

    vp = zoomAt(vp, 2, 100, 50)
    expect(vp.scale).toBe(2)
    expect(vp.tx).toBe(-100)
    expect(vp.ty).toBe(-50)

    vp = zoomIn(vp, 5)
    expect(vp.scale).toBe(2)

    vp = zoomOut(vp, 10)
    expect(vp.scale).toBe(0.5)
    expect(vp.tx).toBe(-25)
    expect(vp.ty).toBe(-12.5)

    vp = panBy(vp, 25, -15)
    expect(vp.tx).toBe(0)
    expect(vp.ty).toBe(-27.5)

    vp = fitToBox(
      vp,
      { width: 600, height: 300 },
      { width: 332, height: 232 },
      16,
    )
    expect(vp.scale).toBe(0.5)
    expect(vp.tx).toBe(16)
    expect(vp.ty).toBe(41)

    vp = resetViewport(vp)
    expect(vp.scale).toBe(1)
    expect(vp.tx).toBe(0)
    expect(vp.ty).toBe(0)
  })
})
