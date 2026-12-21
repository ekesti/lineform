import { describe, expect, test } from 'bun:test'

import {
  createInteractionState,
  getInteractionSnapshot,
  pinPart,
  setLayerVisible,
  setViewport,
  zoomAt,
} from '#src/interact/index.ts'
import type {
  BlueprintAnalysis,
  BlueprintScene,
  PlannedPart,
  PlannedWire,
} from '#src/ir/index.ts'
import {
  BLUEPRINT_CSS,
  STYLE_VARIANTS,
  createVariant,
  escapeXml,
  hashSeed,
  mulberry32,
  renderSvg,
  sanitizeHref,
  sketchCircle,
  sketchHatch,
  sketchLine,
  sketchPolyline,
  sketchRect,
} from '#src/svg/index.ts'

function makeAnalysis(
  overrides?: Partial<BlueprintAnalysis>,
): BlueprintAnalysis {
  return {
    staticOnly: false,
    hasAnimations: true,
    hasSignals: true,
    hasIso: false,
    hasSteps: false,
    hasLayers: true,
    hasLinks: true,
    hasDetails: true,
    usedPatterns: ['hatch', 'dots'],
    usedMarkers: ['arrow', 'arrow-accent'],
    usedShapes: ['box', 'store', 'bus', 'chip', 'circle', 'bar', 'label'],
    usedTones: [],
    hasSequence: false,
    hasSmoothCurves: false,
    nodeCount: 7,
    wireCount: 2,
    groupCount: 1,
    routingComplexity: 'trivial',
    ...overrides,
  }
}

function makeRichScene(
  overrides?: Partial<BlueprintScene>,
): BlueprintScene {
  const parts: PlannedPart[] = [
    {
      key: 'api',
      scopedId: 'api',
      shape: 'box',
      rect: { x: 40, y: 40, w: 120, h: 56 },
      fill: 'none',
      accent: true,
      label: 'API Gateway',
      note: 'HTTP/3',
      href: 'https://ekesti.dev/docs',
      layer: 'edge',
      ports: [
        { id: 'in', side: 'w', at: [40, 68], along: 0.5, label: 'in' },
        { id: 'out', side: 'e', at: [160, 68], along: 0.5, label: 'out' },
      ],
    },
    {
      key: 'queue',
      scopedId: 'queue',
      shape: 'bus',
      rect: { x: 200, y: 44, w: 110, h: 48 },
      fill: 'dots',
      accent: false,
      label: 'Event Bus',
      ports: [],
    },
    {
      key: 'cpu',
      scopedId: 'cpu',
      shape: 'chip',
      rect: { x: 340, y: 40, w: 100, h: 56 },
      fill: 'hatch',
      accent: false,
      label: 'Worker IC',
      ports: [],
    },
    {
      key: 'db',
      scopedId: 'db',
      shape: 'store',
      rect: { x: 470, y: 36, w: 96, h: 64 },
      fill: 'solid',
      accent: false,
      label: 'Postgres',
      note: 'Primary',
      ports: [],
    },
    {
      key: 'hub',
      scopedId: 'hub',
      shape: 'circle',
      rect: { x: 40, y: 140, w: 60, h: 60 },
      fill: 'none',
      accent: false,
      label: 'Hub',
      ports: [],
    },
    {
      key: 'span1',
      scopedId: 'span1',
      shape: 'bar',
      rect: { x: 140, y: 158, w: 160, h: 24 },
      fill: 'none',
      accent: false,
      label: 'Compile 12ms',
      ports: [],
    },
    {
      key: 'lane',
      scopedId: 'lane',
      shape: 'label',
      rect: { x: 40, y: 220, w: 100, h: 20 },
      fill: 'none',
      accent: false,
      label: 'Pipeline',
      ports: [],
    },
  ]

  const groups: PlannedPart[] = [
    {
      key: 'cluster',
      scopedId: 'cluster',
      shape: 'box',
      rect: { x: 24, y: 20, w: 560, h: 100 },
      fill: 'hatch',
      accent: false,
      label: 'Core Cluster',
      badge: 'v2',
      border: 'dashed',
      isGroup: true,
      layer: 'infra',
      ports: [],
    },
  ]

  const wires: PlannedWire[] = [
    {
      id: 'w1',
      points: [
        [160, 68],
        [200, 68],
      ],
      d: 'M 160 68 L 200 68',
      style: 'signal',
      arrow: 'end',
      ends: ['api', 'queue'],
      label: 'gRPC',
      labelAt: [180, 68],
      accent: true,
      layer: 'edge',
    },
    {
      id: 'w2',
      points: [
        [310, 68],
        [340, 68],
      ],
      d: 'M 310 68 L 340 68',
      style: 'dashed',
      arrow: 'both',
      ends: ['queue', 'cpu'],
      accent: false,
    },
  ]

  return {
    width: 640,
    height: 300,
    field: { x: 20, y: 20, w: 600, h: 260 },
    variant: 'draft',
    iso: false,
    seed: 1337,
    title: 'System Overview',
    parts,
    groups,
    wires,
    dims: [
      {
        key: 'd1',
        line: [
          [40, 260],
          [566, 260],
        ],
        extensions: [
          [
            [40, 240],
            [40, 264],
          ],
          [
            [566, 240],
            [566, 264],
          ],
        ],
        label: '526px',
        labelAt: [303, 260],
        vertical: false,
        accent: true,
      },
    ],
    notes: [
      {
        key: 'n1',
        target: [100, 40],
        anchor: [120, 14],
        text: 'TLS termination',
        n: '1',
        part: 'api',
        flip: false,
      },
    ],
    marks: [
      {
        key: 'm1',
        kind: 'orbit',
        at: [70, 170],
        r: 42,
        ticks: [],
        accent: false,
      },
      {
        key: 'm2',
        kind: 'target',
        at: [350, 170],
        r: 12,
        ticks: [],
        accent: true,
      },
      {
        key: 'm3',
        kind: 'cross',
        at: [400, 170],
        r: 5,
        ticks: [],
        accent: false,
      },
      {
        key: 'm4',
        kind: 'axis',
        at: [140, 200],
        r: 0,
        to: [300, 200],
        ticks: [
          { at: [140, 200], label: '0ms' },
          { at: [300, 200], label: '20ms' },
        ],
        accent: false,
      },
    ],
    steps: [],
    layers: [
      { id: 'edge', label: 'Edge', visible: true },
      { id: 'infra', label: 'Infra', visible: true },
    ],
    analysis: makeAnalysis(),
    diagnostics: [],
    ...overrides,
  }
}

