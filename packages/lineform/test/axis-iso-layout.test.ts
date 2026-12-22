import { describe, expect, test } from 'bun:test'

import { analyzeLineform } from '../src/analyze'
import { parseLineform } from '../src/dsl'
import { layoutLineform } from '../src/layout'
import {
  COS,
  SIN,
  UNIT,
  auditSceneCollisions,
  isoPoint,
  isoScreenRectFromPlane,
} from '../src/route'

function buildScene(source: string) {
  const parsed = parseLineform(source)
  expect(parsed.diagnostics.filter((d) => d.severity === 'error')).toEqual(
    [],
  )
  const analyzed = analyzeLineform(parsed.spec)
  expect(
    analyzed.diagnostics.filter((d) => d.severity === 'error'),
  ).toEqual([])
  return layoutLineform(analyzed)
}

describe('calibrated 1D axis layout and semantic #tick/#stop anchors', () => {
  test('lays out numeric lr axis with ticks, unit, arrow inset, and exact #key interpolation', () => {
    const scene = buildScene(`
      manual {
        utc: axis from=0 to=24 step=4 unit="UTC" arrow=end length=16
        tokyo: box "09:00" sub="Tokyo" divider icon="clock" above=utc#00 gap=2
        london: box "09:00" sub="London" divider icon="clock" above=utc#08 gap=2
        sf: box "09:00" sub="San Francisco" divider icon="clock" above=utc#17 gap=2
        tokyo --> utc#00 style=dotted end=dot
        london --> utc#08 style=dotted end=dot
        sf --> utc#17 style=dotted end=dot
      }
    `)

    const axisPart = scene.parts.find((p) => p.scopedId === 'utc')
    expect(axisPart?.axis).toBeDefined()
    const axis = axisPart!.axis!
    expect(axis.dir).toBe('lr')
    expect(axis.arrow).toBe('end')
    expect(axis.unit).toBe('UTC')
    expect(axis.ticks.map((t) => t.key)).toEqual([
      '0',
      '4',
      '8',
      '12',
      '16',
      '20',
      '24',
    ])

    // Last tick is inset from the end arrowhead tip
    const tick0 = axis.ticks[0]!
    const tick8 = axis.ticks[2]!
    const tick24 = axis.ticks.at(-1)!
    expect(tick24.at[0]).toBeLessThan(axis.end[0])

    // Wire endpoints land on exact rail tick & interpolated 17/24 positions
    const w0 = scene.wires.find((w) => w.ends[0] === 'tokyo')!
    const w8 = scene.wires.find((w) => w.ends[0] === 'london')!
    const w17 = scene.wires.find((w) => w.ends[0] === 'sf')!
    expect(w0.style).toBe('dotted')
    expect(w0.end).toBe('dot')

    const end0 = w0.points.at(-1)!
    const end8 = w8.points.at(-1)!
    const end17 = w17.points.at(-1)!
    expect(end0[0]).toBeCloseTo(tick0.at[0], 1)
    expect(end0[1]).toBeCloseTo(tick0.at[1], 1)
    expect(end8[0]).toBeCloseTo(tick8.at[0], 1)
    expect(end8[1]).toBeCloseTo(tick8.at[1], 1)

    const expected17X =
      tick0.at[0] + (17 / 24) * (tick24.at[0] - tick0.at[0])
    expect(end17[0]).toBeCloseTo(expected17X, 1)
    expect(end17[1]).toBeCloseTo(tick0.at[1], 1)

    // Anchored boxes are centered directly above their exact tick X
    const london = scene.parts.find((p) => p.scopedId === 'london')!
    expect(london.rect.x + london.rect.w / 2).toBeCloseTo(tick8.at[0], 1)
    const sf = scene.parts.find((p) => p.scopedId === 'sf')!
    expect(sf.rect.x + sf.rect.w / 2).toBeCloseTo(expected17X, 1)

    // Zero collisions in the unified collision auditor
    const audit = auditSceneCollisions(
      scene.wires,
      scene.parts,
      scene.groups,
    )
    expect(audit.totalSeverity).toBe(0)
  })

  test('resolves wrapped explicit ticks and interpolates between bracketing ticks', () => {
    const scene = buildScene(`
      manual {
        ruler: axis ticks=[20, 0, 4, 8, 12, 16, 20, 24] labels=["20", "00", "04", "08", "12", "16", "20", "24"] length=16
        a: box "00 UTC" above=ruler#00 gap=2
        b: box "17 UTC" above=ruler#17 gap=2
        a --> ruler#00 style=dotted end=dot
        b --> ruler#17 style=dotted end=dot
      }
    `)

    const ruler = scene.parts.find((p) => p.scopedId === 'ruler')!
    const { ticks } = ruler.axis!
    expect(ticks).toHaveLength(8)

    const wireA = scene.wires.find((w) => w.ends[0] === 'a')!
    const wireB = scene.wires.find((w) => w.ends[0] === 'b')!
    // #00 resolves to index 1 (value 0)
    expect(wireA.points.at(-1)![0]).toBeCloseTo(ticks[1]!.at[0], 1)
    // #17 interpolates 1/4 of the way from index 5 (16) to index 6 (20)
    const expected17 =
      ticks[5]!.at[0] + 0.25 * (ticks[6]!.at[0] - ticks[5]!.at[0])
    expect(wireB.points.at(-1)![0]).toBeCloseTo(expected17, 1)

    const audit = auditSceneCollisions(
      scene.wires,
      scene.parts,
      scene.groups,
    )
    expect(audit.totalSeverity).toBe(0)
  })

  test('lays out discrete stops axis and resolves #slug and #index anchors cleanly', () => {
    const scene = buildScene(`
      manual {
        scale: axis stops=["Visual", "DSL", "Code"] arrow=both length=18
        c1: box "Canvas" chrome=window fill=lines shadow=dots below=scale#visual gap=2
        c2: box "Lineform" chrome=window below=scale#dsl gap=2
        c3: box "SDK" chrome=window below=scale#2 gap=2
        scale#visual --> c1 style=dotted start=dot arrow=none
        scale#dsl --> c2 style=dotted start=dot arrow=none
        scale#code --> c3 style=dotted start=dot arrow=none
      }
    `)

    const scale = scene.parts.find((p) => p.scopedId === 'scale')!
    expect(scale.axis?.discrete).toBe(true)
    expect(scale.axis?.ticks.map((t) => t.key)).toEqual([
      'visual',
      'dsl',
      'code',
    ])
    expect(scale.axis!.ticks[0]!.along).toBeCloseTo(1 / 6, 2)
    expect(scale.axis!.ticks[1]!.along).toBeCloseTo(0.5, 2)
    expect(scale.axis!.ticks[2]!.along).toBeCloseTo(5 / 6, 2)

    const c2 = scene.parts.find((p) => p.scopedId === 'c2')!
    expect(c2.rect.x + c2.rect.w / 2).toBeCloseTo(
      scale.axis!.ticks[1]!.at[0],
      1,
    )
    const w2 = scene.wires.find((w) => w.ends[1] === 'c2')!
    expect(w2.start).toBe('dot')
    expect(w2.points[0]![0]).toBeCloseTo(scale.axis!.ticks[1]!.at[0], 1)

    const audit = auditSceneCollisions(
      scene.wires,
      scene.parts,
      scene.groups,
    )
    expect(audit.totalSeverity).toBe(0)
  })

  test('supports vertical dir=tb axis with right_of/left_of anchors and note/dim targets', () => {
    const scene = buildScene(`
      manual {
        latency: axis dir=tb from=0 to=100 step=25 unit="ms" length=12
        p50: box "p50" right_of=latency#50 gap=2
        p50 --> latency#50 style=dotted end=dot
        note latency#25 "Target SLA" side=w
      }
    `)

    const axis = scene.parts.find((p) => p.scopedId === 'latency')!.axis!
    expect(axis.dir).toBe('tb')
    expect(axis.start[0]).toBeCloseTo(axis.end[0], 3)
    expect(axis.end[1]).toBeGreaterThan(axis.start[1])

    const tick50 = axis.ticks[2]!
    const p50 = scene.parts.find((p) => p.scopedId === 'p50')!
    expect(p50.rect.y + p50.rect.h / 2).toBeCloseTo(tick50.at[1], 1)
    expect(scene.notes[0]!.target[1]).toBeCloseTo(axis.ticks[1]!.at[1], 1)

    const audit = auditSceneCollisions(
      scene.wires,
      scene.parts,
      scene.groups,
    )
    expect(audit.totalSeverity).toBe(0)
  })

  test('routes full 2D timezone delivery ruler with top pill fan-out and 0 collisions', () => {
    const scene = buildScene(`
      manual {
        utc: axis from=0 to=24 step=4 unit="UTC" arrow=end length=18
        tokyo: box "09:00" sub="Tokyo" divider icon="clock" above=utc#00 gap=2
        london: box "09:00" sub="London" divider icon="clock" above=utc#08 gap=2
        sf: box "09:00" sub="San Francisco" divider icon="clock" above=utc#17 gap=2
        rule: box ".timeWindow('09:00')" mono radius=pill above=london gap=2.5
        rule --> tokyo style=dotted
        rule --> london style=dotted
        rule --> sf style=dotted
        tokyo --> utc#00 style=dotted end=dot
        london --> utc#08 style=dotted end=dot
        sf --> utc#17 style=dotted end=dot
      }
    `)

    expect(scene.wires).toHaveLength(6)
    const audit = auditSceneCollisions(
      scene.wires,
      scene.parts,
      scene.groups,
    )
    expect(audit.totalSeverity).toBe(0)
  })
})

