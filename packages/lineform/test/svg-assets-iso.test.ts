import { describe, expect, test } from 'bun:test'

import { compile, render } from '#src/compile'
import type {
  AssetResolver,
  LineformAnalysis,
  LineformScene,
  PlannedPart,
  PlannedWire,
} from '#src/ir'
import {
  ICON_GAP,
  LINEFORM_CSS,
  computeIconSlot,
  isoPartLiftPx,
  parsePlaneTransform,
  renderScene,
} from '#src/svg'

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

function extract_attr(snippet: string, attr: string): number {
  const re = new RegExp(`\\b${attr}="([+-]?\\d*\\.?\\d+)"`)
  const m = re.exec(snippet)
  if (!m) throw new Error(`Missing attribute ${attr} in: ${snippet}`)
  return Number(m[1])
}

describe('Zero-bundle pluggable icons, art & non-overlapping icon+label layout', () => {
  test('resolves static map, callback resolver, art->icons fallback, and @symbol fallback without stray squares', () => {
    const icons: AssetResolver = {
      aws: '<svg viewBox="0 0 32 32"><path d="M4 16h24" /></svg>',
      clock: {
        viewBox: '0 0 24 24',
        body: '<circle cx="12" cy="12" r="9" />',
      },
      empty: '<svg viewBox="0 0 24 24" />',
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
        cpu: {
          name: 'cpu',
          path: 'M9 3v2m6-2v2M9 19v2m6-2v2M3 9h2m-2 6h2m14-6h2m-2 6h2M7 7h10v10H7Z',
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
        make_part({
          key: 'f',
          scopedId: 'f',
          rect: { x: 300, y: 140, w: 100, h: 48 },
          label: 'EmptyIcon',
          icon: 'empty',
        }),
        make_part({
          key: 'g',
          scopedId: 'g',
          rect: { x: 40, y: 230, w: 140, h: 52 },
          label: 'Kernel Core',
          icon: 'cpu',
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

    // Unresolved and empty icons emit zero icon SVG markup (no mystery square)
    const missingBlock = svg.slice(
      svg.indexOf('data-lf-id="e"'),
      svg.indexOf('data-lf-id="f"'),
    )
    expect(missingBlock).toContain('>Missing</text>')
    expect(missingBlock).not.toContain('lf-icon')
    expect(missingBlock).not.toContain('lf-art')

    const emptyBlock = svg.slice(
      svg.indexOf('data-lf-id="f"'),
      svg.indexOf('data-lf-id="g"'),
    )
    expect(emptyBlock).toContain('>EmptyIcon</text>')
    expect(emptyBlock).not.toContain('lf-icon')

    // @symbol paths use stroke rendering so open pin paths (cpu/clock) never collapse to solid squares
    expect(LINEFORM_CSS).toContain('.lf-symbol-path {')
    expect(LINEFORM_CSS).toMatch(/\.lf-symbol-path\s*\{[^}]*fill:\s*none/)
    expect(LINEFORM_CSS).toMatch(
      /\.lf-symbol-path\s*\{[^}]*stroke:\s*currentColor/,
    )
  })

  test('places icon cleanly to the left of label with text-anchor="start" and zero overlap in 2D and iso planes', () => {
    const xyPlane = 'translate(200 100) matrix(0.866 0.5 -0.866 0.5 0 0)'
    const part2d = make_part({
      key: 'edge',
      scopedId: 'edge',
      rect: { x: 40, y: 40, w: 140, h: 64 },
      label: 'Edge Workers',
      icon: 'edge',
    })
    const partIso = make_part({
      key: 'vclock',
      scopedId: 'vclock',
      rect: { x: 40, y: 40, w: 140, h: 64 },
      plane: xyPlane,
      lift: 40,
      wall: 'layered',
      label: 'Virtual Clock',
      icon: 'clock',
    })
    const iconOnly = make_part({
      key: 'only',
      scopedId: 'only',
      rect: { x: 220, y: 40, w: 60, h: 60 },
      icon: 'edge',
    })

    const svg = renderScene(
      make_scene({ parts: [part2d, partIso, iconOnly] }),
      {
        icons: {
          edge: '<path d="M2 12h20" />',
          clock: '<circle cx="12" cy="12" r="9" />',
        },
      },
    )

    for (const id of ['edge', 'vclock']) {
      const startIdx = svg.indexOf(`data-lf-id="${id}"`)
      const endIdx = svg.indexOf('</g>', svg.indexOf('</text>', startIdx))
      const chunk = svg.slice(startIdx, endIdx)
      const iconMatch = /<svg class="lf-icon"[^>]*>/.exec(chunk)
      const textMatch = /<text[^>]*class="lf-label"[^>]*>/.exec(chunk)
      expect(iconMatch).not.toBeNull()
      expect(textMatch).not.toBeNull()
      const iconX = extract_attr(iconMatch![0], 'x')
      const iconW = extract_attr(iconMatch![0], 'width')
      const textX = extract_attr(textMatch![0], 'x')
      expect(textMatch![0]).toContain('text-anchor="start"')
      expect(textMatch![0]).not.toContain('is-center')
      expect(textX).toBeGreaterThanOrEqual(iconX + iconW + ICON_GAP - 0.05)
    }

    // Icon-only part centers icon cleanly inside the box
    const onlySlot = computeIconSlot(iconOnly, false, false)
    const boxCenterX = iconOnly.rect.x + iconOnly.rect.w / 2
    const boxCenterY = iconOnly.rect.y + iconOnly.rect.h / 2
    expect(onlySlot.iconRect.x + onlySlot.iconRect.w / 2).toBeCloseTo(
      boxCenterX,
      2,
    )
    expect(onlySlot.iconRect.y + onlySlot.iconRect.h / 2).toBeCloseTo(
      boxCenterY,
      2,
    )
    expect(onlySlot.textRect).toBeUndefined()

    // Card with icon + label + divider + sub centers top [icon] label pair and centers sub below divider
    const card = make_part({
      key: 'tz',
      scopedId: 'tz',
      rect: { x: 20, y: 20, w: 120, h: 64 },
      label: '09:00',
      sub: 'Tokyo · Ohayo',
      divider: true,
      icon: 'clock',
    })
    const cardSvg = renderScene(make_scene({ parts: [card] }), {
      icons: { clock: '<circle cx="12" cy="12" r="9" />' },
    })
    const cardIcon = /<svg class="lf-icon"[^>]*>/.exec(cardSvg)
    const cardLabel = /<text[^>]*class="lf-label"[^>]*>/.exec(cardSvg)
    const cardNote = /<text[^>]*class="lf-note[^"]*"[^>]*>/.exec(cardSvg)
    expect(cardIcon).not.toBeNull()
    expect(cardLabel).not.toBeNull()
    expect(cardNote).not.toBeNull()
    expect(extract_attr(cardLabel![0], 'x')).toBeGreaterThanOrEqual(
      extract_attr(cardIcon![0], 'x') +
        extract_attr(cardIcon![0], 'width') +
        ICON_GAP -
        0.05,
    )
    expect(cardNote![0]).toContain('is-center')
    expect(extract_attr(cardNote![0], 'x')).toBeCloseTo(80, 1)
    expect(extract_attr(cardNote![0], 'y')).toBeGreaterThan(
      extract_attr(cardIcon![0], 'y') +
        extract_attr(cardIcon![0], 'height'),
    )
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
          lift: 30,
          wall: 'dots',
          icon: 'chip',
        }),
        make_part({
          key: 'screen-l',
          scopedId: 'screen-l',
          plane: xzPlane,
          planeOrientation: 'xz',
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
    expect(xyBlock).toContain('transform="translate(0 -30)"')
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

describe('2.5D isometric walls, tangent-continuous xz/yz corners, lift volumes & grids', () => {
  test('computes G1 tangent-continuous rounded extrusions on upright xz and yz planes with zero sharp corner spikes', () => {
    const xzPlane = 'translate(100 120) matrix(0.866 0.5 0 1 0 0)'
    const yzPlane = 'translate(260 180) matrix(0.866 -0.5 0 1 0 0)'
    const rect = { x: 0, y: 0, w: 100, h: 70 }

    const scene = make_scene({
      iso: true,
      parts: [
        make_part({
          key: 'upright-xz',
          scopedId: 'upright-xz',
          shape: 'plate',
          rect,
          plane: xzPlane,
          planeOrientation: 'xz',
          depth: 0.5,
          radius: 8,
        }),
        make_part({
          key: 'upright-yz',
          scopedId: 'upright-yz',
          shape: 'plate',
          rect,
          plane: yzPlane,
          planeOrientation: 'yz',
          depth: 0.5,
          radius: 8,
        }),
      ],
    })

    const svg = renderScene(scene, { prefix: 'up' })
    const xzChunk = svg.slice(
      svg.indexOf('data-lf-id="upright-xz"'),
      svg.indexOf('data-lf-id="upright-yz"'),
    )
    const yzChunk = svg.slice(svg.indexOf('data-lf-id="upright-yz"'))

    // Rounded upright walls use quadratic arc curves (Q) rather than sharp unrounded quads
    const xzEdge = /class="lf-slab-edge" d="([^"]+)"/.exec(xzChunk)
    const yzEdge = /class="lf-slab-edge" d="([^"]+)"/.exec(yzChunk)
    expect(xzEdge).not.toBeNull()
    expect(yzEdge).not.toBeNull()
    expect(xzEdge![1]).toContain(' Q ')
    expect(yzEdge![1]).toContain(' Q ')

    // Tangent start point must lie inset on the rounded corner arc, NOT at the sharp (0,0) / (w,0) corner
    const projXz = parsePlaneTransform(xzPlane)
    const sharpXzTl = projXz(0, 0)
    const expectedXzStart = projXz(
      8 - 8 * Math.SQRT1_2,
      8 - 8 * Math.SQRT1_2,
    )
    const xzStartMatch = /^M ([+-]?\d*\.?\d+) ([+-]?\d*\.?\d+)/.exec(
      xzEdge![1]!,
    )
    expect(Number(xzStartMatch![1])).toBeCloseTo(expectedXzStart[0], 1)
    expect(Number(xzStartMatch![2])).toBeCloseTo(expectedXzStart[1], 1)
    expect(
      Math.hypot(
        Number(xzStartMatch![1]) - sharpXzTl[0],
        Number(xzStartMatch![2]) - sharpXzTl[1],
      ),
    ).toBeGreaterThan(2)

    const projYz = parsePlaneTransform(yzPlane)
    const sharpYzTr = projYz(rect.w, 0)
    const expectedYzStart = projYz(
      rect.w - 8 + 8 * Math.SQRT1_2,
      8 - 8 * Math.SQRT1_2,
    )
    const yzStartMatch = /^M ([+-]?\d*\.?\d+) ([+-]?\d*\.?\d+)/.exec(
      yzEdge![1]!,
    )
    expect(Number(yzStartMatch![1])).toBeCloseTo(expectedYzStart[0], 1)
    expect(Number(yzStartMatch![2])).toBeCloseTo(expectedYzStart[1], 1)
    expect(
      Math.hypot(
        Number(yzStartMatch![1]) - sharpYzTr[0],
        Number(yzStartMatch![2]) - sharpYzTr[1],
      ),
    ).toBeGreaterThan(2)
  })

  test('renders isometric-matrix-projected wall=dots (xz & yz transforms), wall=solid, wall=layered, and upward lift volumes', () => {
    const plane = 'translate(220 90) matrix(0.866 0.5 -0.866 0.5 0 0)'
    const liftedPart = make_part({
      key: 'dots-pedestal',
      scopedId: 'dots-pedestal',
      plane,
      lift: 32,
      wall: 'dots',
    })
    const scene = make_scene({
      iso: true,
      parts: [
        make_part({
          key: 'solid-cube',
          scopedId: 'solid-cube',
          plane,
          lift: 40,
          wall: 'solid',
          radius: 'sharp',
        }),
        liftedPart,
        make_part({
          key: 'layered-stack',
          scopedId: 'layered-stack',
          plane,
          lift: 50,
          wall: 'layered',
        }),
        make_part({
          key: 'down-plate',
          scopedId: 'down-plate',
          shape: 'plate',
          plane,
          drop: 10,
        }),
      ],
    })

    expect(isoPartLiftPx(liftedPart)).toBe(32)
    expect(isoPartLiftPx(scene.parts[3]!)).toBe(0)

    const svg = renderScene(scene, { prefix: 'iso' })
    expect(svg).toContain('id="iso-dots"')
    expect(svg).toContain('class="lf-slab-wall is-wall-left"')
    expect(svg).toContain('class="lf-slab-wall is-wall-right"')
    expect(svg).toContain('class="lf-slab-crease"')
    expect(svg).toContain('class="lf-wall-dots is-wall-left"')
    expect(svg).toContain('class="lf-wall-dots is-wall-right"')
    expect(svg).toContain('fill="url(#iso-dots)"')
    expect(svg).toContain('class="lf-slab-layer-line"')
    expect(svg).toContain('rx="0"')

    // Verify true isometric xz (+0.5) and yz (-0.5) wall transforms + clipPaths on wall=dots
    const dotsChunk = svg.slice(
      svg.indexOf('data-lf-id="dots-pedestal"'),
      svg.indexOf('data-lf-id="layered-stack"'),
    )
    expect(dotsChunk).toContain('matrix(0.866 0.5 0 1 0 0)')
    expect(dotsChunk).toContain('matrix(0.866 -0.5 0 1 0 0)')
    expect(dotsChunk).toContain('clip-path="url(#iso-dots-pedestal-xy-wl)"')
    expect(dotsChunk).toContain('clip-path="url(#iso-dots-pedestal-xy-wr)"')
    expect(dotsChunk).toContain('transform="translate(0 -32)"')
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

  test('emits zero chrome or shadow CSS rules in LINEFORM_CSS', () => {
    expect(LINEFORM_CSS).not.toContain('lf-chrome-')
    expect(LINEFORM_CSS).not.toContain('lf-shadow')
  })
})

describe('Pass-under wire layer ordering', () => {
  test('emits wire.passUnder wires in <g class="lf-wires-under"> strictly before <g class="lf-parts">', () => {
    const wires: PlannedWire[] = [
      {
        id: 'pass1',
        points: [
          [80, 40],
          [80, 200],
          [220, 200],
        ],
        d: 'M 80 40 V 200 H 220',
        style: 'line',
        arrow: 'end',
        ends: ['top', 'bot'],
        passUnder: true,
        accent: false,
      },
      {
        id: 'normal1',
        points: [
          [160, 72],
          [220, 72],
        ],
        d: 'M 160 72 H 220',
        style: 'line',
        arrow: 'end',
        ends: ['top', 'mid'],
        accent: true,
      },
    ]

    const scene = make_scene({
      parts: [
        make_part({ key: 'top', scopedId: 'top', label: 'Layout' }),
        make_part({
          key: 'mid',
          scopedId: 'mid',
          rect: { x: 40, y: 120, w: 180, h: 40 },
          label: 'Wire Router',
        }),
        make_part({
          key: 'bot',
          scopedId: 'bot',
          rect: { x: 220, y: 180, w: 120, h: 48 },
          label: 'Buffer Upload',
        }),
      ],
      wires,
    })

    const svg = renderScene(scene, { prefix: 'pu' })
    const underIdx = svg.indexOf('<g class="lf-wires-under">')
    const passWireIdx = svg.indexOf('data-lf-wire="pass1"')
    const partsIdx = svg.indexOf('<g class="lf-parts">')
    const routerIdx = svg.indexOf('data-lf-id="mid"')

    expect(underIdx).toBeGreaterThan(-1)
    expect(passWireIdx).toBeGreaterThan(underIdx)
    expect(partsIdx).toBeGreaterThan(passWireIdx)
    expect(routerIdx).toBeGreaterThan(partsIdx)
    expect(svg).toContain('is-pass-under')
    // Pass-under wire is emitted exactly once
    expect(svg.split('data-lf-wire="pass1"').length - 1).toBe(1)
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

    // Dotted and dashed wires omit pathLength="1" so pixel stroke-dasharray renders dashes/dots instead of solid strokes
    const dottedChunk = svg.slice(
      svg.indexOf('data-lf-wire="w1"'),
      svg.indexOf('data-lf-wire="w2"'),
    )
    const solidChunk = svg.slice(svg.indexOf('data-lf-wire="w2"'))
    expect(dottedChunk).not.toContain('pathLength="1"')
    expect(solidChunk).toContain('pathLength="1"')

    const dashedSvg = renderScene(
      make_scene({
        wires: [
          {
            id: 'wd',
            points: [
              [20, 40],
              [140, 40],
            ],
            d: 'M 20 40 L 140 40',
            style: 'dashed',
            arrow: 'end',
            ends: ['a', 'b'],
            accent: false,
          },
        ],
      }),
    )
    expect(dashedSvg).toContain('is-dashed')
    expect(dashedSvg).not.toContain('pathLength="1"')

    // Armed-before-live hides dashed/dotted wires (including markers) until .is-live attaches
    expect(LINEFORM_CSS).toContain(
      '.lf-svg.is-armed:not(.is-live) .lf-wire:is(.is-dashed, .is-dotted) {\n  opacity: 0;\n}',
    )
    expect(LINEFORM_CSS).toContain(
      '.is-live :is(.lf-mark.is-orbit .lf-draw, .lf-wire.is-dashed .lf-draw, .lf-wire.is-dotted .lf-draw) {\n  opacity: 1;\n}',
    )
  })

  test('renders label part subtitles (.lf-note) and paints same-floor iso wires behind raised 3D blocks', () => {
    const xyPlane = 'translate(220 90) matrix(0.866 0.5 -0.866 0.5 0 0)'
    const labelSvg = renderScene(
      make_scene({
        parts: [
          make_part({
            key: 'cap',
            scopedId: 'cap',
            shape: 'label',
            label: 'Direct Manipulation',
            sub: 'Drag, pan & inspect',
            align: 'center',
            rect: { x: 40, y: 40, w: 160, h: 30 },
          }),
        ],
      }),
    )
    expect(labelSvg).toContain('class="lf-lane is-center lf-halo"')
    expect(labelSvg).toContain('>Direct Manipulation</text>')
    expect(labelSvg).toContain('class="lf-note is-center lf-halo"')
    expect(labelSvg).toContain('>Drag, pan &amp; inspect</text>')

    const isoSvg = renderScene(
      make_scene({
        iso: true,
        parts: [
          make_part({
            key: 'cubeA',
            scopedId: 'cubeA',
            plane: xyPlane,
            z: 0,
            lift: 40,
            wall: 'solid',
          }),
          make_part({
            key: 'cubeB',
            scopedId: 'cubeB',
            plane: xyPlane,
            z: 0,
            lift: 36,
            wall: 'dots',
          }),
          make_part({
            key: 'upper',
            scopedId: 'upper',
            shape: 'plate',
            plane: xyPlane,
            z: 4,
            drop: 10,
          }),
        ],
        wires: [
          {
            id: 'floorW',
            points: [
              [100, 120],
              [180, 160],
            ],
            d: 'M 100 120 L 180 160',
            style: 'line',
            arrow: 'end',
            ends: ['cubeA', 'cubeB'],
            accent: false,
          },
          {
            id: 'dropW',
            points: [
              [180, 60],
              [180, 124],
            ],
            d: 'M 180 60 L 180 124',
            style: 'dotted',
            arrow: 'end',
            ends: ['upper', 'cubeB'],
            accent: false,
          },
        ],
      }),
    )
    const floorIdx = isoSvg.indexOf('data-lf-wire="floorW"')
    const cubeAIdx = isoSvg.indexOf('data-lf-id="cubeA"')
    const upperIdx = isoSvg.indexOf('data-lf-id="upper"')
    const dropIdx = isoSvg.indexOf('data-lf-wire="dropW"')
    expect(floorIdx).toBeGreaterThan(-1)
    expect(floorIdx).toBeLessThan(cubeAIdx)
    expect(dropIdx).toBeGreaterThan(upperIdx)
  })

  test('renders fill=lines, mono, radius=pill|sharp, and divider cleanly without chrome or shadow', () => {
    const scene = make_scene({
      groups: [
        make_part({
          key: 'win-grp',
          scopedId: 'win-grp',
          isGroup: true,
          label: 'Workspace',
          fill: 'lines',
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
          fill: 'lines',
          radius: 'sharp',
          rect: { x: 250, y: 110, w: 150, h: 100 },
        }),
      ],
    })

    const svg = renderScene(scene, { prefix: 'p' })
    expect(svg).not.toContain('lf-chrome-')
    expect(svg).not.toContain('lf-shadow')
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
  svc: box "Compute" icon="bolt" mono divider sub="v2" radius=pill
  ui: box "Preview" art="card"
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
    expect(result.svg).not.toContain('lf-shadow')
    expect(result.svg).not.toContain('lf-chrome-')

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
  ped: box "API" at=[2, 2] size=[3, 3] depth=1.5 wall=dots icon="api"
  clock: box "Clock" at=[7, 2] size=[3, 3] depth=2 wall=layered radius=sharp
  wall_l: plate "Editor" at=[2, 7] size=[6, 4] plane=xz art="ed"
  wall_r: plate "Preview" at=[9, 7] size=[6, 4] plane=yz depth=0.4 fill=lines
}
`
    const isoRes = compile(isoDsl, {
      icons: { api: '<circle cx="12" cy="12" r="8" />' },
      art: { ed: '<rect x="2" y="2" width="20" height="20" />' },
    })
    expect(isoRes.ok).toBe(true)
    expect(isoRes.svg).toContain('lf-paper is-iso-grid is-dashed')
    expect(isoRes.svg).toContain('class="lf-wall-dots is-wall-left"')
    expect(isoRes.svg).toContain('class="lf-wall-dots is-wall-right"')
    expect(isoRes.svg).toContain('class="lf-slab-layer-line"')
    expect(isoRes.svg).toContain('class="lf-icon"')
    expect(isoRes.svg).toContain('class="lf-art"')
    expect(isoRes.svg).toContain('class="lf-skeleton-line"')
  })
})