describe('sketch deterministic engine', () => {
  test('mulberry32 and hashSeed are deterministic across calls', () => {
    const a = mulberry32(42)
    const b = mulberry32(42)
    const seqA = [a(), a(), a(), a()]
    const seqB = [b(), b(), b(), b()]
    expect(seqA).toEqual(seqB)
    expect(hashSeed(42, 'box-1')).toBe(hashSeed(42, 'box-1'))
    expect(hashSeed(42, 'box-1')).not.toBe(hashSeed(42, 'box-2'))
  })

  test('generates valid SVG path geometry for all sketch primitives', () => {
    const rand = mulberry32(99)
    expect(sketchLine(0, 0, 100, 0, rand)).toContain('Q ')
    expect(sketchRect(10, 10, 80, 40, rand)).toContain('M ')
    expect(sketchCircle(50, 50, 25, rand)).toContain('Z')
    expect(
      sketchPolyline(
        [
          [0, 0],
          [40, 0],
          [40, 40],
        ],
        rand,
      ),
    ).toContain('Q ')
    expect(sketchHatch(0, 0, 60, 30, rand)).toContain('M ')
  })
})

describe('style variants', () => {
  test('renders draft, sketch, technical, and minimal with distinct visuals', () => {
    const scene = makeRichScene()

    const draft = renderSvg(scene, { variant: 'draft' })
    expect(draft).toContain('bp-variant-draft')
    expect(draft).toContain('class="bp-paper"')
    expect(draft).not.toContain('bp-margin-ticks')

    const sketchA = renderSvg(scene, { variant: 'sketch' })
    const sketchB = renderSvg(scene, { variant: 'sketch' })
    const sketchOtherSeed = renderSvg(makeRichScene({ seed: 9999 }), {
      variant: 'sketch',
    })
    expect(sketchA).toBe(sketchB)
    expect(sketchA).not.toBe(sketchOtherSeed)
    expect(sketchA).toContain('bp-variant-sketch')

    const technical = renderSvg(scene, { variant: 'technical' })
    expect(technical).toContain('bp-variant-technical')
    expect(technical).toContain('bp-margin-ticks')
    expect(technical).toContain('bp-ruler-label')
    expect(technical).toContain('rx="0"')

    const minimal = renderSvg(scene, { variant: 'minimal' })
    expect(minimal).toContain('bp-variant-minimal')
    expect(minimal).not.toContain('class="bp-paper"')
    expect(minimal).not.toContain('bp-minor')
    expect(minimal).toContain('rx="8"')

    const custom = createVariant('minimal', { cornerRadius: 12 })
    expect(custom.showGridPaper).toBe(false)
    expect(custom.cornerRadius).toBe(12)
    expect(Object.keys(STYLE_VARIANTS)).toEqual([
      'draft',
      'sketch',
      'technical',
      'minimal',
    ])
  })
})