describe('vertical isometric planes (xz/yz), custom depth, shadow bounds & metadata', () => {
  test('computes L->R upright affine transforms for xz and yz and includes bounds with zero clipping', () => {
    const scene = buildScene(`
      @grid iso dashed
      @symbol clock path="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z"

      manual {
        floor: plate "Runtime Floor" at=[0, 0] size=[10, 8] z=0 shadow=dots
        left_screen: plate "Editor" plane=xz at=[0, 8] size=[6, 4] z=0 depth=0.4 chrome=window fill=lines
        right_screen: plate "Preview" plane=yz at=[10, 8] size=[6, 4] z=0 depth=0.4 chrome=window
        cube: box "Core" at=[4, 3] size=[3, 3] z=1 depth=3 wall=layered icon="clock"
        floor --> left_screen
        cube --> right_screen mid=dot
      }
    `)

    expect(scene.iso).toBe(true)
    expect(scene.grid).toEqual({ mode: 'iso', dashed: true })
    expect(scene.symbols?.clock?.path).toContain('M12 2')

    const left = scene.parts.find((p) => p.scopedId === 'left_screen')!
    const right = scene.parts.find((p) => p.scopedId === 'right_screen')!
    const cube = scene.parts.find((p) => p.scopedId === 'cube')!

    expect(left.planeOrientation).toBe('xz')
    expect(left.drop).toBeUndefined()
    expect(left.depth).toBe(0.4)
    expect(left.chrome).toBe('window')
    expect(left.plane).toContain(
      `matrix(${Math.round(COS * 1000) / 1000} ${Math.round(SIN * 1000) / 1000} 0 1 0 0)`,
    )

    expect(right.planeOrientation).toBe('yz')
    expect(right.drop).toBeUndefined()
    expect(right.depth).toBe(0.4)
    expect(right.plane).toContain(
      `matrix(${Math.round(COS * 1000) / 1000} ${Math.round(-SIN * 1000) / 1000} 0 1 0 0)`,
    )

    // Custom depth sets drop = depth * UNIT on xy box
    expect(cube.drop).toBe(3 * UNIT)
    expect(cube.depth).toBe(3)
    expect(cube.wall).toBe('layered')
    expect(cube.icon).toBe('clock')

    // Every isometric part's screen bounding box sits cleanly inside the canvas
    for (const part of scene.parts) {
      const rect = isoScreenRectFromPlane(part)!
      expect(rect.x).toBeGreaterThanOrEqual(0)
      expect(rect.y).toBeGreaterThanOrEqual(0)
      expect(rect.x + rect.w).toBeLessThanOrEqual(scene.width)
      expect(rect.y + rect.h).toBeLessThanOrEqual(scene.height)
    }

    // Upright wires have finite coordinates and computed midAt/midAngle
    const midWire = scene.wires.find((w) => w.mid === 'dot')!
    expect(midWire.midAt).toBeDefined()
    expect(Number.isFinite(midWire.midAt![0])).toBe(true)
    expect(Number.isFinite(midWire.midAt![1])).toBe(true)
    expect(Number.isFinite(midWire.midAngle!)).toBe(true)
  })

  test('starts risers from bottom face of custom-depth upper slabs', () => {
    const scene = buildScene(`
      @projection iso
      stack dz=8 {
        lower: plate "Base" size=[8, 6]
        upper: plate "Thick Slab" size=[8, 6] depth=2 wall=dots
      }
      upper --> lower mid=chevron
    `)

    const upper = scene.parts.find((p) => p.scopedId === 'upper')!
    expect(upper.drop).toBe(2 * UNIT)
    const riser = scene.wires[0]!
    expect(riser.mid).toBe('chevron')
    expect(riser.midAt).toBeDefined()
    expect(riser.midAngle).toBeCloseTo(90, 0)
    // Start Y is lower on screen (larger Y) than top face by depth * UNIT
    const [, topY] = isoPoint([0, 0], upper.z!, [0, 0])
    const [, botY] = isoPoint([0, 0], upper.z! - 2, [0, 0])
    expect(botY - topY).toBeCloseTo(2 * UNIT, 1)
  })
})

