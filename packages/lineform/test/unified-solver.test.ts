import { describe, expect, test } from 'bun:test'

import { compile } from '#src/compile'
import type { LineformScene, Rect } from '#src/ir'
import {
  PART_BORDER_CLEARANCE,
  auditSceneCollisions,
  collectPortLabelObstacles,
  dimLabelRect,
  groupBadgeRect,
  inflateRect,
  plannedNoteRect,
  rectsOverlap,
  sampleWireSegments,
  segmentIntersectsRect,
  segmentRidesPartBorder,
  sequenceFrameChromeRects,
  wirePillRect,
} from '#src/route'

function must<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error(`Expected ${label}`)
  return value
}

function audit_full_scene(scene: LineformScene) {
  return auditSceneCollisions(
    scene.wires,
    scene.parts,
    scene.groups,
    undefined,
    {
      dims: scene.dims,
      notes: scene.notes,
      ...(scene.frames ? { frames: scene.frames } : {}),
      marks: scene.marks,
      iso: scene.iso,
      ...(scene.portLabels !== undefined
        ? { portLabels: scene.portLabels }
        : {}),
    },
  )
}

function assert_pills_clear_chrome(
  scene: LineformScene,
  chrome: readonly Rect[],
): void {
  for (const wire of scene.wires) {
    if (!wire.label || !wire.labelAt) continue
    const pill = wirePillRect(wire.labelAt, wire.label)
    for (const rect of chrome) {
      expect(rectsOverlap(pill, rect, -1)).toBe(false)
    }
  }
}

