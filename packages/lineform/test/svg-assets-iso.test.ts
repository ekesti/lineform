import { describe, expect, test } from 'bun:test'

import { compile, render } from '#src/compile'
import type {
  AssetResolver,
  LineformAnalysis,
  LineformScene,
  PlannedPart,
  PlannedWire,
} from '#src/ir'
import { LINEFORM_CSS, renderScene } from '#src/svg'

function make_analysis(
  overrides?: Partial<LineformAnalysis>,
): LineformAnalysis {
  return {
    staticOnly: true,
    hasAnimations: false,
    hasSignals: false,
    hasIso: false,
    hasSteps: false,
    hasLayers: false,
    hasLinks: false,
    hasDetails: false,
    usedPatterns: [],
    usedMarkers: ['arrow'],
    usedShapes: ['box'],
    usedColors: [],
    hasSequence: false,
    hasSmoothCurves: false,
    nodeCount: 1,
    wireCount: 0,
    groupCount: 0,
    routingComplexity: 'trivial',
    ...overrides,
  }
}

function make_scene(overrides?: Partial<LineformScene>): LineformScene {
  return {
    width: 480,
    height: 320,
    field: { x: 16, y: 16, w: 448, h: 288 },
    variant: 'draft',
    iso: false,
    seed: 7,
    parts: [],
    groups: [],
    wires: [],
    dims: [],
    notes: [],
    marks: [],
    steps: [],
    layers: [],
    analysis: make_analysis(),
    diagnostics: [],
    ...overrides,
  }
}

function make_part(overrides: Partial<PlannedPart>): PlannedPart {
  return {
    key: 'p1',
    scopedId: 'p1',
    shape: 'box',
    rect: { x: 40, y: 40, w: 120, h: 64 },
    fill: 'none',
    accent: false,
    ports: [],
    ...overrides,
  }
}

