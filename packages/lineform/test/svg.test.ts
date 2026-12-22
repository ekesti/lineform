import { describe, expect, test } from 'bun:test'

import { compileLineform } from '#src/compile'
import {
  createInteractionState,
  getInteractionSnapshot,
  pinPart,
  setLayerVisible,
  setViewport,
  zoomAt,
} from '#src/interact'
import type {
  LineformAnalysis,
  LineformScene,
  PlannedPart,
  PlannedWire,
} from '#src/ir'
import {
  LINEFORM_CSS,
  LINEFORM_THEMES,
  ISO_STORE_LIFT_PX,
  STYLE_VARIANTS,
  createTheme,
  createVariant,
  escapeXml,
  hashSeed,
  mulberry32,
  parsePlaneTransform,
  renderSvg,
  resolveTheme,
  sanitizeHref,
  sketchCircle,
  sketchHatch,
  sketchLine,
  sketchPolyline,
  sketchRect,
} from '#src/svg'

function make_analysis(
  overrides?: Partial<LineformAnalysis>,
): LineformAnalysis {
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
    usedColors: [],
    hasSequence: false,
    hasSmoothCurves: false,
    nodeCount: 7,
    wireCount: 2,
    groupCount: 1,
    routingComplexity: 'trivial',
    ...overrides,
  }
}