describe('unified scene collision solver & exhaustive auditor', () => {
  test('sequence alt/else headers and dividers clear labeled message pills', () => {
    const dsl = `
sequence gap=2.6 {
  app: box "App" color=blue
  cache: box "Redis" accent
  db: store "Postgres" fill=hatch color=green

  app -> cache "GET key"
  alt "cache hit" {
    cache -> app "200 payload" color=green
  } else "cache miss" {
    cache -> app "nil" style=dashed color=yellow
    app -> db "SELECT *"
    db -> app "rows" color=cyan
    app -> cache "SETEX 60s"
  }
}
`
    const { scene } = compile(dsl)
    const report = audit_full_scene(scene)
    expect(report.totalSeverity).toBe(0)
    expect(report.sequenceCollisions).toEqual([])
    const frame = must(scene.frames?.[0], 'alt frame')
    assert_pills_clear_chrome(scene, sequenceFrameChromeRects(frame))
  })

  test('dim and north callout note automatically separate without overlapping', () => {
    const dsl = `
row gap=2.5 align=center {
  ingress: box "Ingress" color=blue
  worker: box "Worker" accent
  store: store "Ledger" fill=hatch color=green
}
ingress -> worker "dispatch"
worker -> store "commit"
dim ingress#w .. store#e "end-to-end SLA (< 25ms)" offset=-1.5
note worker side=n "Idempotent retry handler" n=1
`
    const { scene } = compile(dsl)
    const report = audit_full_scene(scene)
    expect(report.totalSeverity).toBe(0)
    expect(report.annotationCollisions).toEqual([])
    const noteBox = plannedNoteRect(must(scene.notes[0], 'note'))
    const dimBox = must(
      dimLabelRect(must(scene.dims[0], 'dim')),
      'dim label',
    )
    expect(rectsOverlap(noteBox, dimBox, -2)).toBe(false)
    expect(dimBox.y + dimBox.h).toBeLessThan(noteBox.y)
  })

  test('note clears parent group border & badge while unported wire dodges declared port pin', () => {
    const dsl = `
@port_labels true
@layer obs "Observability" visible=false
row gap=2.4 align=center {
  client: box "Client" color=blue
  edge: group "Edge Layer" badge="TLS 1.3" {
    auto dir=tb gap=1 {
      waf: box "WAF" color=yellow
      auth: box "Auth" color=cyan
      waf -> auth
    }
  }
  core: group "Core Services" badge="VPC" {
    col gap=1.2 align=stretch {
      api: box "API Gateway" accent ports=[in, sql, bus]
      events: bus "Event Bus" color=magenta
      worker: cards "Workers" color=cyan
    }
  }
  data: group "Persistence" badge="DURABLE" {
    col gap=1.2 align=stretch {
      pg: store "Postgres" fill=hatch color=green
      otel: chip "OTel Collector" color=yellow layer=obs
    }
  }
}
client -> edge.waf "HTTPS"
edge.auth -> core.api.in "JWT"
core.api.sql -> data.pg "SQL" color=green
core.api.bus -> core.events "emit" color=magenta
core.events -> core.worker "consume"
core.worker -> data.pg "upsert" color=green
core.api -> data.otel "traces" style=dashed color=yellow layer=obs
dim client#w .. core.api#e "synchronous critical path" offset=-1.5
note core.api side=n "Stateless & horizontally scaled" n=1
`
    const { scene } = compile(dsl)
    const report = audit_full_scene(scene)
    expect(report.totalSeverity).toBe(0)
    expect(report.collidingWires).toEqual([])
    expect(report.annotationCollisions).toEqual([])
    const coreGrp = must(
      scene.groups.find((g) => g.scopedId === 'core'),
      'core group',
    )
    const vpcBadge = must(groupBadgeRect(coreGrp), 'VPC badge')
    const noteBox = plannedNoteRect(must(scene.notes[0], 'note'))
    expect(rectsOverlap(noteBox, vpcBadge, -1)).toBe(false)
    expect(noteBox.y + noteBox.h).toBeLessThan(coreGrp.rect.y)
  })

  test('sibling callout notes and stacked dimensions clear each other', () => {
    const dsl = `
row gap=2 {
  a: box "Alpha"
  b: box "Beta"
  c: box "Gamma"
}
note b side=n "First callout" n=1
note b side=n "Second callout" n=2
dim a#w .. b#e "phase 1" offset=-1
dim a#w .. c#e "total pipeline" offset=-1
`
    const { scene } = compile(dsl)
    const report = audit_full_scene(scene)
    expect(report.totalSeverity).toBe(0)
    const n1 = plannedNoteRect(must(scene.notes[0], 'n1'))
    const n2 = plannedNoteRect(must(scene.notes[1], 'n2'))
    expect(rectsOverlap(n1, n2, -1)).toBe(false)
    const d1 = must(dimLabelRect(must(scene.dims[0], 'd1')), 'd1 label')
    const d2 = must(dimLabelRect(must(scene.dims[1], 'd2')), 'd2 label')
    expect(rectsOverlap(d1, d2, -1)).toBe(false)
  })
})