describe('IR-driven defs pruning and prefix isolation', () => {
  test('emits only patterns and markers declared in scene.analysis', () => {
    const scene = makeRichScene({
      analysis: makeAnalysis({
        usedPatterns: ['dots'],
        usedMarkers: ['arrow'],
      }),
    })

    const svg = renderSvg(scene, { idPrefix: 'diag-1' })
    expect(svg).toContain('id="diag-1-dots"')
    expect(svg).toContain('id="diag-1-arrow"')
    expect(svg).not.toContain('id="diag-1-hatch"')
    expect(svg).not.toContain('id="diag-1-grid"')
    expect(svg).not.toContain('id="diag-1-accent"')
    expect(svg).not.toContain('id="diag-1-arrow-accent"')
    expect(svg).not.toContain('id="diag-1-dot"')
  })

  test('omits <defs> completely when minimal variant uses no patterns or markers', () => {
    const scene = makeRichScene({
      variant: 'minimal',
      analysis: makeAnalysis({ usedPatterns: [], usedMarkers: [] }),
    })

    const svg = renderSvg(scene)
    expect(svg).not.toContain('<defs>')
  })
})

describe('shapes, iso Z-order, annotations, and standalone styles', () => {
  test('renders all 8 shapes, ports, href cue, marks, dims, notes, and groups', () => {
    const svg = renderSvg(makeRichScene(), {
      inlineStyles: true,
      live: true,
    })

    expect(svg).toContain('<title>System Overview</title>')
    expect(svg).toContain(
      '<desc>Blueprint diagram with 7 parts, 2 connections, 1 group.</desc>',
    )
    expect(svg).toContain('<style>')
    expect(svg).toContain('--bp-ink')
    expect(svg).toContain('prefers-reduced-motion: reduce')
    expect(BLUEPRINT_CSS).toContain('@keyframes bp-run')

    expect(svg).toContain('is-box')
    expect(svg).toContain('is-bus')
    expect(svg).toContain('bp-bus-stripe')
    expect(svg).toContain('is-chip')
    expect(svg).toContain('bp-chip-pin')
    expect(svg).toContain('is-store')
    expect(svg).toContain('bp-store-cap')
    expect(svg).toContain('is-circle')
    expect(svg).toContain('is-bar')
    expect(svg).toContain('is-label')
    expect(svg).toContain('data-bp-port="in"')
    expect(svg).toContain('bp-port-label')
    expect(svg).toContain('href="https://ekesti.dev/docs"')
    expect(svg).toContain('bp-link-cue')
    expect(svg).toContain('data-bp-group="cluster"')
    expect(svg).toContain('bp-group-badge')
    expect(svg).toContain('bp-wire-pill')
    expect(svg).toContain('bp-pulse')
    expect(svg).toContain('bp-satellite')
    expect(svg).toContain('bp-tick')
    expect(svg).toContain('bp-dim-label')
    expect(svg).toContain('bp-badge-n')
  })

  test('interleaves isometric under-wires strictly before their target plate', () => {
    const isoScene = makeRichScene({
      iso: true,
      parts: [
        {
          key: 'bottom',
          scopedId: 'bottom',
          shape: 'plate',
          rect: { x: 40, y: 120, w: 200, h: 100 },
          fill: 'none',
          accent: false,
          label: 'Storage Plane',
          plane: 'translate(200 180) scale(1 0.55) rotate(-45)',
          drop: 14,
          z: 0,
          ports: [],
        },
        {
          key: 'top',
          scopedId: 'top',
          shape: 'plate',
          rect: { x: 40, y: 40, w: 200, h: 100 },
          fill: 'hatch',
          accent: true,
          label: 'Compute Plane',
          plane: 'translate(200 100) scale(1 0.55) rotate(-45)',
          drop: 14,
          z: 2,
          ports: [],
        },
      ],
      groups: [],
      wires: [
        {
          id: 'riser',
          points: [
            [200, 180],
            [200, 100],
          ],
          d: 'M 200 180 L 200 100',
          style: 'signal',
          arrow: 'end',
          ends: ['bottom', 'top'],
          under: 'top',
          accent: true,
        },
      ],
    })

    const svg = renderSvg(isoScene)
    const botIdx = svg.indexOf('data-bp-id="bottom"')
    const wireIdx = svg.indexOf('data-bp-wire="riser"')
    const topIdx = svg.indexOf('data-bp-id="top"')

    expect(svg).toContain('class="bp-slab"')
    expect(botIdx).toBeGreaterThan(-1)
    expect(wireIdx).toBeGreaterThan(botIdx)
    expect(topIdx).toBeGreaterThan(wireIdx)
  })

  test('reflects activeState highlights, dimming, hidden layers, and viewport transform', () => {
    const scene = makeRichScene()
    let state = createInteractionState(scene)
    state = pinPart(state, 'api')
    state = setLayerVisible(state, 'infra', false)
    state = setViewport(state, zoomAt(state.viewport, 1.5, 100, 50))
    const snap = getInteractionSnapshot(state)

    const svg = renderSvg(scene, { activeState: snap })
    expect(svg).toContain('has-focus')
    expect(svg).toContain('is-pinned')
    expect(svg).toContain('is-dim')
    expect(svg).toContain('is-hidden-layer')
    expect(svg).toContain('class="bp-stage" transform="translate(')
  })
})

