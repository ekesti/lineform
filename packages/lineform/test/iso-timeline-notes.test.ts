import { describe, expect, test } from 'bun:test'

import { compile } from '#src/compile'
import type { PlannedPart, PlannedWire } from '#src/ir'
import { UNIT, plannedNoteRect } from '#src/route/geom'
import { auditIsoRisers, isIsoSlabLabelPart } from '#src/route/riser'

function must<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error(`Expected ${label}`)
  return value
}

function find_part(parts: readonly PlannedPart[], id: string): PlannedPart {
  return must(
    parts.find((p) => p.scopedId === id),
    `part ${id}`,
  )
}

function extract_callouts(svg: string): string[] {
  return [
    ...svg.matchAll(/<g class="lf-callout[^"]*"[^>]*>[\s\S]*?<\/g>/g),
  ].map((m) => m[0])
}

function parse_attr_num(
  snippet: string,
  pattern: RegExp,
  label: string,
): number {
  const match = pattern.exec(snippet)
  return Number(must(match?.[1], label))
}

function extract_part_svg(svg: string, id: string): string {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(
    `<g[^>]*data-lf-id="${escaped}"[^>]*>[\\s\\S]*?<\\/g>(?=<g|<\\/g>)`,
  )
  const idx = svg.indexOf(`data-lf-id="${id}"`)
  if (idx === -1) throw new Error(`Missing SVG part ${id}`)
  const start = svg.lastIndexOf('<g', idx)
  const next = svg.indexOf('data-lf-id="', idx + 12)
  const fallback = svg.slice(start, next === -1 ? start + 1200 : next)
  return re.exec(svg)?.[0] ?? fallback
}

describe('Image 3 — numbered callout note circle size & center attachment', () => {
  test('renders smaller r=6 badge centered at leader endpoint in Scoped Drafting Annotations', () => {
    const dsl = `
@title "Scoped Drafting Annotations"

row gap=2.5 align=center {
  pipeline: group "Hot Path" badge="P99" {
    row gap=2.2 align=center {
      ingress: box "Ingress" color=blue
      worker: box "Worker" accent
      ledger: store "Ledger" fill=hatch color=green
    }
    ingress -> worker "dispatch" -> ledger "commit"

    dim ingress#w .. ledger#e "end-to-end SLA (< 25ms)" offset=-1.6
    note worker "Idempotent retry handler" side=n n=1
  }
}
`
    const { scene, svg } = compile(dsl)
    const note = must(scene.notes[0], 'scoped note')
    const [ax, ay] = note.anchor
    const callout = must(extract_callouts(svg)[0], 'callout group')

    const pathIdx = callout.indexOf('<path class="lf-draw"')
    const badgeIdx = callout.indexOf('<circle class="lf-badge"')
    expect(pathIdx).toBeGreaterThan(-1)
    expect(badgeIdx).toBeGreaterThan(pathIdx)

    const endMatch = /L\s*(-?[\d.]+)\s+(-?[\d.]+)"/.exec(callout)
    expect(Number(endMatch?.[1])).toBeCloseTo(ax, 2)
    expect(Number(endMatch?.[2])).toBeCloseTo(ay, 2)

    expect(
      parse_attr_num(callout, /class="lf-badge" cx="([^"]+)"/, 'cx'),
    ).toBeCloseTo(ax, 2)
    expect(
      parse_attr_num(callout, /class="lf-badge"[^>]*cy="([^"]+)"/, 'cy'),
    ).toBeCloseTo(ay, 2)
    expect(
      parse_attr_num(callout, /class="lf-badge"[^>]*r="([^"]+)"/, 'r'),
    ).toBe(6)

    expect(
      parse_attr_num(callout, /class="lf-badge-n" x="([^"]+)"/, 'n x'),
    ).toBeCloseTo(ax, 2)
    expect(
      parse_attr_num(callout, /class="lf-badge-n"[^>]*y="([^"]+)"/, 'n y'),
    ).toBeCloseTo(ay, 2)
    expect(
      parse_attr_num(
        callout,
        /class="lf-callout-text[^"]*" x="([^"]+)"/,
        'text x',
      ),
    ).toBeCloseTo(ax + 12, 2)
    expect(
      parse_attr_num(
        callout,
        /class="lf-callout-text[^"]*"[^>]*y="([^"]+)"/,
        'text y',
      ),
    ).toBeCloseTo(ay, 2)
  })

  test('attaches leader center cleanly across all compass sides including flipped left-extending notes', () => {
    const dsl = `
row gap=4 align=center {
  a: box "Alpha"
  b: box "Beta"
}
note a "North note" side=n n=1
note a "South note" side=s n=2
note a "West note" side=w n=3
note b "East note" side=e n=4
`
    const { scene, svg } = compile(dsl)
    const callouts = extract_callouts(svg)
    expect(callouts).toHaveLength(4)

    for (let i = 0; i < scene.notes.length; i += 1) {
      const note = scene.notes[i]!
      const snippet = callouts[i]!
      const [ax, ay] = note.anchor
      expect(
        parse_attr_num(snippet, /class="lf-badge" cx="([^"]+)"/, 'cx'),
      ).toBeCloseTo(ax, 2)
      expect(
        parse_attr_num(snippet, /class="lf-badge"[^>]*cy="([^"]+)"/, 'cy'),
      ).toBeCloseTo(ay, 2)
      expect(
        parse_attr_num(snippet, /class="lf-badge"[^>]*r="([^"]+)"/, 'r'),
      ).toBe(6)
      const expectedTextX = ax + (note.flip ? -12 : 12)
      expect(
        parse_attr_num(
          snippet,
          /class="lf-callout-text[^"]*" x="([^"]+)"/,
          'tx',
        ),
      ).toBeCloseTo(expectedTextX, 2)
      const box = plannedNoteRect(note)
      expect(box.x).toBeLessThanOrEqual(ax - 6 + 0.01)
      expect(box.x + box.w).toBeGreaterThanOrEqual(ax + 6 - 0.01)
    }
  })
})