describe('lanes sizing & universal box-overflow typography fitting', () => {
  test('tightens left header gutter, expands track for bar labels, and places sliver labels externally', () => {
    const dsl = `
lanes {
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
    const { scene, svg } = compile(dsl)
    const report = audit_full_scene(scene)
    expect(report.totalSeverity).toBe(0)
    const header = must(
      scene.parts.find((p) => p.scopedId === 'layout-header'),
      'layout header',
    )
    expect(header.rect.w).toBeLessThanOrEqual(105)
    const submit = must(
      scene.parts.find((p) => p.scopedId === 'gpu.submit'),
      'submit bar',
    )
    expect(submit.rect.w).toBeGreaterThanOrEqual(120)
    expect(submit.textFit?.external).toBeUndefined()
    const vsync = must(
      scene.parts.find((p) => p.scopedId === 'gpu.vsync'),
      'vsync region',
    )
    const ext = must(vsync.textFit?.external, 'vsync external label')
    expect(ext.rect.x + ext.rect.w).toBeLessThanOrEqual(scene.width)
    expect(rectsOverlap(ext.rect, submit.rect, -1)).toBe(false)
    expect(svg).toContain('lf-label is-external')
  })

  test('wraps multi-word labels or bounds unbreakable text inside compact explicit boxes', () => {
    const dsl = `
row gap=2 {
  wrapped: box "Command Buffer Queue" size=[4, 2]
  tight: box "Supercalifragilistic" size=[3, 2]
}
`
    const { scene, svg } = compile(dsl)
    const wrapped = must(
      scene.parts.find((p) => p.scopedId === 'wrapped'),
      'wrapped box',
    )
    const tight = must(
      scene.parts.find((p) => p.scopedId === 'tight'),
      'tight box',
    )
    expect((wrapped.textFit?.labelLines?.length ?? 0) >= 2).toBe(true)
    expect(tight.textFit?.maxTextWidth).toBeDefined()
    expect(svg).toContain('textLength=')
    expect(svg).toContain('lengthAdjust="spacingAndGlyphs"')
  })
})

describe('smart isometric vertical riser placement', () => {
  test('separates overlapping-Z multi-tier fanout and bidirectional risers cleanly along front-rim lanes', () => {
    const dsl = `
@projection iso
stack dz=3.2 {
  os: plate "OS · sys/*" size=[9, 7] fill=solid
  l0: plate "L0 · gfx/*" size=[9, 7] fill=hatch
  l1: plate "L1 · motion" size=[9, 7] accent
  l2: plate "L2 · ui" size=[9, 7] fill=grid
  l3: plate "L3 · kit/*" size=[9, 7] fill=dots
  app: plate "Application" size=[9, 7]
}
app -> l3
l3 -> l1
l3 -> l0
l3 -> os
l2 -> l1
`
    const { scene } = compile(dsl)
    const fanout = scene.wires.slice(1)
    expect(fanout).toHaveLength(4)
    const xs = fanout.map((w) => must(w.points[0], 'p0')[0])
    for (let i = 0; i < xs.length; i += 1) {
      for (let j = i + 1; j < xs.length; j += 1) {
        expect(Math.abs(xs[i]! - xs[j]!)).toBeGreaterThanOrEqual(24)
      }
    }
  })

  test('staggers sequential single-hop stack risers to avoid landing-pin collisions and centers labels on the visible shaft', () => {
    const dsl = `
@projection iso
stack dz=3.2 {
  gpu: plate "L0 · GPU" size=[9, 7] fill=hatch
  ui: plate "L1 · UI" size=[9, 7] accent
  app: plate "Application" size=[9, 7]
}
app -> ui "IPC"
ui -> gpu
`
    const { scene } = compile(dsl)
    const w0 = must(scene.wires[0], 'w0')
    const w1 = must(scene.wires[1], 'w1')
    expect(
      Math.abs(w0.points[0]![0] - w1.points[0]![0]),
    ).toBeGreaterThanOrEqual(24)
    const report = audit_full_scene(scene)
    expect(report.riserCollisions).toEqual([])
    const [, lblY] = must(w0.labelAt, 'w0 label')
    const midY = (w0.points[0]![1] + w0.points[1]![1]) / 2
    expect(lblY).toBeGreaterThan(midY)
  })
})

describe('overlap-aware facing and wide-face multi-wire projection', () => {
  test('projects multiple narrow bars directly up into a wide spanning bar with straight vertical wires', () => {
    const dsl = `
lanes {
  host: lane "Host" {
    proc: bar "Host process" from=0 to=12 fill=solid
  }
  app: lane "Your app" {
    v1: bar "Your app" from=0 to=5.4
    v2: bar "New build" from=6.6 to=12 accent
  }
}
app.v1 -> host.proc "frames" style=signal
app.v2 -> host.proc "frames" style=signal
`
    const { scene } = compile(dsl)
    const w1 = must(scene.wires[0], 'v1 -> host')
    const w2 = must(scene.wires[1], 'v2 -> host')
    expect(w1.points).toHaveLength(2)
    expect(w2.points).toHaveLength(2)
    expect(w1.points[0]![0]).toBeCloseTo(w1.points[1]![0], 1)
    expect(w2.points[0]![0]).toBeCloseTo(w2.points[1]![0], 1)
    const v1 = must(
      scene.parts.find((p) => p.scopedId === 'app.v1'),
      'v1 part',
    )
    const v2 = must(
      scene.parts.find((p) => p.scopedId === 'app.v2'),
      'v2 part',
    )
    expect(w1.points[0]![0]).toBeCloseTo(v1.rect.x + v1.rect.w / 2, 1)
    expect(w2.points[0]![0]).toBeCloseTo(v2.rect.x + v2.rect.w / 2, 1)
    const report = auditSceneCollisions(
      scene.wires,
      scene.parts,
      scene.groups,
    )
    expect(report.totalSeverity).toBe(0)
  })
})

describe('shared-trunk 1-to-N and N-to-1 bus/tree routing', () => {
  test('merges N-to-1 fan-in and 1-to-N group fan-out onto centered spines outside group borders', () => {
    const dsl = `
row gap=2.5 align=center {
  col gap=1.5 align=stretch {
    src: box "main.go"
    lib: box "Etch"
  }
  build: box "go build" fill=solid
  app: box "app" accent
  gpu: group "Picked at startup" {
    col gap=1 align=stretch {
      metal: box "Metal 3"
      d3d: box "Direct3D 12"
      vk: box "Vulkan 1.3"
      sw: box "Software" fill=hatch
    }
  }
}
src#e -> build#w
lib#e -> build#w
build#e -> app#w "cross-compile" style=signal
app#e -> gpu.metal#w style=signal
app#e -> gpu.d3d#w style=signal
app#e -> gpu.vk#w style=signal
app#e --> gpu.sw#w
`
    const { scene } = compile(dsl)
    const fanIn = scene.wires.slice(0, 2)
    expect(fanIn[0]!.points.at(-1)![1]).toBeCloseTo(
      fanIn[1]!.points.at(-1)![1],
      1,
    )
    expect(fanIn[0]!.points[1]![0]).toBeCloseTo(fanIn[1]!.points[1]![0], 1)

    const fanOut = scene.wires.slice(3)
    const exitYs = new Set(fanOut.map((w) => Math.round(w.points[0]![1])))
    expect(exitYs.size).toBe(1)
    const trunkXs = new Set(
      fanOut
        .filter((w) => w.points.length >= 4)
        .map((w) => Math.round(w.points[1]![0])),
    )
    expect(trunkXs.size).toBe(1)
    const gpuGroup = must(scene.groups[0], 'gpu group')
    const sharedTrunkX = [...trunkXs][0]!
    expect(sharedTrunkX).toBeLessThan(gpuGroup.rect.x - 10)
    const report = auditSceneCollisions(
      scene.wires,
      scene.parts,
      scene.groups,
    )
    expect(report.totalSeverity).toBe(0)
  })
})

describe('lanes cross-lane overlay regions and top phase interval headers', () => {
  test('renders top phase dimension brackets, vertical boundary guides, and cross-lane dashed overlay region', () => {
    const dsl = `
lanes {
  phase "8.3 ms at 120 Hz" from=0 to=4 accent
  phase "the next frame" from=4 to=8
  phase "and after" from=8 to=12
  input: lane "Input" {
    click: bar "click" from=0.1 to=1.1
    scroll: bar "scroll" from=4.1 to=5.2
  }
  go: lane "Your Go code" {
    rebuild: bar "rebuild" sub="one scope" from=1.0 to=2.6
    asleep: region "asleep" from=5.3 to=7.8
  }
  comp: lane "Compositor" {
    springs: bar "springs" sub="patch scene" from=2.1 to=3.4 accent
    scrollStep: bar "scroll, hover" sub="hit-test, step" from=5.1 to=6.8 accent
  }
  gpu: lane "GPU" {
    draw1: bar "draw" from=3.0 to=3.9 fill=solid
    draw2: bar "draw" sub="damage only" from=6.6 to=7.9 fill=solid
    trim: bar "frees spare memory" sub="after idle" from=9.2 to=11.8 fill=hatch
  }
  idle: region "settled: nothing runs, nothing is drawn" from=8.15 to=11.9
}
input.click -> go.rebuild style=signal
go.rebuild -> comp.springs style=signal
comp.springs -> gpu.draw1 style=signal
input.scroll -> comp.scrollStep style=signal
comp.scrollStep -> gpu.draw2 style=signal
`
    const { scene, diagnostics } = compile(dsl)
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(scene.dims).toHaveLength(3)
    expect(scene.dims[0]!.accent).toBe(true)
    expect(scene.dims[0]!.label).toBe('8.3 ms at 120 Hz')
    const guides = scene.marks.filter((m) => m.kind === 'axis')
    expect(guides).toHaveLength(4)
    const idleGroup = must(
      scene.groups.find((g) => g.shortId === 'idle'),
      'idle cross-lane overlay',
    )
    const trimBar = must(
      scene.parts.find((p) => p.shortId === 'trim'),
      'trim bar',
    )
    expect(trimBar.rect.x).toBeGreaterThanOrEqual(idleGroup.rect.x)
    expect(trimBar.rect.y + trimBar.rect.h).toBeLessThanOrEqual(
      idleGroup.rect.y + idleGroup.rect.h + 1,
    )
    expect(idleGroup.rect.w).toBeGreaterThanOrEqual(240)
    const report = auditSceneCollisions(
      scene.wires,
      scene.parts,
      scene.groups,
    )
    expect(report.totalSeverity).toBe(0)
  })

  test('omits bottom axis mark when ticks=[] is explicitly empty', () => {
    const dsl = `
lanes ticks=[] {
  host: lane "Host" {
    proc: bar "Host process" from=0 to=12 fill=solid
  }
}
`
    const { scene } = compile(dsl)
    expect(scene.marks.filter((m) => m.kind === 'axis')).toHaveLength(0)
  })
})

describe('sparse grid placement (row/col) and labeled column gutter expansion', () => {
  test('aligns sparse scope-tree columns horizontally so triggers route as zero-crossing straight wires', () => {
    const dsl = `
grid cols=4 col_gap=2.8 row_gap=1.1 align=stretch {
  root: box "Window" sub="root scope" col=1 row=1 row_span=5 align=center
  side: box "Sidebar" sub="memo, skipped" col=2 row=1
  tool: box "Toolbar" sub="reads the theme" col=2 row=2 accent
  edit: box "Editor" sub="left as it is" col=2 row=3 row_span=2 align=center
  stat: box "Status bar" sub="left as it is" col=2 row=5

  count: box "Counter" sub="reads count" col=3 row=3 accent
  rows: box "10,000 rows" sub="keyed list, kept" col=3 row=4 fill=hatch
  hover: box "Action button" sub="L1 Interactive" col=3 row=5 fill=dots

  env: box "Dark mode on" sub="an environment change" col=4 row=2
  set: box "count.Set(3)" sub="a state change" col=4 row=3
  leaf: box "Pointer hover" sub="L1 GPU lease" col=4 row=5
}
root#e -> side#w arrow=none
root#e -> tool#w arrow=none
root#e -> edit#w arrow=none
root#e -> stat#w arrow=none
edit#e -> count#w arrow=none
edit#e -> rows#w arrow=none
stat#e -> hover#w arrow=none
env#w -> tool#e "re-runs the scopes that read it" style=signal
set#w -> count#e "re-runs this scope" style=signal
leaf#w --> hover#e "GPU spring, no rebuild"
`
    const { scene, diagnostics } = compile(dsl)
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    const triggerWires = scene.wires.slice(-3)
    for (const w of triggerWires) {
      expect(w.points).toHaveLength(2)
      expect(w.points[0]![1]).toBeCloseTo(w.points[1]![1], 1)
    }
    const report = auditSceneCollisions(
      scene.wires,
      scene.parts,
      scene.groups,
    )
    expect(report.totalSeverity).toBe(0)
  })
})

describe('unified spatial collision solver — Images 1, 2, 4, 8 & stress regressions', () => {
  test('Image 1: wire pills strictly clear structured port pin labels (443, gRPC, NATS, 9090)', () => {
    const dsl = `
@title "Explicit Structured Port Pins"
@port_labels

row gap=2.8 align=center {
  client: box "Client" color=blue
  gw: box "API Gateway" size=[4.5, 3.6] accent ports=[
    { id="https", side=w, label="443" },
    { id="grpc", side=e, label="gRPC", along=0.3 },
    { id="events", side=e, label="NATS", along=0.72 },
    { id="metrics", side=s, label="9090" }
  ]
  col gap=1.2 {
    svc: box "Core Service" color=green
    bus: bus "Event Bus" color=magenta
  }
}

client -> gw.https "TLS 1.3"
gw.grpc -> svc "RPC" color=green
gw.events --> bus "publish" color=magenta
`
    const { scene } = compile(dsl)
    const report = audit_full_scene(scene)
    expect(report.totalSeverity).toBe(0)
    expect(report.collidingWires).toEqual([])

    const portLabels = collectPortLabelObstacles(
      scene.parts,
      scene.portLabels,
    )
    expect(portLabels).toHaveLength(4)
    for (const wire of scene.wires) {
      const pill = wirePillRect(must(wire.labelAt, wire.id), wire.label)
      for (const lbl of portLabels) {
        expect(rectsOverlap(pill, lbl, 0)).toBe(false)
      }
    }

    const client = must(
      scene.parts.find((p) => p.scopedId === 'client'),
      'client',
    )
    const gw = must(
      scene.parts.find((p) => p.scopedId === 'gw'),
      'gw',
    )
    const svc = must(
      scene.parts.find((p) => p.scopedId === 'svc'),
      'svc',
    )
    const gap01 = gw.rect.x - (client.rect.x + client.rect.w)
    const gap12 = svc.rect.x - (gw.rect.x + gw.rect.w)
    expect(gap01).toBeCloseTo(gap12, 1)
  })

  test('Image 2: smooth curve and poison pill badge clear Subscribers cards and fan-out pill', () => {
    const dsl = `
@title "Signal Pulses, Smooth Curves & Explicit IDs"

row gap=2.6 align=center {
  pub: box "Publisher" color=blue
  broker: bus "Broker" accent
  col gap=1.2 {
    sub: cards "Subscribers" color=green
    dlq: chip "DLQ" color=red
  }
}

pub -> broker "events" style=signal color=cyan id=ingest
broker -> sub "fan-out" style=signal color=green
broker --> dlq "poison pill" curve=smooth color=red
`
    const { scene } = compile(dsl)
    const report = audit_full_scene(scene)
    expect(report.totalSeverity).toBe(0)
    expect(report.collidingWires).toEqual([])

    const sub = must(
      scene.parts.find((p) => p.scopedId === 'sub'),
      'sub',
    )
    const fanOut = must(
      scene.wires.find((w) => w.label === 'fan-out'),
      'fan-out wire',
    )
    const poison = must(
      scene.wires.find((w) => w.label === 'poison pill'),
      'poison pill wire',
    )
    const fanOutPill = wirePillRect(
      must(fanOut.labelAt, 'fan-out labelAt'),
      fanOut.label,
    )
    const poisonPill = wirePillRect(
      must(poison.labelAt, 'poison pill labelAt'),
      poison.label,
    )

    expect(rectsOverlap(poisonPill, sub.rect, -2)).toBe(false)
    expect(rectsOverlap(poisonPill, fanOutPill, -2)).toBe(false)
    for (const [a, b] of sampleWireSegments(poison)) {
      expect(segmentIntersectsRect(a, b, sub.rect, 0.5)).toBe(false)
      expect(
        segmentIntersectsRect(a, b, inflateRect(fanOutPill, 2), 0),
      ).toBe(false)
    }
  })

  test('Image 4: traces pill clears WAL vertical wire and column gaps are balanced', () => {
    const dsl = `
@title "Interactive Steps & Optional Layers"

@layer obs "Observability" visible=false
@layer failover "Failover" visible=true

row gap=2.4 align=center {
  client: box "Client" color=blue
  api: box "API" accent
  col gap=1.2 {
    primary: store "Primary" fill=hatch color=green
    replica: store "Replica" fill=dots color=cyan layer=failover
  }
  otel: chip "OTel Collector" color=magenta layer=obs
}

client -> api "HTTPS"
api -> primary "SQL"
primary --> replica "WAL" color=yellow layer=failover
api --> otel "traces" curve=smooth color=magenta layer=obs
`
    const { scene } = compile(dsl)
    const report = audit_full_scene(scene)
    expect(report.totalSeverity).toBe(0)
    expect(report.collidingWires).toEqual([])

    const client = must(
      scene.parts.find((p) => p.scopedId === 'client'),
      'client',
    )
    const api = must(
      scene.parts.find((p) => p.scopedId === 'api'),
      'api',
    )
    const primary = must(
      scene.parts.find((p) => p.scopedId === 'primary'),
      'primary',
    )
    const otel = must(
      scene.parts.find((p) => p.scopedId === 'otel'),
      'otel',
    )
    const gap01 = api.rect.x - (client.rect.x + client.rect.w)
    const gap12 = primary.rect.x - (api.rect.x + api.rect.w)
    const gap23 = otel.rect.x - (primary.rect.x + primary.rect.w)
    expect(gap01).toBeCloseTo(gap12, 1)
    expect(gap12).toBeCloseTo(gap23, 1)

    const wal = must(
      scene.wires.find((w) => w.label === 'WAL'),
      'WAL wire',
    )
    const traces = must(
      scene.wires.find((w) => w.label === 'traces'),
      'traces wire',
    )
    const tracesPill = wirePillRect(
      must(traces.labelAt, 'traces labelAt'),
      traces.label,
    )
    const walPill = wirePillRect(
      must(wal.labelAt, 'WAL labelAt'),
      wal.label,
    )
    expect(rectsOverlap(tracesPill, walPill, -2)).toBe(false)
    for (const [a, b] of sampleWireSegments(wal)) {
      expect(
        segmentIntersectsRect(a, b, inflateRect(tracesPill, 6), 0),
      ).toBe(false)
    }
    for (const [a, b] of sampleWireSegments(traces)) {
      expect(segmentIntersectsRect(a, b, inflateRect(walPill, 2), 0)).toBe(
        false,
      )
    }
  })

  test('Image 8: Layout -> Buffer Upload clears Wire Router top border with zero border riding', () => {
    const dsl = `
@title "Render Pipeline Frame Trace (0–16ms)"

lanes {
  phase "CPU Work" from=0 to=10.5 color=blue
  phase "GPU Pass" from=10.5 to=16 accent
  handoff: region "Sync Window" from=9.5 to=12 lanes=[worker, gpu] color=yellow

  main: lane "Main Thread" {
    poll: bar "Poll IO" from=0 to=2 color=blue
    diff: bar "Tree Diff" from=2 to=5.5 color=cyan
    layout: bar "Layout" from=5.5 to=9 accent
  }
  worker: lane "Worker Pool" {
    shape: bar "Text Shaping" from=3 to=7.5 color=magenta
    route: bar "Wire Router" from=6.5 to=10.5 color=yellow
  }
  gpu: lane "GPU Queue" {
    upload: bar "Buffer Upload" from=9.5 to=12 color=green
    draw: bar "Render Pass" from=12 to=15 color=green
    present: region "Present" from=15 to=16 accent
  }
}

main.diff -> worker.shape
[worker.route, main.layout] -> gpu.upload
`
    const { scene } = compile(dsl)
    const report = audit_full_scene(scene)
    expect(report.totalSeverity).toBe(0)
    expect(report.collidingWires).toEqual([])

    const wireRouter = must(
      scene.parts.find((p) => p.scopedId === 'worker.route'),
      'worker.route',
    )
    const textShaping = must(
      scene.parts.find((p) => p.scopedId === 'worker.shape'),
      'worker.shape',
    )
    const layoutToUpload = must(
      scene.wires.find(
        (w) => w.ends[0] === 'main.layout' && w.ends[1] === 'gpu.upload',
      ),
      'main.layout -> gpu.upload',
    )
    for (const [a, b] of sampleWireSegments(layoutToUpload)) {
      expect(
        segmentRidesPartBorder(
          a,
          b,
          wireRouter.rect,
          PART_BORDER_CLEARANCE,
        ),
      ).toBe(false)
      expect(
        segmentRidesPartBorder(
          a,
          b,
          textShaping.rect,
          PART_BORDER_CLEARANCE,
        ),
      ).toBe(false)
    }
  })

  test('stress: port labels on all 4 sides clear labeled wires on all 4 sides', () => {
    const dsl = `
@port_labels
grid cols=3 col_gap=3 row_gap=3 align=center {
  top: box "North" col=2 row=1
  left: box "West" col=1 row=2
  hub: box "Hub" col=2 row=2 size=[5, 4] accent ports=[
    { id="pn", side=n, label="DNS" },
    { id="pe", side=e, label="gRPC" },
    { id="ps", side=s, label="9090" },
    { id="pw", side=w, label="443" }
  ]
  right: box "East" col=3 row=2
  bot: box "South" col=2 row=3
}
hub.pn -> top "resolve"
hub.pe -> right "stream"
hub.ps -> bot "scrape"
left -> hub.pw "ingress"
`
    const { scene } = compile(dsl)
    const report = audit_full_scene(scene)
    expect(report.totalSeverity).toBe(0)
    const portLabels = collectPortLabelObstacles(
      scene.parts,
      scene.portLabels,
    )
    expect(portLabels).toHaveLength(4)
    for (const wire of scene.wires) {
      const pill = wirePillRect(must(wire.labelAt, wire.id), wire.label)
      for (const lbl of portLabels) {
        expect(rectsOverlap(pill, lbl, 0)).toBe(false)
      }
    }
  })

  test('stress: smooth curve deflects cleanly around an inline obstacle node and avoids peer pills', () => {
    const dsl = `
row gap=2.4 align=center {
  a: box "Producer" color=blue
  b: box "Middle Blocker" accent
  c: box "Consumer" color=green
}
a -> b "sync"
b -> c "next"
a --> c "bypass" curve=smooth color=red
`
    const { scene } = compile(dsl)
    const report = audit_full_scene(scene)
    expect(report.totalSeverity).toBe(0)
    const blocker = must(
      scene.parts.find((p) => p.scopedId === 'b'),
      'middle blocker',
    )
    const bypass = must(
      scene.wires.find((w) => w.label === 'bypass'),
      'bypass smooth wire',
    )
    for (const [p1, p2] of sampleWireSegments(bypass)) {
      expect(segmentIntersectsRect(p1, p2, blocker.rect, 0.5)).toBe(false)
    }
  })

  test('stress: auto DAG harmonizes sibling rank gaps consistently', () => {
    const dsl = `
auto dir=lr gap=2 {
  a: box "Ingest"
  b: box "Validate"
  c: box "Persist"
  d: box "Notify"
}
a -> b "HTTPS"
b -> c "SQL"
c -> d
`
    const { scene } = compile(dsl)
    const report = audit_full_scene(scene)
    expect(report.totalSeverity).toBe(0)
    const a = must(
      scene.parts.find((p) => p.scopedId === 'a'),
      'a',
    )
    const b = must(
      scene.parts.find((p) => p.scopedId === 'b'),
      'b',
    )
    const c = must(
      scene.parts.find((p) => p.scopedId === 'c'),
      'c',
    )
    const d = must(
      scene.parts.find((p) => p.scopedId === 'd'),
      'd',
    )
    const g1 = b.rect.x - (a.rect.x + a.rect.w)
    const g2 = c.rect.x - (b.rect.x + b.rect.w)
    const g3 = d.rect.x - (c.rect.x + c.rect.w)
    expect(g1).toBeCloseTo(g2, 1)
    expect(g2).toBeCloseTo(g3, 1)
  })
})