describe('XSS safety and XML escaping', () => {
  test('escapes XML special characters and rejects unsafe href protocols', () => {
    expect(escapeXml('<script>"a" & \'b\'</script>')).toBe(
      '&lt;script&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/script&gt;',
    )
    expect(sanitizeHref('javascript:alert(1)')).toBeUndefined()
    expect(sanitizeHref('data:text/html,<svg/>')).toBeUndefined()
    expect(sanitizeHref('https://example.com/a?x=1&y=2')).toBe(
      'https://example.com/a?x=1&y=2',
    )
    expect(sanitizeHref('#section-1')).toBe('#section-1')

    const xssScene = makeRichScene({
      title: 'A <B> & "C"',
      parts: [
        {
          key: 'xss',
          scopedId: 'xss',
          shape: 'box',
          rect: { x: 10, y: 10, w: 120, h: 48 },
          fill: 'none',
          accent: false,
          label: '<img onerror=alert(1)>',
          href: 'javascript:alert(1)',
          ports: [],
        },
      ],
      groups: [],
      wires: [],
      dims: [],
      notes: [],
      marks: [],
    })

    const svg = renderSvg(xssScene)
    expect(svg).not.toContain('<img onerror')
    expect(svg).not.toContain('javascript:')
    expect(svg).toContain('&lt;img onerror=alert(1)&gt;')
    expect(svg).toContain('<title>A &lt;B&gt; &amp; &quot;C&quot;</title>')
  })
})

