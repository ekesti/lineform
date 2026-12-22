import { describe, expect, test } from 'bun:test'

import type {
  AnalyzedLineform,
  LineformAnalysis,
  ResolvedContainerNode,
  ResolvedNode,
  ResolvedShapeNode,
  ResolvedWire,
} from '#src/ir'
import { layoutLineform } from '#src/layout'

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
  routingComplexity: 'moderate',
}

function shape(id: string): ResolvedShapeNode {
  return {
    nodeType: 'shape',
    shape: 'box',
    scopedId: id,
    shortId: id,
    label: id.toUpperCase(),
    fill: 'none',
    accent: false,
    ports: [],
    children: [],
  }
}

function wire(id: string, from: string, to: string): ResolvedWire {
  return {
    id,
    from: { raw: from, nodeId: from },
    to: { raw: to, nodeId: to },
    style: 'line',
    arrow: 'end',
    accent: false,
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

function build_analyzed(
  nodes: readonly ResolvedNode[],
  wires: readonly ResolvedWire[],
): AnalyzedLineform {
  const nodeIndex = new Map<string, ResolvedNode>()
  index_tree(nodes, nodeIndex)
  return {
    spec: { nodes: [] },
    variant: 'draft',
    projection: 'plan',
    seed: 7,
    nodes,
    nodeIndex,
    shortIdIndex: new Map(),
    wires,
    dims: [],
    notes: [],
    marks: [],
    steps: [],
    layers: [],
    analysis: {
      ...BASE_ANALYSIS,
      nodeCount: nodeIndex.size,
      wireCount: wires.length,
    },
    diagnostics: [],
  }
}

function make_chain_graph(count: number): AnalyzedLineform {
  const nodes = Array.from({ length: count }, (_, i) => shape(`n${i}`))
  const wires: ResolvedWire[] = []
  for (let i = 0; i < count - 1; i += 1) {
    wires.push(wire(`w${i}`, `n${i}`, `n${i + 1}`))
    if (i + 2 < count) wires.push(wire(`s${i}`, `n${i}`, `n${i + 2}`))
  }
  const root: ResolvedContainerNode = {
    nodeType: 'container',
    layout: 'auto',
    scopedId: 'dag',
    dir: 'lr',
    gap: 2,
    children: nodes,
    fill: 'none',
    accent: false,
    ports: [],
  }
  return build_analyzed([root], wires)
}

function make_nested_30(): AnalyzedLineform {
  const groups: ResolvedContainerNode[] = []
  const wires: ResolvedWire[] = []
  for (let g = 0; g < 5; g += 1) {
    const inner = Array.from({ length: 6 }, (_, i) => shape(`g${g}.n${i}`))
    for (let i = 0; i < 5; i += 1) {
      wires.push(wire(`wg${g}-${i}`, `g${g}.n${i}`, `g${g}.n${i + 1}`))
    }
    const dag: ResolvedContainerNode = {
      nodeType: 'container',
      layout: 'auto',
      scopedId: `g${g}.auto`,
      dir: 'tb',
      gap: 1.5,
      children: inner,
      fill: 'none',
      accent: false,
      ports: [],
    }
    groups.push({
      nodeType: 'container',
      layout: 'group',
      scopedId: `g${g}`,
      label: `Stage ${g + 1}`,
      children: [dag],
      fill: 'none',
      accent: false,
      ports: [],
    })
    if (g > 0) {
      wires.push(wire(`cross-${g}`, `g${g - 1}.n2`, `g${g}.n2`))
      wires.push(wire(`cross2-${g}`, `g${g - 1}.n5`, `g${g}.n0`))
    }
  }
  const root: ResolvedContainerNode = {
    nodeType: 'container',
    layout: 'row',
    scopedId: 'root',
    gap: 3,
    children: groups,
    fill: 'none',
    accent: false,
    ports: [],
  }
  return build_analyzed([root], wires)
}

function add_grid_neighbors(i: number, wires: ResolvedWire[]): void {
  if (i + 1 < 80 && i % 10 !== 9) {
    wires.push(wire(`h${i}`, `d${i}`, `d${i + 1}`))
  }
  if (i + 10 < 80) {
    wires.push(wire(`v${i}`, `d${i}`, `d${i + 10}`))
  }
}

function add_dense_wires(i: number, wires: ResolvedWire[]): void {
  add_grid_neighbors(i, wires)
  if (i + 12 < 80 && i % 5 === 0) {
    wires.push(wire(`x${i}`, `d${i}`, `d${i + 12}`))
  }
}

function make_dense_80(): AnalyzedLineform {
  const nodes = Array.from({ length: 80 }, (_, i) => shape(`d${i}`))
  const wires: ResolvedWire[] = []
  for (let i = 0; i < 80; i += 1) {
    add_dense_wires(i, wires)
  }
  const root: ResolvedContainerNode = {
    nodeType: 'container',
    layout: 'grid',
    scopedId: 'dense',
    cols: 10,
    gap: 2,
    children: nodes,
    fill: 'none',
    accent: false,
    ports: [],
  }
  return build_analyzed([root], wires)
}

const CI_SCALE = process.env.CI ? 5 : 1

describe('layout + routing performance benchmarks', () => {
  test('10-node auto layout + routing executes well under 100ms', () => {
    const analyzed = make_chain_graph(10)
    const start = performance.now()
    const scene = layoutLineform(analyzed)
    const elapsed = performance.now() - start

    expect(scene.parts).toHaveLength(10)
    expect(scene.wires.length).toBeGreaterThan(0)
    expect(elapsed).toBeLessThan(100 * CI_SCALE)
  })

  test('30-node nested grouped layout + cross-group routing executes well under 100ms', () => {
    const analyzed = make_nested_30()
    const start = performance.now()
    const scene = layoutLineform(analyzed)
    const elapsed = performance.now() - start

    expect(scene.parts).toHaveLength(30)
    expect(scene.groups).toHaveLength(5)
    expect(scene.wires.length).toBe(33)
    expect(elapsed).toBeLessThan(100 * CI_SCALE)
  })

  test('80-node dense layout + obstacle routing executes well under 100ms', () => {
    const analyzed = make_dense_80()
    const start = performance.now()
    const scene = layoutLineform(analyzed)
    const elapsed = performance.now() - start

    expect(scene.parts).toHaveLength(80)
    expect(scene.wires.length).toBeGreaterThan(140)
    expect(elapsed).toBeLessThan(100 * CI_SCALE)
  })

  test('sequence + multi-side routing + smooth curves executes in under 15ms', () => {
    const seq: ResolvedContainerNode = {
      nodeType: 'container',
      layout: 'sequence',
      scopedId: 'seq',
      children: [
        shape('p1'),
        shape('p2'),
        shape('p3'),
        shape('p4'),
        shape('p5'),
      ],
      frames: [
        {
          id: 'f1',
          kind: 'alt',
          label: 'hit',
          wireIds: ['m3', 'm4', 'm5'],
          frames: [],
          branches: [
            { label: 'hit', wireIds: ['m3', 'm4'], frames: [] },
            { label: 'miss', wireIds: ['m5'], frames: [] },
          ],
        },
      ],
      fill: 'none',
      accent: false,
      ports: [],
    }
    const analyzed = build_analyzed(
      [seq],
      [
        wire('m1', 'p1', 'p2'),
        wire('m2', 'p2', 'p2'),
        wire('m3', 'p2', 'p4'),
        wire('m4', 'p4', 'p1'),
        wire('m5', 'p2', 'p5'),
      ],
    )
    const start = performance.now()
    const scene = layoutLineform(analyzed)
    const elapsed = performance.now() - start

    expect(scene.lifelines).toHaveLength(5)
    expect(scene.frames).toHaveLength(1)
    expect(scene.wires).toHaveLength(5)
    expect(elapsed).toBeLessThan(15 * CI_SCALE)
  })
})