describe('Zero-bundle pluggable icons & art asset injection', () => {
  test('resolves static map, callback resolver, art->icons fallback, and @symbol fallback', () => {
    const icons: AssetResolver = {
      aws: '<svg viewBox="0 0 32 32"><path d="M4 16h24" /></svg>',
      clock: {
        viewBox: '0 0 24 24',
        body: '<circle cx="12" cy="12" r="9" />',
      },
    }
    const art: AssetResolver = (name) =>
      name === 'mockup'
        ? {
            viewBox: '0 0 100 60',
            body: '<rect x="4" y="4" width="92" height="52" />',
          }
        : undefined

    const scene = make_scene({
      symbols: {
        star: {
          name: 'star',
          path: 'M 12 2 L 15 9 L 22 9 L 16 14 L 18 21 L 12 17 L 6 21 L 8 14 L 2 9 L 9 9 Z',
          viewBox: '0 0 24 24',
        },
      },
      parts: [
        make_part({
          key: 'a',
          scopedId: 'a',
          label: 'AWS',
          icon: 'aws',
        }),
        make_part({
          key: 'b',
          scopedId: 'b',
          rect: { x: 180, y: 40, w: 60, h: 60 },
          icon: 'star',
        }),
        make_part({
          key: 'c',
          scopedId: 'c',
          rect: { x: 260, y: 40, w: 160, h: 110 },
          label: 'Editor',
          chrome: 'window',
          art: 'mockup',
        }),
        make_part({
          key: 'd',
          scopedId: 'd',
          rect: { x: 40, y: 140, w: 120, h: 80 },
          art: 'clock',
        }),
        make_part({
          key: 'e',
          scopedId: 'e',
          rect: { x: 180, y: 140, w: 100, h: 48 },
          label: 'Missing',
          icon: 'does-not-exist',
          art: 'also-missing',
        }),
      ],
    })

    const svg = renderScene(scene, { icons, art, prefix: 't' })

    expect(svg).toContain('class="lf-icon"')
    expect(svg).toContain('viewBox="0 0 32 32"')
    expect(svg).toContain('<path d="M4 16h24" />')
    expect(svg).toContain('class="lf-symbol-path"')
    expect(svg).toContain('class="lf-art"')
    expect(svg).toContain('viewBox="0 0 100 60"')
    expect(svg).toContain('<circle cx="12" cy="12" r="9" />')
    expect(svg).toContain('>Missing</text>')
  })

  test('projects icons and art inside wrapIsoPlane for xy, xz, and yz planes', () => {
    const xyPlane = 'translate(200 100) matrix(0.866 0.5 -0.866 0.5 0 0)'
    const xzPlane = 'translate(120 180) matrix(0.866 0.5 0 1 0 0)'
    const yzPlane = 'translate(280 180) matrix(0.866 -0.5 0 1 0 0)'

    const scene = make_scene({
      iso: true,
      parts: [
        make_part({
          key: 'pedestal',
          scopedId: 'pedestal',
          plane: xyPlane,
          planeOrientation: 'xy',
          depth: 1.5,
          wall: 'dots',
          icon: 'chip',
        }),
        make_part({
          key: 'screen-l',
          scopedId: 'screen-l',
          plane: xzPlane,
          planeOrientation: 'xz',
          chrome: 'window',
          art: 'ui',
        }),
        make_part({
          key: 'screen-r',
          scopedId: 'screen-r',
          plane: yzPlane,
          planeOrientation: 'yz',
          depth: 0.4,
          art: 'ui',
        }),
      ],
    })

    const svg = renderScene(scene, {
      icons: { chip: '<rect x="4" y="4" width="16" height="16" />' },
      art: { ui: '<path d="M2 2 H22 V22 H2 Z" />' },
    })

    const xyBlock = svg.slice(
      svg.indexOf('data-lf-id="pedestal"'),
      svg.indexOf('data-lf-id="screen-l"'),
    )
    expect(xyBlock).toContain(`transform="${xyPlane}"`)
    expect(xyBlock.indexOf('class="lf-icon"')).toBeGreaterThan(
      xyBlock.indexOf(`transform="${xyPlane}"`),
    )

    const xzBlock = svg.slice(
      svg.indexOf('data-lf-id="screen-l"'),
      svg.indexOf('data-lf-id="screen-r"'),
    )
    expect(xzBlock).toContain(`transform="${xzPlane}"`)
    expect(xzBlock).not.toContain('class="lf-slab"')
    expect(xzBlock.indexOf('class="lf-art"')).toBeGreaterThan(
      xzBlock.indexOf(`transform="${xzPlane}"`),
    )

    const yzBlock = svg.slice(svg.indexOf('data-lf-id="screen-r"'))
    expect(yzBlock).toContain(`transform="${yzPlane}"`)
    expect(yzBlock).toContain('class="lf-slab-wall is-wall-left"')
    expect(yzBlock).toContain('class="lf-slab-wall is-wall-right"')
  })
})