describe('visual quality regressions — wire pill overlay, sketch clipPath, contrast, and hidden-layer CSS', () => {
  test('renders wire label pills in top overlay layer after parts and before dims/notes', () => {
    const svg = renderSvg(makeRichScene(), { idPrefix: 'ov' })
    const lastPartIdx = svg.lastIndexOf('data-bp-id=')
    const labelsLayerIdx = svg.indexOf('class="bp-wire-labels"')
    const dimIdx = svg.indexOf('class="bp-dim')
    expect(lastPartIdx).toBeGreaterThan(-1)
    expect(labelsLayerIdx).toBeGreaterThan(lastPartIdx)
    expect(dimIdx).toBeGreaterThan(labelsLayerIdx)
    expect(svg).toContain(
      'class="bp-wire-label-group is-accent" data-bp-wire="w1" data-bp-layer="edge"',
    )
  })

  test('clips sketch hatch fills on store cylinders and circles with unique clipPath IDs', () => {
    const scene = makeRichScene({
      parts: [
        {
          key: 'disk',
          scopedId: 'disk',
          shape: 'store',
          rect: { x: 40, y: 40, w: 100, h: 50 },
          fill: 'hatch',
          accent: false,
          label: 'Local DB',
          ports: [],
        },
        {
          key: 'node.hub',
          scopedId: 'node.hub',
          shape: 'circle',
          rect: { x: 180, y: 40, w: 60, h: 60 },
          fill: 'hatch',
          accent: false,
          label: 'Hub',
          ports: [],
        },
      ],
      groups: [],
      wires: [],
      dims: [],
      notes: [],
      marks: [],
    })
    const svg = renderSvg(scene, { variant: 'sketch', idPrefix: 'sk' })
    expect(svg).toContain('<clipPath id="sk-clip-disk">')
    expect(svg).toContain('clip-path="url(#sk-clip-disk)"')
    expect(svg).toContain('<clipPath id="sk-clip-node-hub">')
    expect(svg).toContain('clip-path="url(#sk-clip-node-hub)"')
  })

  test('renders riser pin collars on isometric under-wires', () => {
    const isoScene = makeRichScene({
      iso: true,
      parts: [
        {
          key: 'bottom',
          scopedId: 'bottom',
          shape: 'plate',
          rect: { x: 40, y: 120, w: 200, h: 100 },
          fill: 'none',
          accent: false,
          plane: 'translate(200 180) matrix(0.866 0.5 -0.866 0.5 0 0)',
          drop: 9,
          z: 0,
          ports: [],
        },
        {
          key: 'top',
          scopedId: 'top',
          shape: 'plate',
          rect: { x: 40, y: 40, w: 200, h: 100 },
          fill: 'none',
          accent: false,
          plane: 'translate(200 60) matrix(0.866 0.5 -0.866 0.5 0 0)',
          drop: 9,
          z: 6,
          ports: [],
        },
      ],
      groups: [],
      wires: [
        {
          id: 'riser',
          points: [
            [200, 100],
            [200, 220],
          ],
          d: 'M 200 100 L 200 220',
          style: 'line',
          arrow: 'end',
          ends: ['top', 'bottom'],
          under: 'top',
          accent: false,
        },
      ],
    })
    const svg = renderSvg(isoScene)
    expect(svg).toContain('class="bp-riser-pin"')
  })

  test('CSS guarantees hidden-layer specificity beats is-armed.is-live and uses WCAG AA --_muted text fills', () => {
    const liveIdx = BLUEPRINT_CSS.indexOf('.is-armed.is-live .bp-part')
    const hiddenIdx = BLUEPRINT_CSS.indexOf(
      '.bp-svg.is-armed.is-live .bp-part.is-hidden-layer',
    )
    expect(liveIdx).toBeGreaterThan(-1)
    expect(hiddenIdx).toBeGreaterThan(liveIdx)
    expect(BLUEPRINT_CSS).toContain(
      '.bp-svg.is-armed.is-live .bp-wire-label-group.is-hidden-layer',
    )
    expect(BLUEPRINT_CSS).toContain(
      '.bp-svg.is-armed.is-live.is-iso .bp-part.is-hidden-layer',
    )
    expect(BLUEPRINT_CSS).toContain(
      '.fill-solid :is(.bp-label, .bp-note) {\n  fill: var(--_paper);\n}',
    )
    expect(BLUEPRINT_CSS).not.toContain(
      '.fill-solid :is(.bp-label, .bp-note, .bp-port-label)',
    )
    expect(BLUEPRINT_CSS).toMatch(
      /\.bp-wire-label,\s*\.bp-link-label\s*\{[^}]*fill:\s*var\(--_muted\)/,
    )
    expect(BLUEPRINT_CSS).toMatch(
      /\.bp-group-label\s*\{[^}]*fill:\s*var\(--_muted\)/,
    )
    expect(BLUEPRINT_CSS).toMatch(
      /\.bp-port-label\s*\{[^}]*fill:\s*var\(--_muted\)/,
    )
  })
})