describe('Image 5 — timeline single-lane region height consistency', () => {
  test('aligns VSync single-lane region flush top-and-bottom with sibling Command Buffer bar while keeping multi-lane Overlap framing', () => {
    const dsl = `
@title "16.6ms Frame Pipeline with Phases & Partial-Lane Region"

lanes {
  phase "CPU Prepare" from=0 to=12 color=blue
  phase "GPU Present" from=12 to=16 accent
  overlap: region "Overlap" from=9.5 to=12.5 lanes=[layout, gpu] color=yellow

  input: lane "Input & State" {
    ev: bar "Events" from=0 to=2.5 color=blue
    reconcile: bar "Arena Diff" from=2.5 to=6 color=cyan
  }
  layout: lane "Layout & Paint" {
    measure: bar "Flex / Grid" from=5 to=9.5 accent
    encode: bar "Draw List" from=9.5 to=12.5 color=yellow
  }
  gpu: lane "GPU Present" {
    submit: bar "Command Buffer" from=11.5 to=15 color=green
    vsync: region "VSync" from=15 to=16 color=magenta
  }
}

input.reconcile -> layout.measure
layout.encode -> gpu.submit
`
    const { scene } = compile(dsl)
    const submit = find_part(scene.parts, 'gpu.submit')
    const vsync = find_part(scene.parts, 'gpu.vsync')
    const encode = find_part(scene.parts, 'layout.encode')
    const overlap = find_part(scene.groups, 'overlap')

    expect(vsync.rect.y).toBeCloseTo(submit.rect.y, 2)
    expect(vsync.rect.h).toBeCloseTo(submit.rect.h, 2)
    expect(vsync.rect.h).toBeCloseTo(1.5 * UNIT, 2)

    expect(overlap.rect.y).toBeLessThan(encode.rect.y)
    expect(overlap.rect.y + overlap.rect.h).toBeGreaterThan(
      submit.rect.y + submit.rect.h,
    )
  })

  test('matches empty single-lane overlay region and tall-row in-lane region heights to sibling bars', () => {
    const dsl = `
lanes {
  vsync_ov: region "VSync" from=15 to=16 lanes=[gpu] color=magenta
  wrap_ov: region "Wrapped" from=11.5 to=15 lanes=[gpu] color=yellow
  code: lane "Code" {
    work: bar "Rebuild" sub="one scope" from=0 to=8 color=blue
    idle: region "Asleep" from=9 to=14
  }
  gpu: lane "GPU" {
    submit: bar "Command Buffer" from=11.5 to=15 color=green
  }
}
`
    const { scene } = compile(dsl)
    const work = find_part(scene.parts, 'code.work')
    const idle = find_part(scene.parts, 'code.idle')
    const submit = find_part(scene.parts, 'gpu.submit')
    const vsyncOv = find_part(scene.groups, 'vsync_ov')
    const wrapOv = find_part(scene.groups, 'wrap_ov')

    expect(idle.rect.y).toBeCloseTo(work.rect.y, 2)
    expect(idle.rect.h).toBeCloseTo(work.rect.h, 2)
    expect(vsyncOv.rect.y).toBeCloseTo(submit.rect.y, 2)
    expect(vsyncOv.rect.h).toBeCloseTo(submit.rect.h, 2)
    expect(wrapOv.rect.y).toBeLessThan(submit.rect.y)
    expect(wrapOv.rect.h).toBeGreaterThan(submit.rect.h)
  })
})