function make_rich_scene(
  overrides?: Partial<LineformScene>,
): LineformScene {
  const parts: PlannedPart[] = [
    {
      key: 'api',
      scopedId: 'api',
      shape: 'box',
      rect: { x: 40, y: 40, w: 120, h: 56 },
      fill: 'none',
      accent: true,
      label: 'API Gateway',
      sub: 'HTTP/3',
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
      sub: 'Primary',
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
    analysis: make_analysis(),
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
    const scene = make_rich_scene()

    const draft = renderSvg(scene, { variant: 'draft' })
    expect(draft).toContain('lf-variant-draft')
    expect(draft).toContain('class="lf-paper"')
    expect(draft).not.toContain('lf-margin-ticks')

    const sketchA = renderSvg(scene, { variant: 'sketch' })
    const sketchB = renderSvg(scene, { variant: 'sketch' })
    const sketchOtherSeed = renderSvg(make_rich_scene({ seed: 9999 }), {
      variant: 'sketch',
    })
    expect(sketchA).toBe(sketchB)
    expect(sketchA).not.toBe(sketchOtherSeed)
    expect(sketchA).toContain('lf-variant-sketch')

    const technical = renderSvg(scene, { variant: 'technical' })
    expect(technical).toContain('lf-variant-technical')
    expect(technical).toContain('lf-margin-ticks')
    expect(technical).toContain('lf-ruler-label')
    expect(technical).toContain('rx="0"')

    const minimal = renderSvg(scene, { variant: 'minimal' })
    expect(minimal).toContain('lf-variant-minimal')
    expect(minimal).not.toContain('class="lf-paper"')
    expect(minimal).not.toContain('lf-minor')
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
    const scene = make_rich_scene({
      analysis: make_analysis({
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
    const scene = make_rich_scene({
      variant: 'minimal',
      analysis: make_analysis({ usedPatterns: [], usedMarkers: [] }),
    })

    const svg = renderSvg(scene)
    expect(svg).not.toContain('<defs>')
  })
})

describe('shapes, iso Z-order, annotations, and standalone styles', () => {
  test('renders all 8 shapes, ports, href cue, marks, dims, notes, and groups', () => {
    const svg = renderSvg(make_rich_scene(), {
      inlineStyles: true,
      live: true,
    })

    expect(svg).toContain('<title>System Overview</title>')
    expect(svg).toContain(
      '<desc>Lineform diagram with 7 parts, 2 connections, 1 group.</desc>',
    )
    expect(svg).toContain('<style>')
    expect(svg).toContain('--lf-ink')
    expect(svg).toContain('prefers-reduced-motion: reduce')
    expect(LINEFORM_CSS).toContain('@keyframes lf-run')

    expect(svg).toContain('is-box')
    expect(svg).toContain('is-bus')
    expect(svg).toContain('lf-bus-stripe')
    expect(svg).toContain('is-chip')
    expect(svg).toContain('lf-chip-pin')
    expect(svg).toContain('is-store')
    expect(svg).toContain('lf-store-cap')
    expect(svg).toContain('is-circle')
    expect(svg).toContain('is-bar')
    expect(svg).toContain('is-label')
    expect(svg).toContain('data-lf-port="in"')
    expect(svg).toContain('lf-port-label')
    expect(svg).toContain('href="https://ekesti.dev/docs"')
    expect(svg).toContain('lf-link-cue')
    expect(svg).toContain('data-lf-group="cluster"')
    expect(svg).toContain('lf-group-badge')
    expect(svg).toContain('lf-wire-pill')
    expect(svg).toContain('lf-pulse')
    expect(svg).toContain('lf-satellite')
    expect(svg).toContain('lf-tick')
    expect(svg).toContain('lf-dim-label')
    expect(svg).toContain('lf-badge-n')
  })

  test('interleaves isometric under-wires strictly before their target plate', () => {
    const isoScene = make_rich_scene({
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
    const botIdx = svg.indexOf('data-lf-id="bottom"')
    const wireIdx = svg.indexOf('data-lf-wire="riser"')
    const topIdx = svg.indexOf('data-lf-id="top"')

    expect(svg).toContain('class="lf-slab"')
    expect(botIdx).toBeGreaterThan(-1)
    expect(wireIdx).toBeGreaterThan(botIdx)
    expect(topIdx).toBeGreaterThan(wireIdx)
  })

  test('reflects activeState highlights, dimming, hidden layers, and viewport transform', () => {
    const scene = make_rich_scene()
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
    expect(svg).toContain('class="lf-stage" transform="translate(')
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

    const xssScene = make_rich_scene({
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
    const svg = renderSvg(make_rich_scene(), { idPrefix: 'ov' })
    const lastPartIdx = svg.lastIndexOf('data-lf-id=')
    const extIdx = svg.indexOf('class="lf-dim-extensions"')
    const firstPartIdx = svg.indexOf('data-lf-id=')
    const labelsLayerIdx = svg.indexOf('class="lf-wire-labels"')
    const dimIdx = svg.indexOf('class="lf-dims"')
    expect(extIdx).toBeGreaterThan(-1)
    expect(firstPartIdx).toBeGreaterThan(extIdx)
    expect(lastPartIdx).toBeGreaterThan(-1)
    expect(labelsLayerIdx).toBeGreaterThan(lastPartIdx)
    expect(dimIdx).toBeGreaterThan(labelsLayerIdx)
    expect(svg).toContain(
      'class="lf-wire-label-group is-accent has-color color-accent" data-lf-wire="w1" data-lf-layer="edge"',
    )
  })

  test('clips sketch hatch fills on store cylinders and circles with unique clipPath IDs', () => {
    const scene = make_rich_scene({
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
    const isoScene = make_rich_scene({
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
    expect(svg).toContain('class="lf-riser-pin"')
  })

  test('CSS guarantees hidden-layer specificity beats is-armed.is-live and uses WCAG AA --_muted text fills', () => {
    const liveIdx = LINEFORM_CSS.indexOf('.is-armed.is-live .lf-part')
    const hiddenIdx = LINEFORM_CSS.indexOf(
      '.lf-svg.is-armed.is-live .lf-part.is-hidden-layer',
    )
    expect(liveIdx).toBeGreaterThan(-1)
    expect(hiddenIdx).toBeGreaterThan(liveIdx)
    expect(LINEFORM_CSS).toContain(
      '.lf-svg.is-armed.is-live .lf-wire-label-group.is-hidden-layer',
    )
    expect(LINEFORM_CSS).toContain(
      '.lf-svg.is-armed.is-live.is-iso .lf-part.is-hidden-layer',
    )
    expect(LINEFORM_CSS).toContain(
      '.lf-part.fill-solid {\n  --_surface: var(--_ink);\n}',
    )
    expect(LINEFORM_CSS).toContain(
      '.fill-solid :is(.lf-label, .lf-note, .lf-record-name, .lf-packet-name) {\n  fill: var(--_paper);\n}',
    )
    expect(LINEFORM_CSS).toContain(
      '.lf-part :is(.lf-label, .lf-note) {\n  --_halo: var(--_surface, var(--_paper));\n}',
    )
    expect(LINEFORM_CSS).not.toContain(
      '.fill-solid :is(.lf-label, .lf-note, .lf-port-label)',
    )
    expect(LINEFORM_CSS).toMatch(
      /\.lf-wire-label,\s*\.lf-link-label\s*\{[^}]*fill:\s*var\(--_muted\)/,
    )
    expect(LINEFORM_CSS).toMatch(
      /\.lf-group-label\s*\{[^}]*fill:\s*var\(--_muted\)/,
    )
    expect(LINEFORM_CSS).toMatch(
      /\.lf-port-label\s*\{[^}]*fill:\s*var\(--_muted\)/,
    )
  })
})

describe('Wave B: typography, knockout plates, ports, bars, axes & CAD ruler', () => {
  test('renders centered multi-line <tspan>, explicit align, and optical offsets', () => {
    const scene = make_rich_scene({
      parts: [
        {
          key: 'multi',
          scopedId: 'multi',
          shape: 'box',
          rect: { x: 20, y: 20, w: 120, h: 64 },
          fill: 'none',
          accent: false,
          label: 'Line One\nLine Two',
          sub: 'Sub',
          ports: [],
        },
        {
          key: 'leftAligned',
          scopedId: 'leftAligned',
          shape: 'box',
          rect: { x: 160, y: 20, w: 120, h: 48 },
          fill: 'none',
          accent: false,
          align: 'start',
          label: 'Left Title',
          ports: [],
        },
        {
          key: 'cyl',
          scopedId: 'cyl',
          shape: 'store',
          rect: { x: 300, y: 20, w: 100, h: 60 },
          fill: 'none',
          accent: false,
          label: 'DB',
          ports: [],
        },
        {
          key: 'bus1',
          scopedId: 'bus1',
          shape: 'bus',
          rect: { x: 420, y: 20, w: 124, h: 40 },
          fill: 'none',
          accent: false,
          label: 'Kafka',
          ports: [],
        },
      ],
      groups: [],
      wires: [],
      dims: [],
      notes: [],
      marks: [],
    })
    const svg = renderSvg(scene)
    expect(svg).toContain('<tspan x="80" dy="0">Line One</tspan>')
    expect(svg).toContain('<tspan x="80" dy="16">Line Two</tspan>')
    expect(svg).toContain('text-anchor="start">Left Title</text>')
    // store centerY = y + ry + (h - ry) / 2 = 20 + 8.4 + 25.8 = 54.2 (plain fill omits .lf-halo)
    expect(svg).toContain(
      'class="lf-label is-center" x="350" y="54.2">DB</text>',
    )
    // bus centerX inside [420, 420 + 124 - 24] = 470 (plain fill omits .lf-halo)
    expect(svg).toContain(
      'class="lf-label is-center" x="470" y="40">Kafka</text>',
    )
  })

  test('omits all borderless rect text masks, unifies glyph-boundary .lf-halo, and softens pattern ink', () => {
    const svg = renderSvg(make_rich_scene())
    for (const staleMask of [
      'lf-text-plate',
      'lf-group-label-bg',
      'lf-dim-label-bg',
    ]) {
      expect(svg).not.toContain(staleMask)
      expect(LINEFORM_CSS).not.toContain(staleMask)
    }
    expect(LINEFORM_CSS).not.toContain('.lf-wire-label.lf-halo')
    expect(LINEFORM_CSS).not.toContain(':not(.lf-halo)')
    expect(LINEFORM_CSS).toMatch(
      /:where\(\.lf-svg\)\s+text\s*\{[^}]*stroke:\s*none;[^}]*paint-order:\s*stroke fill;/,
    )
    expect(LINEFORM_CSS).toMatch(
      /\.lf-halo\s*\{[^}]*paint-order:\s*stroke fill;[^}]*stroke:\s*var\(--_halo,\s*var\(--_paper\)\);[^}]*stroke-width:\s*var\(--_halo-w,\s*3\.8px\);[^}]*stroke-linejoin:\s*round;[^}]*stroke-linecap:\s*round;/,
    )
    // Zero duplicated aria-hidden halo <text> clones anywhere
    expect(svg).not.toMatch(/<text[^>]*aria-hidden="true"/)
    // Unified single-element .lf-halo across group, dim, callout, port, axis tick, lane, and patterned shape labels
    expect(svg).toContain('class="lf-group-label lf-halo"')
    expect(svg).toContain('class="lf-dim-label lf-halo"')
    expect(svg).toContain('class="lf-callout-text lf-halo"')
    expect(svg).toContain('class="lf-port-label lf-halo"')
    expect(svg).toContain('class="lf-tick lf-halo"')
    expect(svg).toContain('class="lf-lane lf-halo"')
    // Patterned fills (dots, hatch) receive .lf-halo; plain un-patterned boxes/stores do not
    expect(svg).toContain('class="lf-label is-center lf-halo"')
    expect(svg).toContain('>API Gateway</text>')
    expect(svg).not.toContain(
      'class="lf-label is-center lf-halo" x="100" y="61">API Gateway</text>',
    )
    expect(LINEFORM_CSS).toContain(
      'color-mix(in oklab, var(--_ink) 20%, transparent)',
    )
    expect(LINEFORM_CSS).toContain(
      'color-mix(in oklab, var(--_ink) 16%, transparent)',
    )
    expect(LINEFORM_CSS).toContain(
      'color-mix(in oklab, var(--_ink) 28%, transparent)',
    )
  })

  test('emits --lf-w/--lf-h inline scale vars, caps default display scale, and keeps fullscreen unconstrained', () => {
    const svg = renderSvg(make_rich_scene({ width: 412, height: 412 }))
    expect(svg).toContain('style="--lf-w:412px;--lf-h:412px"')
    expect(LINEFORM_CSS).toContain(
      'max-width: min(100%, calc(var(--lf-w, 720px) * 1.15));',
    )
    expect(LINEFORM_CSS).toContain('max-height: var(--lf-max-h, 520px);')
    expect(LINEFORM_CSS).toContain('.lf-fs-stage .lf-svg')
    expect(LINEFORM_CSS).toContain(
      'fill: color-mix(in oklab, var(--_paper) 94%, var(--_color));',
    )
  })

  test('renders perpendicular named port micro-labels and respects portLabels suppression', () => {
    const basePart: PlannedPart = {
      key: 'svc',
      scopedId: 'svc',
      shape: 'box',
      rect: { x: 100, y: 60, w: 100, h: 60 },
      fill: 'none',
      accent: false,
      label: 'Service',
      ports: [
        { id: 'in', side: 'w', at: [100, 90], along: 0.5 },
        { id: 'db', side: 'e', at: [200, 90], along: 0.5 },
        { id: 'err', side: 's', at: [150, 120], along: 0.5 },
      ],
    }
    const visibleSvg = renderSvg(
      make_rich_scene({
        parts: [basePart],
        groups: [],
        wires: [],
        dims: [],
        notes: [],
        marks: [],
      }),
    )
    // w port at y=90 gets label at y=83 (above wire), e port at y=83, s port at x=155 (right of wire)
    expect(visibleSvg).toContain(
      'x="96" y="83" text-anchor="end">in</text>',
    )
    expect(visibleSvg).toContain(
      'x="204" y="83" text-anchor="start">db</text>',
    )
    expect(visibleSvg).toContain(
      'x="155" y="127" text-anchor="start">err</text>',
    )

    const hiddenGlobal = renderSvg(
      make_rich_scene({
        portLabels: false,
        parts: [basePart],
        groups: [],
        wires: [],
        dims: [],
        notes: [],
        marks: [],
      }),
    )
    expect(hiddenGlobal).toContain('data-lf-port="in"')
    expect(hiddenGlobal).not.toContain('lf-port-label')

    const hiddenPart = renderSvg(
      make_rich_scene({
        parts: [{ ...basePart, portLabels: false }],
        groups: [],
        wires: [],
        dims: [],
        notes: [],
        marks: [],
      }),
    )
    expect(hiddenPart).not.toContain('lf-port-label')
  })

  test('omits bar whiskers, right-aligns lane headers, draws lane guides & vertical axis marks', () => {
    const scene = make_rich_scene({
      parts: [
        {
          key: 'l1-header',
          scopedId: 'l1-header',
          shape: 'label',
          rect: { x: 20, y: 40, w: 80, h: 20 },
          fill: 'none',
          accent: false,
          label: 'Browser',
          ports: [],
        },
        {
          key: 'b1',
          scopedId: 'b1',
          shape: 'bar',
          rect: { x: 120, y: 35, w: 80, h: 30 },
          fill: 'none',
          accent: false,
          label: 'DNS',
          ports: [],
        },
      ],
      groups: [],
      wires: [],
      dims: [],
      notes: [],
      marks: [
        {
          key: 'tl-axis',
          kind: 'axis',
          at: [120, 100],
          to: [280, 100],
          r: 20,
          ticks: [
            { at: [120, 100], label: '0ms' },
            { at: [200, 100], label: '10ms' },
            { at: [280, 100], label: '20ms' },
          ],
          accent: false,
        },
        {
          key: 'v-axis',
          kind: 'axis',
          at: [320, 20],
          to: [320, 140],
          r: 20,
          ticks: [
            { at: [320, 20], label: '0%' },
            { at: [320, 140], label: '100%' },
          ],
          accent: false,
        },
      ],
    })
    const svg = renderSvg(scene)
    expect(svg).not.toContain('lf-bus-stripe')
    expect(svg).toContain(
      'class="lf-lane lf-halo" x="100" y="50" text-anchor="end">Browser</text>',
    )
    expect(svg).toContain('class="lf-lane-guide" d="M 120 35 V 100"')
    // Vertical axis draws horizontal tick stubs (H) and vertical tick labels
    expect(svg).toContain('d="M 316 20 H 324"')
    expect(svg).toContain('class="lf-tick is-vertical lf-halo"')
  })

  test('renders precision technical CAD ruler with start and end ticks on both X and Y', () => {
    const shortScene = make_rich_scene({
      width: 320,
      height: 110,
      field: { x: 28, y: 28, w: 260, h: 50 },
      parts: [],
      groups: [],
      wires: [],
      dims: [],
      notes: [],
      marks: [],
    })
    const svg = renderSvg(shortScene, { variant: 'technical' })
    expect(svg).toContain('class="lf-ruler-frame"')
    expect(svg).toContain('class="lf-ruler-minor"')
    // Y axis has both start (0) and end (2.5) even when h < 80
    expect(svg).toContain(
      'class="lf-ruler-label is-y" x="17" y="28" text-anchor="end">0</text>',
    )
    expect(svg).toContain(
      'class="lf-ruler-label is-y" x="17" y="78" text-anchor="end">2.5</text>',
    )
    // X axis has start (0) and end (13)
    expect(svg).toContain(
      'class="lf-ruler-label" x="28" y="17" text-anchor="middle">0</text>',
    )
    expect(svg).toContain(
      'class="lf-ruler-label" x="288" y="17" text-anchor="middle">13</text>',
    )
  })
})

describe('Wave B: 3D iso cylinders/slabs, new shapes, sequence & ANSI colors', () => {
  test('renders true 3D screen-space iso cylinder and 3D drop slab walls on iso boxes', () => {
    const isoScene = make_rich_scene({
      iso: true,
      parts: [
        {
          key: 'tier',
          scopedId: 'tier',
          shape: 'box',
          rect: { x: 0, y: 0, w: 120, h: 80 },
          fill: 'none',
          accent: false,
          label: 'Runtime',
          plane: 'translate(200 180) matrix(0.866 0.5 -0.866 0.5 0 0)',
          drop: 9,
          z: 0,
          ports: [],
        },
        {
          key: 'pg',
          scopedId: 'pg',
          shape: 'store',
          rect: { x: 20, y: 10, w: 80, h: 50 },
          fill: 'hatch',
          accent: true,
          label: 'Postgres',
          plane: 'translate(200 120) matrix(0.866 0.5 -0.866 0.5 0 0)',
          z: 4,
          ports: [],
        },
      ],
      groups: [],
      wires: [],
      dims: [],
      notes: [],
      marks: [],
    })
    const svg = renderSvg(isoScene)
    expect(svg).toContain('class="lf-slab"')
    expect(svg).toContain('rx="6"')
    expect(svg).toContain('class="lf-slab-wall"')
    expect(svg).toContain('class="lf-slab-edge"')
    // Iso slab wall must connect tangent points, never sharp unrounded bottom corner (200 + 34.64, 180 + 100)
    expect(svg).not.toContain('L 234.64 280')
    expect(svg).not.toContain('lf-iso-cyl-body')
    expect(svg).not.toContain('lf-iso-cyl-top')
    expect(svg).not.toContain('lf-text-plate')
    // Iso store must render strictly through part.plane as a lifted 2.5D drum with matched rx & mid-wall band
    const pgStart = svg.indexOf('data-lf-id="pg"')
    const pgChunk = svg.slice(pgStart)
    expect(pgChunk).toContain('matrix(0.866 0.5 -0.866 0.5 0 0)')
    expect(pgChunk).toContain(`translate(0 ${-ISO_STORE_LIFT_PX})`)
    expect(pgChunk).toContain('class="lf-slab lf-iso-band"')
    expect(pgChunk).toContain('rx="16"')
    expect(pgChunk).toContain('fill="url(#lf-hatch)"')
    // Label must render inside the lifted isometric plane transform, centered at rect.y + rect.h / 2 = 35
    expect(pgChunk).toContain('>Postgres</text>')
    expect(pgChunk).toContain('y="35"')
  })

  test('shortens riser arrow path by 3.5px so arrowhead never collides with collar pin', () => {
    const isoScene = make_rich_scene({
      iso: true,
      parts: [
        {
          key: 'top',
          scopedId: 'top',
          shape: 'plate',
          rect: { x: 0, y: 0, w: 120, h: 80 },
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
          id: 'r1',
          points: [
            [200, 100],
            [200, 200],
          ],
          d: 'M 200 100 L 200 200',
          style: 'line',
          arrow: 'end',
          ends: ['top', 'bottom'],
          under: 'top',
          accent: false,
        },
      ],
      dims: [],
      notes: [],
      marks: [],
    })
    const svg = renderSvg(isoScene)
    expect(svg).toContain('d="M 200 100 L 200 196.5"')
    expect(svg).toContain(
      '<circle class="lf-riser-pin" cx="200" cy="200" r="2.5" />',
    )
  })

  test('keeps wide-label iso store inside its allocated floor rect and renders 2D store cylinder unchanged in plan mode', () => {
    const plane = 'translate(136 176) matrix(0.866 0.5 -0.866 0.5 0 0)'
    const isoScene = make_rich_scene({
      iso: true,
      parts: [
        {
          key: 'storage',
          scopedId: 'storage',
          shape: 'plate',
          rect: { x: 0, y: 0, w: 300, h: 120 },
          fill: 'none',
          accent: false,
          label: 'Storage Plane',
          plane,
          drop: 9,
          z: 0,
          ports: [],
        },
        {
          key: 's3',
          scopedId: 's3',
          shape: 'store',
          rect: { x: 140, y: 20, w: 140, h: 50 },
          fill: 'none',
          accent: false,
          label: 'Object Store',
          plane,
          z: 0,
          ports: [],
        },
        {
          key: 'lbl',
          scopedId: 'lbl',
          shape: 'label',
          rect: { x: 20, y: 80, w: 80, h: 20 },
          fill: 'none',
          accent: false,
          label: 'Plane Tag',
          plane,
          z: 0,
          ports: [],
        },
      ],
      groups: [],
      wires: [],
      dims: [],
      notes: [],
      marks: [],
    })
    const isoSvg = renderSvg(isoScene)
    const s3Start = isoSvg.indexOf('data-lf-id="s3"')
    const lblStart = isoSvg.indexOf('data-lf-id="lbl"')
    const s3Chunk = isoSvg.slice(s3Start, lblStart)
    const lblChunk = isoSvg.slice(lblStart)
    // Both iso store and iso label use the unified part.plane matrix with zero screen-space bypass
    expect(s3Chunk).toContain(`transform="${plane}"`)
    expect(s3Chunk).toContain(
      'x="140" y="20" width="140" height="50" rx="16"',
    )
    expect(s3Chunk).toContain('class="lf-slab lf-iso-band"')
    expect(lblChunk).toContain(`transform="${plane}"`)
    // Projected corners of s3 lie strictly inside the Storage Plane's projected polygon
    const project = parsePlaneTransform(plane)
    const plateCorners = [
      project(0, 0),
      project(300, 0),
      project(300, 120),
      project(0, 120),
    ]
    const plateMinX = Math.min(...plateCorners.map((p) => p[0]))
    const plateMaxX = Math.max(...plateCorners.map((p) => p[0]))
    const s3Corners = [
      project(140, 20),
      project(280, 20),
      project(280, 70),
      project(140, 70),
    ]
    for (const [cx] of s3Corners) {
      expect(cx).toBeGreaterThan(plateMinX)
      expect(cx).toBeLessThan(plateMaxX)
    }

    // 2D plan mode store continues to render its crisp standard 2D cylinder unchanged
    const planScene = make_rich_scene({
      iso: false,
      parts: [
        {
          key: 'db2d',
          scopedId: 'db2d',
          shape: 'store',
          rect: { x: 40, y: 40, w: 120, h: 60 },
          fill: 'hatch',
          accent: false,
          label: 'Postgres',
          ports: [],
        },
      ],
      groups: [],
      wires: [],
      dims: [],
      notes: [],
      marks: [],
    })
    const planSvg = renderSvg(planScene)
    expect(planSvg).toContain('class="lf-store-cap"')
    expect(planSvg).not.toContain('lf-iso-band')
    expect(planSvg).not.toContain('matrix(0.866')
  })

  test('renders region, diamond, cards, circle states, record, packet & node badge', () => {
    const scene = make_rich_scene({
      parts: [
        {
          key: 'reg',
          scopedId: 'reg',
          shape: 'region',
          rect: { x: 20, y: 20, w: 120, h: 50 },
          fill: 'dots',
          accent: false,
          border: 'dashed',
          label: 'Idle Window',
          ports: [],
        },
        {
          key: 'dec',
          scopedId: 'dec',
          shape: 'diamond',
          rect: { x: 160, y: 20, w: 90, h: 60 },
          fill: 'none',
          accent: false,
          label: 'Valid?',
          badge: 'v1',
          ports: [],
        },
        {
          key: 'pool',
          scopedId: 'pool',
          shape: 'cards',
          rect: { x: 270, y: 20, w: 100, h: 60 },
          fill: 'none',
          accent: false,
          label: 'Workers',
          ports: [],
        },
        {
          key: 's0',
          scopedId: 's0',
          shape: 'circle',
          rect: { x: 390, y: 30, w: 20, h: 20 },
          fill: 'none',
          accent: false,
          state: 'initial',
          ports: [],
        },
        {
          key: 's1',
          scopedId: 's1',
          shape: 'circle',
          rect: { x: 430, y: 30, w: 24, h: 24 },
          fill: 'none',
          accent: false,
          state: 'terminal',
          ports: [],
        },
        {
          key: 'user',
          scopedId: 'user',
          shape: 'record',
          rect: { x: 20, y: 110, w: 160, h: 90 },
          fill: 'none',
          accent: false,
          label: 'User',
          parsedFields: [
            { name: 'id', type: 'uuid' },
            { name: 'email', type: 'text' },
          ],
          ports: [{ id: 'id', side: 'e', at: [180, 158], along: 0.54 }],
        },
        {
          key: 'hdr',
          scopedId: 'hdr',
          shape: 'packet',
          rect: { x: 220, y: 110, w: 240, h: 48 },
          fill: 'none',
          accent: false,
          label: 'Frame',
          parsedFields: [
            { name: 'magic', bits: 16 },
            { name: 'ver', bits: 8 },
            { name: 'flags', bits: 8 },
            { name: 'len', bits: 32 },
          ],
          ports: [],
        },
      ],
      groups: [],
      wires: [],
      dims: [],
      notes: [],
      marks: [],
    })
    const svg = renderSvg(scene)
    expect(svg).toContain('is-region')
    expect(svg).toContain('is-diamond')
    expect(svg).toContain('lf-node-badge')
    expect(svg).toContain('is-cards')
    expect(svg).toContain('lf-cards-back')
    expect(svg).toContain('is-state-initial')
    expect(svg).toContain('lf-state-dot')
    expect(svg).toContain('is-state-terminal')
    expect(svg).toContain('lf-state-ring')
    expect(svg).toContain('lf-record-header')
    expect(svg).toContain('lf-record-name')
    expect(svg).toContain('lf-record-type')
    expect(svg).not.toContain('lf-port-label')
    expect(svg).toContain('lf-packet-offset')
    expect(svg).toContain('>0</text>')
    expect(svg).toContain('>16</text>')
    expect(svg).toContain('>24</text>')
    expect(svg).toContain('>32</text>')
    expect(svg).toContain('>64</text>')
    expect(svg).toContain('lf-packet-bits')

    const sketchSvg = renderSvg(scene, { variant: 'sketch' })
    expect(sketchSvg).toContain('lf-variant-sketch')
    expect(sketchSvg).toContain('is-diamond')
    expect(sketchSvg).toContain('is-cards')
  })

  test('renders sequence lifelines, combined frames with pentagon tab & else dividers, and focus sync', () => {
    const seqScene = make_rich_scene({
      parts: [
        {
          key: 'a',
          scopedId: 'a',
          shape: 'box',
          rect: { x: 40, y: 20, w: 90, h: 36 },
          fill: 'none',
          accent: false,
          label: 'Client',
          ports: [],
        },
        {
          key: 'b',
          scopedId: 'b',
          shape: 'box',
          rect: { x: 200, y: 20, w: 90, h: 36 },
          fill: 'none',
          accent: false,
          label: 'Server',
          ports: [],
        },
      ],
      lifelines: [
        { partId: 'a', x: 85, y1: 56, y2: 220, color: 'blue' },
        { partId: 'b', x: 245, y1: 56, y2: 220, layer: 'edge' },
      ],
      frames: [
        {
          key: 'f1',
          kind: 'alt',
          rect: { x: 30, y: 80, w: 280, h: 120 },
          label: 'cache hit',
          dividerYs: [140],
          dividerLabels: ['cache miss'],
          color: 'yellow',
        },
      ],
      groups: [],
      wires: [
        {
          id: 'm1',
          points: [
            [85, 110],
            [245, 110],
          ],
          d: 'M 85 110 L 245 110',
          style: 'line',
          arrow: 'end',
          ends: ['a', 'b'],
          label: 'GET',
          labelAt: [165, 110],
          accent: false,
        },
      ],
      dims: [],
      notes: [],
      marks: [],
    })
    const svg = renderSvg(seqScene)
    expect(svg).toContain('class="lf-lifelines"')
    expect(svg).toContain('data-lf-lifeline="a"')
    expect(svg).toContain('lf-lifeline-rail')
    expect(svg).toContain('class="lf-seq-frames"')
    expect(svg).toContain('class="lf-seq-frame-tab"')
    expect(svg).toContain('>alt</text>')
    expect(svg).toContain('class="lf-seq-frame-cond lf-halo"')
    expect(svg).toContain('[cache hit]')
    expect(svg).toContain('class="lf-seq-frame-div"')
    expect(svg).toContain('[cache miss]')
    expect(svg).not.toMatch(/<text[^>]*aria-hidden="true"/)
    // Lifelines render before sequence frames so pentagon tabs and condition halos cleanly part rails
    expect(svg.indexOf('class="lf-lifelines"')).toBeLessThan(
      svg.indexOf('class="lf-seq-frames"'),
    )

    const state = pinPart(createInteractionState(seqScene), 'a')
    const focused = renderSvg(seqScene, {
      activeState: getInteractionSnapshot(state),
    })
    expect(focused).toContain('lf-lifeline has-color color-blue is-lit')
  })

  test('emits ANSI/custom color tokens, classes, and IR-pruned color-matched arrow markers', () => {
    const colorScene = make_rich_scene({
      parts: [
        {
          key: 'okNode',
          scopedId: 'okNode',
          shape: 'box',
          rect: { x: 40, y: 40, w: 100, h: 48 },
          fill: 'none',
          accent: false,
          color: 'green',
          label: 'Healthy',
          ports: [],
        },
        {
          key: 'errNode',
          scopedId: 'errNode',
          shape: 'box',
          rect: { x: 200, y: 40, w: 100, h: 48 },
          fill: 'none',
          accent: false,
          color: '#e06c75',
          label: 'Failed',
          ports: [],
        },
      ],
      groups: [],
      wires: [
        {
          id: 'wt',
          points: [
            [140, 64],
            [200, 64],
          ],
          d: 'M 140 64 L 200 64',
          style: 'line',
          arrow: 'end',
          ends: ['okNode', 'errNode'],
          accent: false,
          color: '#e06c75',
        },
      ],
      dims: [],
      notes: [],
      marks: [],
      analysis: make_analysis({
        usedPatterns: [],
        usedMarkers: ['arrow'],
        usedColors: ['green', '#e06c75'],
      }),
    })
    const svg = renderSvg(colorScene, { idPrefix: 'tn' })
    expect(svg).toContain('has-color color-green')
    expect(svg).toContain('--_color:#e06c75')
    expect(svg).toContain('id="tn-arrow-green"')
    expect(svg).toContain('id="tn-arrow-c-')
    expect(svg).toContain('marker-end="url(#tn-arrow-c-')
    expect(svg).not.toContain('id="tn-arrow-yellow"')
    expect(LINEFORM_CSS).toContain('--lf-ansi-black')
    expect(LINEFORM_CSS).toContain('--lf-ansi-red')
    expect(LINEFORM_CSS).toContain('--lf-ansi-green')
    expect(LINEFORM_CSS).toContain('--lf-ansi-yellow')
    expect(LINEFORM_CSS).toContain('--lf-ansi-blue')
    expect(LINEFORM_CSS).toContain('--lf-ansi-magenta')
    expect(LINEFORM_CSS).toContain('--lf-ansi-cyan')
    expect(LINEFORM_CSS).toContain('--lf-ansi-white')
    expect(LINEFORM_CSS).not.toContain('--lf-ok')
    expect(LINEFORM_CSS).not.toContain('.tone-')
  })

  test('CSS provides bidirectional interruptible transitions on base classes without locking opacity in forwards keyframes', () => {
    expect(LINEFORM_CSS).toContain('--_dur-in: var(--lf-dur-in, 220ms);')
    expect(LINEFORM_CSS).toContain('--_dur-out: var(--lf-dur-out, 340ms);')
    expect(LINEFORM_CSS).toContain(
      '--_ease: var(--lf-ease, cubic-bezier(0.22, 1, 0.36, 1));',
    )

    // Base element classes have explicit bidirectional transitions (not only .is-dim / .is-lit)
    for (const selector of [
      '.lf-part,',
      '.lf-group,',
      '.lf-wire,',
      '.lf-wire-label-group,',
      '.lf-dim,',
      '.lf-note,',
      '.lf-mark,',
      '.lf-lifeline,',
      '.lf-seq-frame {',
      '.lf-part-shape,',
      '.lf-wire-path,',
      '.lf-wire-pill,',
    ]) {
      expect(LINEFORM_CSS).toContain(selector)
    }

    // Crisp enter duration overrides base settle-out duration on active/dim states
    expect(LINEFORM_CSS).toContain('transition-duration: var(--_dur-in);')

    // Scroll-reveal must NEVER trap opacity via animation-fill-mode: forwards or both
    expect(LINEFORM_CSS).not.toMatch(
      /animation-fill-mode:\s*(forwards|both)/,
    )
    expect(LINEFORM_CSS).not.toMatch(
      /animation:\s*[^;]*\b(forwards|both)\b/,
    )

    // Scroll-reveal .is-armed .lf-part must not leave a stagger delay on opacity
    const armedPartRule = LINEFORM_CSS.match(
      /\.is-armed \.lf-part\s*\{[^}]*\}/,
    )?.[0]
    expect(armedPartRule).toBeDefined()
    expect(armedPartRule).toContain('opacity var(--_dur-out) var(--_ease),')

    // Reduced motion cleanly zeroes all durations and disables transitions
    expect(LINEFORM_CSS).toContain('--_dur-in: 0ms;')
    expect(LINEFORM_CSS).toContain('--_dur-out: 0ms;')
  })

  test('sizes bordered badges and wire pills symmetrically to glyph width and keeps record titles halo-free', () => {
    const scene = make_rich_scene({
      parts: [
        {
          key: 'db',
          scopedId: 'db',
          shape: 'store',
          rect: { x: 40, y: 40, w: 120, h: 60 },
          fill: 'hatch',
          accent: false,
          label: 'Postgres',
          badge: 'PG16',
          ports: [],
        },
        {
          key: 'rec',
          scopedId: 'rec',
          shape: 'record',
          rect: { x: 220, y: 40, w: 140, h: 80 },
          fill: 'none',
          accent: false,
          label: 'Schema',
          parsedFields: [{ name: 'id', type: 'u64' }],
          ports: [],
        },
      ],
      groups: [
        {
          key: 'edge',
          scopedId: 'edge',
          shape: 'box',
          rect: { x: 20, y: 20, w: 360, h: 120 },
          fill: 'none',
          accent: false,
          label: 'Edge Layer',
          badge: 'TLS',
          border: 'dashed',
          isGroup: true,
          ports: [],
        },
      ],
      wires: [
        {
          id: 'w-narrow',
          points: [
            [160, 70],
            [220, 70],
          ],
          d: 'M 160 70 L 220 70',
          style: 'line',
          arrow: 'end',
          ends: ['db', 'rec'],
          label: 'Rebuild & layout',
          labelAt: [190, 70],
          accent: false,
        },
      ],
      dims: [],
      notes: [],
      marks: [],
    })
    const svg = renderSvg(scene)
    // Group label has zero background rect, only unified .lf-halo text
    expect(svg).not.toContain('lf-group-label-bg')
    expect(svg).toContain('class="lf-group-label lf-halo"')
    // Textured store label uses unified .lf-halo
    expect(svg).toContain('class="lf-label is-center lf-halo"')
    // Record header title inside solid tinted header band omits .lf-halo
    expect(svg).toContain('class="lf-label lf-record-title is-center"')
    expect(svg).not.toContain('lf-record-title is-center lf-halo')

    // Proportional wire pill width is tightly fitted (well under the old bloated 16*6.8+16 = 124.8px)
    const pillMatch =
      /<rect class="lf-wire-pill"[^>]*width="([\d.]+)"/.exec(svg)
    expect(pillMatch).not.toBeNull()
    const pillW = Number(pillMatch?.[1])
    expect(pillW).toBeGreaterThan(85)
    expect(pillW).toBeLessThan(105)

    // Group badge ("TLS") and node badge ("PG16") are centered inside their rects
    const groupBadgeRect =
      /<rect class="lf-group-badge-bg" x="([\d.]+)"[^>]*width="([\d.]+)"/.exec(
        svg,
      )
    const groupBadgeText = /<text class="lf-group-badge" x="([\d.]+)"/.exec(
      svg,
    )
    expect(groupBadgeRect).not.toBeNull()
    expect(groupBadgeText).not.toBeNull()
    const gx = Number(groupBadgeRect?.[1])
    const gw = Number(groupBadgeRect?.[2])
    const gtx = Number(groupBadgeText?.[1])
    expect(Math.abs(gx + gw / 2 - gtx)).toBeLessThan(0.05)
    expect(gw).toBeLessThan(30)
  })

  test('bundles 8 curated ANSI themes with Cosmofi default, supports custom themes & diagram accent overrides', () => {
    expect(Object.keys(LINEFORM_THEMES)).toEqual([
      'cosmofi',
      'catppuccin',
      'tokyo-night',
      'nord',
      'gruvbox',
      'rose-pine',
      'dracula',
      'solarized',
    ])
    // Exact Cosmofi dark (starfield) and light (daybreak) values
    expect(LINEFORM_THEMES.cosmofi.dark.black).toBe('#92918B')
    expect(LINEFORM_THEMES.cosmofi.dark.red).toBe('#DC8789')
    expect(LINEFORM_THEMES.cosmofi.dark.green).toBe('#A0A77B')
    expect(LINEFORM_THEMES.cosmofi.dark.yellow).toBe('#BD9976')
    expect(LINEFORM_THEMES.cosmofi.dark.blue).toBe('#A19EC2')
    expect(LINEFORM_THEMES.cosmofi.dark.magenta).toBe('#C88DA5')
    expect(LINEFORM_THEMES.cosmofi.dark.cyan).toBe('#7DAD96')
    expect(LINEFORM_THEMES.cosmofi.dark.white).toBe('#C1BFB3')
    expect(LINEFORM_THEMES.cosmofi.light.magenta).toBe('#975172')
    expect(LINEFORM_THEMES.cosmofi.light.cyan).toBe('#4C7663')

    expect(LINEFORM_CSS).toContain('[data-lf-theme="cosmofi"]')
    expect(LINEFORM_CSS).toContain('[data-lf-theme="catppuccin"]')
    expect(LINEFORM_CSS).toContain('[data-lf-theme="nord"]')
    expect(LINEFORM_CSS).toContain(':root[data-theme="dark"]')
    expect(LINEFORM_CSS).toContain('prefers-color-scheme: dark')

    const customTheme = createTheme(
      {
        name: 'brand',
        dark: { cyan: '#11FFEE' },
        light: { cyan: '#006655' },
      },
      'nord',
    )
    expect(resolveTheme('brand', { brand: customTheme }).dark.cyan).toBe(
      '#11FFEE',
    )
    expect(resolveTheme('brand', { brand: customTheme }).dark.red).toBe(
      LINEFORM_THEMES.nord.dark.red,
    )

    const themedSvg = renderSvg(
      make_rich_scene({ theme: 'brand', accent: 'cyan' }),
      {
        customThemes: { brand: customTheme },
      },
    )
    expect(themedSvg).toContain('data-lf-theme="brand"')
    expect(themedSvg).toContain('--_accent:var(--lf-ansi-cyan)')
    expect(themedSvg).toContain('#11FFEE')
  })

  test('preserves original element colors on hover/pin focus instead of overriding to accent', () => {
    // .is-lit must NEVER force --_stroke / stroke to var(--_accent) on colored elements
    expect(LINEFORM_CSS).not.toMatch(
      /\.lf-part\.is-lit[^{]*\{[^}]*(?:--_)?stroke:\s*var\(--_accent\)/,
    )
    expect(LINEFORM_CSS).not.toMatch(
      /\.lf-wire\.is-lit\s+\.lf-draw[^{]*\{[^}]*stroke:\s*var\(--_accent\)/,
    )
    expect(LINEFORM_CSS).toContain(
      '.lf-part.has-color.is-lit {\n  --_stroke: var(--_color);\n}',
    )
    expect(LINEFORM_CSS).toContain(
      '.lf-wire.has-color.is-lit .lf-draw {\n  stroke: var(--_color);\n}',
    )
    expect(LINEFORM_CSS).toContain(
      '.lf-part:is(.is-pinned, .is-target),\n.lf-part.has-color:is(.is-pinned, .is-target) {\n  --_stroke: var(--_color, var(--_accent));\n  --_stroke-w: calc(2 * var(--lf-sw));\n}',
    )
    expect(LINEFORM_CSS).toContain('.is-dim {\n  opacity: 0.22;\n}')

    const scene = make_rich_scene({
      parts: [
        {
          key: 'a',
          scopedId: 'a',
          shape: 'box',
          rect: { x: 20, y: 20, w: 90, h: 40 },
          fill: 'none',
          accent: false,
          color: 'green',
          label: 'Healthy',
          ports: [],
        },
        {
          key: 'b',
          scopedId: 'b',
          shape: 'box',
          rect: { x: 160, y: 20, w: 90, h: 40 },
          fill: 'none',
          accent: false,
          color: 'blue',
          label: 'Startup',
          ports: [],
        },
      ],
      groups: [],
      wires: [
        {
          id: 'w1',
          points: [
            [110, 40],
            [160, 40],
          ],
          d: 'M 110 40 L 160 40',
          style: 'line',
          arrow: 'end',
          ends: ['a', 'b'],
          accent: false,
          color: 'green',
        },
      ],
      dims: [],
      notes: [],
      marks: [],
      analysis: make_analysis({
        usedPatterns: [],
        usedMarkers: [],
        usedColors: ['green', 'blue'],
      }),
    })
    const pinnedSnap = getInteractionSnapshot(
      pinPart(createInteractionState(scene), 'a'),
    )
    const svg = renderSvg(scene, {
      activeState: pinnedSnap,
      idPrefix: 'hp',
    })
    expect(svg).toContain('color-green is-lit is-pinned is-target')
    expect(svg).toContain('color-blue is-lit')
    expect(svg).toContain('marker-end="url(#hp-arrow-green)"')
  })

  test('enforces stroke: none on record titles and plain faces while scoping glyph halos strictly to .lf-halo', () => {
    expect(LINEFORM_CSS).toMatch(
      /\.lf-record-title\s*\{[^}]*font-family:\s*var\(--_font\);[^}]*font-weight:\s*600;[^}]*stroke:\s*none;/,
    )
    // Surface-tint rules only set --_halo, never direct stroke on .lf-label / .lf-note
    expect(LINEFORM_CSS).not.toMatch(
      /:is\(\.lf-label,\s*\.lf-note\)\s*\{[^}]*\bstroke:/,
    )
    const heroDsl = `
@title "Prophecy Workspace"

col gap=2.4 align=center {
  row gap=1.8 align=stretch {
    spec: record "prophecy.toml" color=blue badge="SPEC v1" {
      site: "title, nav"
      theme: "accent, brand"
      vars: "version"
      seo: "llms, markdown"
    }
    docs: record "content/" color=cyan badge="COMARK" {
      index: "landing"
      guides: "docs"
      _partials: "includes"
      _theme: "user CSS"
    }
  }
  out: group "Compiled Site" badge="ZERO TS" {
    row gap=1.2 align=center {
      html: box "Static HTML" accent
      search: box "Search Chunks" color=yellow
      ai: store "AI & SEO" fill=hatch color=green
    }
  }
}

spec::s -> out.html::n "shell"
docs::s -> out.search::n "index"
docs::s -> out.ai::n "mirrors"
`
    const { svg } = compileLineform(heroDsl)
    // Record headers and plain solid-surface boxes omit .lf-halo
    expect(svg).toMatch(
      /<text class="lf-label lf-record-title is-center"[^>]*>prophecy\.toml<\/text>/,
    )
    expect(svg).toMatch(
      /<text class="lf-label lf-record-title is-center"[^>]*>content\/<\/text>/,
    )
    expect(svg).toMatch(
      /<text class="lf-label is-center"[^>]*>Static HTML<\/text>/,
    )
    expect(svg).toMatch(
      /<text class="lf-label is-center"[^>]*>Search Chunks<\/text>/,
    )
    // Patterned store face and group header over dashed border keep .lf-halo
    expect(svg).toMatch(
      /<text class="lf-label is-center lf-halo"[^>]*>AI &amp; SEO<\/text>/,
    )
    expect(svg).toMatch(
      /<text class="lf-group-label lf-halo"[^>]*>Compiled Site<\/text>/,
    )
  })

  test('renders unified surface -> interior -> frame paint order and inherits --_stroke across interior chrome', () => {
    const extract_part = (svg: string, id: string): string => {
      const start = svg.indexOf(`data-lf-id="${id}"`)
      expect(start).toBeGreaterThan(-1)
      const nextPart = svg.indexOf('data-lf-id="', start + 1)
      const end = nextPart === -1 ? svg.length : nextPart
      return svg.slice(start, end)
    }
    const expect_order = (
      body: string,
      tokens: readonly string[],
    ): void => {
      let prev = -1
      for (const token of tokens) {
        const idx = body.indexOf(token)
        expect(idx).toBeGreaterThan(prev)
        prev = idx
      }
    }

    const dsl = `
row gap=1.5 {
  rec: record "DSL / Spec" color=blue {
    syntax: "drafting DSL"
    spec: "LineformSpec"
  }
  pkt: packet "Header" color=cyan {
    ver: 4
    flags: 4
    len: 8
  }
  db: store "CSS Tokens" fill=hatch color=yellow
  box1: box "Patterned" fill=dots color=green
}
`
    const { svg } = compileLineform(dsl)

    expect_order(extract_part(svg, 'rec'), [
      'class="lf-face is-surface"',
      'class="lf-record-header"',
      'class="lf-record-sep"',
      'class="lf-record-row-sep"',
      'class="lf-face is-frame"',
      'class="lf-label lf-record-title',
    ])
    expect_order(extract_part(svg, 'db'), [
      'class="lf-face is-surface"',
      'class="lf-fill"',
      'class="lf-store-cap"',
      'class="lf-face is-frame"',
    ])
    expect_order(extract_part(svg, 'pkt'), [
      'class="lf-face is-surface"',
      'class="lf-packet-sep"',
      'class="lf-face is-frame"',
      'class="lf-packet-name"',
    ])
    expect_order(extract_part(svg, 'box1'), [
      'class="lf-face is-surface"',
      'class="lf-fill"',
      'class="lf-face is-frame"',
    ])

    // Tinted packet cells clip to the rounded outer rect and sit strictly under .lf-face.is-frame
    const tintedPktSvg = renderSvg(
      make_rich_scene({
        parts: [
          {
            key: 'tpkt',
            scopedId: 'tpkt',
            shape: 'packet',
            rect: { x: 20, y: 20, w: 200, h: 60 },
            fill: 'none',
            accent: false,
            color: 'cyan',
            label: 'Packet',
            parsedFields: [
              { name: 'ver', bits: 4, color: 'blue' },
              { name: 'len', bits: 12, color: 'green' },
            ],
            ports: [],
          },
        ],
        groups: [],
        wires: [],
        dims: [],
        notes: [],
        marks: [],
      }),
    )
    expect_order(extract_part(tintedPktSvg, 'tpkt'), [
      'class="lf-face is-surface"',
      '<clipPath id=',
      'class="lf-packet-cell-tint has-color color-blue"',
      'class="lf-packet-sep"',
      'class="lf-face is-frame"',
      'class="lf-packet-name"',
    ])

    const { svg: sketchSvg } = compileLineform(dsl, { variant: 'sketch' })
    expect(sketchSvg).toContain('class="lf-face is-surface"')
    expect(sketchSvg).toContain('class="lf-face is-frame"')
    expect(sketchSvg).not.toContain('class="lf-face" stroke="none"')
    expect(sketchSvg).not.toContain('fill="none" />')

    expect(LINEFORM_CSS).toContain(
      '.lf-record-sep,\n.lf-packet-sep {\n  fill: none;\n  stroke: color-mix(in oklab, var(--_stroke, var(--lf-line)) 78%, var(--_paper));',
    )
    expect(LINEFORM_CSS).toContain(
      '.lf-store-cap {\n  fill: none;\n  stroke: var(--_stroke, var(--lf-line));',
    )
    expect(LINEFORM_CSS).toContain(
      '.lf-port-pin {\n  fill: var(--_paper);\n  stroke: var(--_stroke, var(--lf-line));',
    )
  })
})