describe('shape measurement and wire mid marker collision safety', () => {
  test('expands shape measurements for chrome=window, icon, divider, and mono', () => {
    const scene = buildScene(`
      row gap=2 {
        plain: box "09:00" sub="Tokyo"
        decorated: box "09:00" sub="Tokyo" chrome=window icon="clock" divider mono
      }
    `)

    const plain = scene.parts.find((p) => p.scopedId === 'plain')!
    const dec = scene.parts.find((p) => p.scopedId === 'decorated')!
    expect(dec.rect.w).toBeGreaterThan(plain.rect.w)
    expect(dec.rect.h).toBeGreaterThan(plain.rect.h)
    expect(dec.chrome).toBe('window')
    expect(dec.icon).toBe('clock')
    expect(dec.divider).toBe(true)
    expect(dec.mono).toBe(true)
  })

  test('computes midAt/midAngle on orthogonal and smooth wires and avoids pill overlap', () => {
    const scene = buildScene(`
      row gap=6 {
        a: box "Source" radius=pill mono
        b: box "Target" shadow=soft
      }
      a --> b label="fast" mid=chevron style=dotted
    `)

    const wire = scene.wires[0]!
    expect(wire.mid).toBe('chevron')
    expect(wire.midAt).toBeDefined()
    expect(wire.midAngle).toBeCloseTo(0, 1)
    expect(wire.labelAt).toBeDefined()
    // Label pill avoids colliding directly with mid marker center
    const dx = Math.abs(wire.labelAt![0] - wire.midAt![0])
    expect(dx).toBeGreaterThan(4)

    const audit = auditSceneCollisions(
      scene.wires,
      scene.parts,
      scene.groups,
    )
    expect(audit.totalSeverity).toBe(0)
  })
})