function assert_vertical_riser(
  riser: PlannedWire,
  parts: readonly PlannedPart[],
): void {
  const p0 = must(riser.points[0], 'riser start')
  const p1 = must(riser.points[1], 'riser end')
  expect(p0[0]).toBeCloseTo(p1[0], 2)
  expect(Math.abs(p1[1] - p0[1])).toBeGreaterThan(40)
  const from = find_part(parts, riser.ends[0])
  const to = find_part(parts, riser.ends[1])
  const [fromMinX, fromMaxX] = part_screen_x_span(from)
  const [toMinX, toMaxX] = part_screen_x_span(to)
  expect(p0[0]).toBeGreaterThanOrEqual(Math.max(fromMinX, toMinX) - 1)
  expect(p0[0]).toBeLessThanOrEqual(Math.min(fromMaxX, toMaxX) + 1)
}

function part_screen_x_span(part: PlannedPart): readonly [number, number] {
  const re =
    /translate\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)\s*matrix\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/
  const m = must(re.exec(part.plane ?? '') ?? undefined, 'plane matrix')
  const tx = Number(m[1])
  const a = Number(m[3])
  const c = Number(m[5])
  const { x, y, w, h } = part.rect
  const xs = [
    tx + a * x + c * y,
    tx + a * (x + w) + c * y,
    tx + a * (x + w) + c * (y + h),
    tx + a * x + c * (y + h),
  ]
  return [Math.min(...xs), Math.max(...xs)]
}

function project_part_center(part: PlannedPart): readonly [number, number] {
  const re =
    /translate\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)\s*matrix\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/
  const m = must(re.exec(part.plane ?? '') ?? undefined, 'plane matrix')
  const cx = part.rect.x + part.rect.w / 2
  const cy = part.rect.y + part.rect.h / 2
  return [
    Number(m[1]) + Number(m[3]) * cx + Number(m[5]) * cy,
    Number(m[2]) + Number(m[4]) * cx + Number(m[6]) * cy,
  ]
}

describe('Image 6 — isometric vertical risers clear all node and plate text labels', () => {
  test('routes all 4 nested-plate vertical risers in Exploded Engine Stack with zero text collisions', () => {
    const dsl = `
@title "Exploded Engine Stack with Nested 2D Plates"
@projection iso

stack {
  gfx: plate "L0 · GPU Backend" color=green {
    row gap=1.2 {
      scene: store "Scene Graph" fill=hatch color=green
      rdg: box "Render DAG" color=yellow
    }
  }
  runtime: plate "L1 · Layout & Motion" color=blue {
    row gap=1.2 {
      solver: box "Solver" color=blue
      springs: box "Springs" color=magenta
    }
  }
  app: plate "L2 · Application" accent {
    row gap=1.2 {
      views: box "Views" accent
      state: box "State" color=cyan
    }
    views -> state
  }
}

app.views -> runtime.solver
app.state -> runtime.springs
runtime.solver -> gfx.scene
runtime.springs -> gfx.rdg
`
    const { scene } = compile(dsl)
    const risers = scene.wires.filter((w) => Boolean(w.under))
    expect(risers).toHaveLength(4)
    expect(auditIsoRisers(scene.wires, scene.parts)).toEqual([])
    for (const riser of risers) assert_vertical_riser(riser, scene.parts)
  })

  test('detects synthetic riser dropping straight through a target node label in auditIsoRisers', () => {
    const dsl = `
@projection iso
stack {
  bot: plate "Bottom" {
    target: box "Solver"
  }
  top: plate "Top" {
    src: box "Views"
  }
}
top.src -> bot.target
`
    const { scene } = compile(dsl)
    expect(auditIsoRisers(scene.wires, scene.parts)).toEqual([])

    const target = find_part(scene.parts, 'bot.target')
    const baseRiser = must(
      scene.wires.find((w) => Boolean(w.under)),
      'riser',
    )
    const [screenCx, screenCy] = project_part_center(target)
    const collidingRiser: PlannedWire = {
      ...baseRiser,
      points: [
        [screenCx, screenCy - 120],
        [screenCx, screenCy + 10],
      ],
    }
    const audit = auditIsoRisers([collidingRiser], scene.parts)
    expect(audit).toHaveLength(1)
    expect(audit[0]!.textHits).toBeGreaterThan(0)
  })
})