describe('2.5D isometric wall finishes, ground grids, and shadows', () => {
  test('renders wall=solid, wall=dots, and wall=layered with 3-face shading', () => {
    const plane = 'translate(220 90) matrix(0.866 0.5 -0.866 0.5 0 0)'
    const scene = make_scene({
      iso: true,
      parts: [
        make_part({
          key: 'solid-cube',
          scopedId: 'solid-cube',
          plane,
          depth: 2,
          wall: 'solid',
          radius: 'sharp',
        }),
        make_part({
          key: 'dots-pedestal',
          scopedId: 'dots-pedestal',
          plane,
          depth: 1.5,
          wall: 'dots',
        }),
        make_part({
          key: 'layered-stack',
          scopedId: 'layered-stack',
          plane,
          depth: 2.5,
          wall: 'layered',
        }),
      ],
    })

    const svg = renderScene(scene, { prefix: 'iso' })
    expect(svg).toContain('id="iso-dots"')
    expect(svg).toContain('class="lf-slab-wall is-wall-left"')
    expect(svg).toContain('class="lf-slab-wall is-wall-right"')
    expect(svg).toContain('class="lf-slab-crease"')
    expect(svg).toContain('class="lf-wall-dots"')
    expect(svg).toContain('fill="url(#iso-dots)"')
    expect(svg).toContain('class="lf-slab-layer-line"')
    expect(svg).toContain('rx="0"')
  })

  test('renders @grid iso, @grid iso dashed, and @grid none cleanly', () => {
    const isoDashed = renderScene(
      make_scene({ grid: { mode: 'iso', dashed: true } }),
      { prefix: 'g' },
    )
    expect(isoDashed).toContain('id="g-iso-minor"')
    expect(isoDashed).toContain('id="g-iso-major"')
    expect(isoDashed).toContain('class="lf-paper is-iso-grid is-dashed"')
    expect(isoDashed).toContain('lf-iso-grid is-dashed')

    const isoSolid = renderScene(make_scene({ grid: { mode: 'iso' } }), {
      prefix: 'g',
    })
    expect(isoSolid).toContain('class="lf-paper is-iso-grid"')
    expect(isoSolid).not.toContain('lf-paper is-iso-grid is-dashed')

    const noGrid = renderScene(make_scene({ grid: { mode: 'none' } }), {
      prefix: 'g',
    })
    expect(noGrid).not.toContain('class="lf-paper')
    expect(noGrid).not.toContain('id="g-minor"')
    expect(noGrid).not.toContain('id="g-iso-minor"')
  })

  test('renders shadow=dots and shadow=soft in both plan and iso projections', () => {
    const plane = 'translate(220 90) matrix(0.866 0.5 -0.866 0.5 0 0)'
    const svg = renderScene(
      make_scene({
        parts: [
          make_part({
            key: 'plan-dots',
            scopedId: 'plan-dots',
            shadow: 'dots',
          }),
          make_part({
            key: 'plan-soft',
            scopedId: 'plan-soft',
            rect: { x: 200, y: 40, w: 100, h: 50 },
            shadow: 'soft',
          }),
          make_part({
            key: 'iso-dots',
            scopedId: 'iso-dots',
            plane,
            drop: 12,
            shadow: 'dots',
          }),
        ],
      }),
      { prefix: 'sh' },
    )

    expect(svg).toContain('id="sh-dots"')
    expect(svg).toContain('id="sh-shadow-soft"')
    expect(svg).toContain('class="lf-shadow is-dots"')
    expect(svg).toContain('class="lf-shadow is-soft"')
    expect(svg).toContain('filter="url(#sh-shadow-soft)"')
  })
})

describe('Calibrated 1D axis rendering', () => {
  test('renders horizontal and vertical axes with ticks, labels, arrows, and unit without port pins', () => {
    const scene = make_scene({
      parts: [
        make_part({
          key: 'utc',
          scopedId: 'utc',
          shape: 'axis',
          label: 'World Clock',
          mono: true,
          rect: { x: 40, y: 40, w: 320, h: 48 },
          ports: [
            { id: '00', side: 'n', at: [50, 48], along: 0 },
            { id: '12', side: 'n', at: [190, 48], along: 0.5 },
          ],
          axis: {
            dir: 'lr',
            start: [50, 48],
            end: [310, 48],
            arrow: 'end',
            unit: 'UTC',
            ticks: [
              { key: '00', at: [50, 48], along: 0, value: 0, label: '00' },
              {
                key: '12',
                at: [180, 48],
                along: 0.5,
                value: 12,
                label: '12',
              },
              {
                key: '24',
                at: [310, 48],
                along: 1,
                value: 24,
                label: '24',
              },
            ],
          },
        }),
        make_part({
          key: 'vscale',
          scopedId: 'vscale',
          shape: 'axis',
          rect: { x: 400, y: 40, w: 60, h: 200 },
          axis: {
            dir: 'tb',
            start: [410, 50],
            end: [410, 210],
            arrow: 'both',
            unit: 'ms',
            discrete: true,
            ticks: [
              { key: 'low', at: [410, 90], along: 0.25, label: 'Low' },
              { key: 'high', at: [410, 170], along: 0.75, label: 'High' },
            ],
          },
        }),
      ],
    })

    const svg = renderScene(scene, { prefix: 'ax' })
    expect(svg).toContain('class="lf-axis-line lf-draw"')
    expect(svg).toContain('marker-end="url(#ax-arrow)"')
    expect(svg).toContain('marker-start="url(#ax-arrow)"')
    expect(svg).toContain('class="lf-axis-tick"')
    expect(svg).toContain('class="lf-axis-label is-mono')
    expect(svg).toContain('class="lf-axis-label is-vertical')
    expect(svg).toContain('class="lf-axis-unit')
    expect(svg).toContain('>UTC</text>')
    expect(svg).toContain('>ms</text>')
    expect(svg).toContain('>World Clock</text>')
    expect(svg).not.toContain('lf-port-pin')
  })
})

describe('Additive wire & container/card polish', () => {
  test('renders wire style=dotted, start/end dot markers, and mid=dot|chevron', () => {
    const wires: PlannedWire[] = [
      {
        id: 'w1',
        points: [
          [40, 80],
          [160, 80],
        ],
        d: 'M 40 80 L 160 80',
        style: 'dotted',
        arrow: 'end',
        start: 'none',
        end: 'dot',
        mid: 'dot',
        ends: ['a', 'b'],
        accent: true,
      },
      {
        id: 'w2',
        points: [
          [40, 140],
          [120, 140],
          [120, 200],
        ],
        d: 'M 40 140 L 120 140 L 120 200',
        style: 'line',
        arrow: 'end',
        mid: 'chevron',
        midAt: [120, 150],
        midAngle: 90,
        ends: ['a', 'c'],
        accent: false,
      },
    ]

    const svg = renderScene(make_scene({ wires }), { prefix: 'w' })
    expect(svg).toContain('is-dotted')
    expect(svg).toContain('id="w-dot-accent"')
    expect(svg).toContain('marker-end="url(#w-dot-accent)"')
    expect(svg).toContain('class="lf-wire-mid is-dot" cx="100" cy="80"')
    expect(svg).toContain(
      'class="lf-wire-mid is-chevron" transform="translate(120 150) rotate(90)"',
    )
    expect(LINEFORM_CSS).toContain('.lf-wire.is-dotted .lf-draw')
    expect(LINEFORM_CSS).toContain('stroke-dasharray: 2 4')
  })

  test('renders chrome=window, fill=lines, mono, radius=pill|sharp, and divider', () => {
    const scene = make_scene({
      groups: [
        make_part({
          key: 'win-grp',
          scopedId: 'win-grp',
          isGroup: true,
          label: 'Workspace',
          chrome: 'window',
          fill: 'lines',
          shadow: 'dots',
          rect: { x: 20, y: 20, w: 200, h: 140 },
        }),
      ],
      parts: [
        make_part({
          key: 'pill-mono',
          scopedId: 'pill-mono',
          label: 'UTC+0',
          sub: 'London',
          mono: true,
          radius: 'pill',
          divider: true,
          rect: { x: 250, y: 30, w: 120, h: 48 },
        }),
        make_part({
          key: 'sharp-lines',
          scopedId: 'sharp-lines',
          label: 'App',
          chrome: 'window',
          fill: 'lines',
          radius: 'sharp',
          rect: { x: 250, y: 110, w: 150, h: 100 },
        }),
      ],
    })

    const svg = renderScene(scene, { prefix: 'p' })
    expect(svg).toContain('class="lf-chrome-bar"')
    expect(svg).toContain('class="lf-chrome-dot"')
    expect(svg).toContain('class="lf-chrome-sep"')
    expect(svg).toContain('class="lf-fill-lines"')
    expect(svg).toContain('class="lf-skeleton-line"')
    expect(svg).toContain('is-mono')
    expect(svg).toContain('rx="24"')
    expect(svg).toContain('rx="0"')
    expect(svg).toContain('class="lf-part-divider"')
  })

  test('compile() and render() forward icons and art through the full pipeline', () => {
    const source = `
@grid iso dashed
@symbol bolt path="M13 2L3 14h9l-1 8 10-12h-9l1-8z" view_box="0 0 24 24"

row gap=2 {
  svc: box "Compute" icon="bolt" mono divider sub="v2" radius=pill shadow=dots
  ui: box "Preview" chrome=window art="card"
}
`
    const result = compile(source, {
      art: {
        card: '<svg viewBox="0 0 40 20"><rect width="40" height="20" /></svg>',
      },
    })
    expect(result.ok).toBe(true)
    expect(result.svg).toContain('lf-paper is-iso-grid is-dashed')
    expect(result.svg).toContain('class="lf-symbol-path"')
    expect(result.svg).toContain('class="lf-art"')
    expect(result.svg).toContain('class="lf-part-divider"')
    expect(result.svg).toContain('class="lf-shadow is-dots"')

    const directSvg = render(source, {
      icons: { bolt: '<circle cx="12" cy="12" r="8" />' },
    })
    expect(directSvg).toContain('<circle cx="12" cy="12" r="8" />')
  })

  test('compiles full calibrated axis + upright xz/yz isometric scenes end-to-end', () => {
    const axisDsl = `
manual {
  utc: axis at=[1, 6] from=0 to=24 step=6 unit="UTC" arrow=end length=16
  tokyo: box "Tokyo" sub="09:00" above=utc#00 gap=2 divider mono
  london: box "London" sub="12:00" below=utc#12 gap=2 radius=pill
  tokyo -> utc#00 style=dotted end=dot
  london -> utc#12 style=line mid=chevron end=dot
}
`
    const axisRes = compile(axisDsl)
    expect(axisRes.ok).toBe(true)
    expect(axisRes.svg).toContain('class="lf-axis-line lf-draw"')
    expect(axisRes.svg).toContain('>UTC</text>')
    expect(axisRes.svg).toContain('is-dotted')
    expect(axisRes.svg).toContain('class="lf-wire-mid is-chevron"')
    expect(axisRes.svg).toContain('marker-end="url(#lf-dot)"')
    expect(axisRes.svg).not.toContain('lf-port-pin')

    const isoDsl = `
@projection iso
@grid iso dashed

manual {
  ped: box "API" at=[2, 2] size=[3, 3] depth=1.5 wall=dots icon="api" shadow=dots
  clock: box "Clock" at=[7, 2] size=[3, 3] depth=2 wall=layered radius=sharp
  wall_l: plate "Editor" at=[2, 7] size=[6, 4] plane=xz chrome=window art="ed"
  wall_r: plate "Preview" at=[9, 7] size=[6, 4] plane=yz depth=0.4 chrome=window fill=lines
}
`
    const isoRes = compile(isoDsl, {
      icons: { api: '<circle cx="12" cy="12" r="8" />' },
      art: { ed: '<rect x="2" y="2" width="20" height="20" />' },
    })
    expect(isoRes.ok).toBe(true)
    expect(isoRes.svg).toContain('lf-paper is-iso-grid is-dashed')
    expect(isoRes.svg).toContain('class="lf-wall-dots"')
    expect(isoRes.svg).toContain('class="lf-slab-layer-line"')
    expect(isoRes.svg).toContain('class="lf-icon"')
    expect(isoRes.svg).toContain('class="lf-art"')
    expect(isoRes.svg).toContain('class="lf-chrome-dot"')
    expect(isoRes.svg).toContain('class="lf-skeleton-line"')
    expect(isoRes.svg).toContain('class="lf-shadow is-dots"')
  })
})