describe('Image 7 — isometric stacked box slabs use exposed front-left edge labels', () => {
  test('places all 6 stacked box slab labels along exposed front-left edge with zero riser collisions', () => {
    const dsl = `
@title "6-Tier Layered Architecture Stack"
@projection iso
@origin [11, 17]

stack dz=3.2 {
  os: box "OS · sys/* · native/*" size=[9, 7] fill=solid
  l0: box "L0 · gfx/* · gpu/*" size=[9, 7] fill=hatch color=green
  l1: box "L1 · motion · runtime" size=[9, 7] accent
  l2: box "L2 · ui · ui/uitest" size=[9, 7] fill=grid color=cyan
  l3: box "L3 · kit/*" size=[9, 7] fill=dots color=blue
  app: box "Application" size=[9, 7]
}

app -> l3 at=[3.2, 6.2] style=signal
l3 -> l2 at=[6.4, 1.4] style=signal
l2 -> l1 at=[6.4, 3.2] style=signal
l1 -> l0 at=[6.4, 5.0] style=signal
l0 -> os at=[8.2, 5.8] style=signal

note app "Composes any public layer" side=e
note l3 "Public imports only — zero internal/*" side=e
note l2 "Retained arena, scopes, layout, segments" side=e
note l1 "ChannelBank, HitIndex, DirtyGrid, Pacer" side=e
note l0 "GPUScene, RDGCompiler, Metal / VK / D3D12 / SW" side=e
note os "OS host, windowing, native platform" side=e

dim os#w .. app#w "imports only point down" offset=0
`
    const { scene, svg } = compile(dsl)
    expect(scene.parts).toHaveLength(6)
    expect(auditIsoRisers(scene.wires, scene.parts)).toEqual([])

    for (const part of scene.parts) {
      expect(isIsoSlabLabelPart(part, scene.parts)).toBe(true)
      const snippet = extract_part_svg(svg, part.scopedId)
      expect(snippet).toContain('text-anchor="start"')
      const labelY = parse_attr_num(
        snippet,
        /<text class="lf-label[^"]*"[^>]*y="([^"]+)"/,
        `${part.scopedId} label y`,
      )
      expect(labelY).toBeGreaterThan(part.rect.y + part.rect.h - 24)
    }
  })

  test('keeps nested 2D boxes inside plates and non-stacked iso boxes centered', () => {
    const nestedDsl = `
@projection iso
stack {
  bot: plate "Bottom" {
    row gap=1 {
      a: box "Alpha"
      b: box "Beta"
    }
  }
  top: plate "Top" {
    c: box "Gamma"
  }
}
`
    const nested = compile(nestedDsl)
    expect(
      isIsoSlabLabelPart(
        find_part(nested.scene.parts, 'bot'),
        nested.scene.parts,
      ),
    ).toBe(true)
    expect(
      isIsoSlabLabelPart(
        find_part(nested.scene.parts, 'bot.a'),
        nested.scene.parts,
      ),
    ).toBe(false)
    expect(
      isIsoSlabLabelPart(
        find_part(nested.scene.parts, 'top.c'),
        nested.scene.parts,
      ),
    ).toBe(false)
    expect(extract_part_svg(nested.svg, 'bot.a')).toContain(
      'lf-label is-center',
    )

    const flatIso = compile(`
@projection iso
row gap=2 {
  left: box "Left"
  right: box "Right"
}
`)
    for (const part of flatIso.scene.parts) {
      expect(isIsoSlabLabelPart(part, flatIso.scene.parts)).toBe(false)
    }
  })
})
