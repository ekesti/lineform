import { describe, expect, test } from 'bun:test'

import {
  LINEFORM_THEMES,
  colorClass,
  compileLineform,
  resolveColor,
} from '#src'
import type { LineformScene, PlannedPart, Point, Rect } from '#src'
import { segmentIntersectsRect } from '#src/route/geom'

const ETCH_ISO_6TIER = `
title "Etch 6-Tier Isometric Stack"
projection iso
origin [11, 17]

manual {
  os: box "OS · sys/* · native/*" at=[0, 0] size=[9, 7] z=0 fill=solid
  l0: box "L0 · gfx/* · gpu/*" at=[0, 0] size=[9, 7] z=3.2 fill=hatch
  l1: box "L1 · motion · internal/rt" at=[0, 0] size=[9, 7] z=6.4 accent
  l2: box "L2 · ui · ui/uitest" at=[0, 0] size=[9, 7] z=9.6 fill=grid
  l3: box "L3 · kit/*" at=[0, 0] size=[9, 7] z=12.8 fill=dots
  app: box "Application" at=[0, 0] size=[9, 7] z=16
}

l3 -> l1 at=[8.2, 2.2] style=signal
l3 -> l0 at=[8.2, 4.0] style=signal
l3 -> os at=[8.2, 5.8] style=signal

note app "Composes any public layer" side=e
note l3 "Public imports only — zero internal/*" side=e
note l2 "Retained arena, scopes, layout, segments" side=e
note l1 "ChannelBank, HitIndex, DirtyGrid, Pacer" side=e
note l0 "GPUScene, RDGCompiler, Metal/D3D12/VK/SW" side=e
note os "etch, sys/*, native/*, i18n" side=e

dim [1.5, 7] .. [1.5, 22] "imports only point down" offset=0
`

const ETCH_TIMELINE_120HZ = `
title "Etch 120Hz 3-Frame Timeline"

lanes ticks=[0, 8.3, 16.6, 25] {
  lane "Input" {
    in1: bar "click" from=0.5 to=3.5
    in2: bar "scroll" from=8.8 to=12.2
    idle_in: region "settled" from=17.2 to=24.6
  }
  lane "Your Go code" {
    ui1: bar "rebuild" note="one scope" from=2.8 to=6.8
    ui2: region "asleep" from=10.0 to=16.2
  }
  lane "Compositor" {
    c1: bar "springs" note="patch scene" from=5.2 to=8.0 accent
    c2: bar "scroll, hover" note="hit-test, step" from=11.0 to=14.6 accent
  }
  lane "GPU" {
    g1: bar "draw" from=6.8 to=8.2 fill=solid
    g2: bar "draw" note="damage only" from=13.6 to=16.4 fill=solid
    g3: bar "frees spare memory" note="idle reclaim" from=19.4 to=24.6
  }
}

in1 -> ui1 style=signal
ui1 -> c1 style=signal
c1 -> g1 style=signal
in2 -> c2 style=signal
c2 -> g2 style=signal

mark axis [11, 0.5] to=[11, 13.5]
dim [11, 0.4] .. [26, 0.4] "8.3 ms at 120 Hz" offset=0 accent
`

const ETCH_SEQUENCE_FRAME = `
title "Etch End-to-End Frame Lifecycle"

sequence {
  os: participant "OS / VSync" color=blue
  l1: participant "L1 Surface" color=accent
  l2: participant "L2 ui.Root" color=green
  rdg: participant "RDG Compiler" color=yellow
  gpu: participant "GPU Backend"

  os -> l1 "SurfaceEvent"
  alt "L1-only interaction" {
    l1 -> l1 "Route & step channels"
    l1 -> l1 "Patch scene & mark dirty"
  } else "State or structure change" {
    l1 -> l2 "Deliver event"
    l2 -> l2 "Rebuild, relayout & emit"
    l2 -> l1 "CommitScene"
  }
  alt "Idle" {
    l1 -> os "IdleSkip" style=dashed
  } else "Dirty" {
    l1 -> rdg "Resolve damage & cull"
    rdg -> rdg "Compile plan"
    rdg -> gpu "Render"
    gpu -> os "Present" style=dashed
  }
}
`

const ETCH_GPU_STATE_MACHINE = `
title "Etch GPU Backend Fallback State Machine"

auto dir=lr gap=3 {
  init: start "Start"
  startup: box "StartupGPU" color=blue
  active: box "ActiveGPU" color=green badge="HW"
  retry: box "SingleGPURetry" color=yellow
  sw: box "Software" color=red badge="SW"
  done: end "Done"

  init -> startup curve=smooth
  startup -> active "Init OK" curve=smooth color=green
  startup -> sw "Init failed" curve=smooth color=red
  active -> retry "ErrDeviceLost" curve=smooth color=yellow
  retry -> active "Recreate OK" curve=smooth color=green
  active -> sw "Early error" curve=smooth color=red
  retry -> sw "Retry failed" curve=smooth color=red
  sw -> done curve=smooth
}
`

const ETCH_IMPORT_DAG = `
title "Etch Tiered Package Import DAG"

row gap=3 align=center {
  cli: box "cmd/etch" note="dev · ctl · build"
  group core "imports point down · TestSemanticTierImportDAG" {
    col gap=2 align=center {
      kit: box "L3 · kit/*" note="control · edit · pane" fill=dots
      row gap=2 {
        etch: box "etch" note="App · Window · Flyout"
        ui: box "L2 · ui" note="Scope · State · Layout" accent
      }
      row gap=2 {
        sys: box "sys/* · i18n" note="menu · dialog · shell"
        motion: box "L1 · motion" note="specs · scroll" fill=grid
        native: box "native/*" note="OS stubs"
      }
      row gap=2 {
        gfx: box "L0 · gfx/*" note="geom · gpu · svg · text" fill=hatch
        gpu: box "GPU / OS" note="VK · DX · M · SW" fill=solid
      }
    }
  }
  uitest: box "ui/uitest" note="headless test" accent
}

cli -> core.etch "runs" style=dashed
uitest -> core.ui "drives" style=signal
core.kit -> core.etch
core.kit -> core.ui
core.etch -> core.sys
core.ui -> core.motion
core.sys -> core.gfx
core.motion -> core.gfx
core.motion -> core.sys style=dashed
core.native -> core.gpu style=dashed

dim core.w .. core.e "no internal/* imports from app or kit/*" offset=1.5 accent
`

const ETCH_PACKET_AND_RECORDS = `
title "Etch Wire Protocol & GPUScene Schema"

col gap=2.5 align=center {
  hdr: packet "ETCHFRM2 Frame Header" fields=["magic:16", "ver:8", "flags:8", "len:32", "crc:32"] color=accent
  row gap=4 align=start {
    scene: record "GPUScene" color=blue badge="SoA" fields=["draws: u32", "instances: u32", "damage: rect[]", "blur_passes: u16"]
    stats: record "FrameStats" color=green badge="120Hz" fields=["compile_ns: u64", "encode_ns: u64", "present_ns: u64", "uploaded: u64"]
  }
}

hdr -> scene.damage "frame payload"
scene.draws -> stats.encode_ns "draw count"
scene.instances -> stats.uploaded "staged bytes"
`

interface _ParityFixture {
  readonly name: string
  readonly source: string
}

const FIXTURES: readonly _ParityFixture[] = [
  { name: '1. Etch 6-Tier Isometric Stack', source: ETCH_ISO_6TIER },
  { name: '2. Etch 120Hz 3-Frame Timeline', source: ETCH_TIMELINE_120HZ },
  {
    name: '3. Etch Architecture Sequence Diagram',
    source: ETCH_SEQUENCE_FRAME,
  },
  {
    name: '4. Etch GPU Fallback State Machine',
    source: ETCH_GPU_STATE_MACHINE,
  },
  { name: '5. Etch Tiered Import DAG', source: ETCH_IMPORT_DAG },
  {
    name: '6. Etch Binary Protocol Packet & Schema Records',
    source: ETCH_PACKET_AND_RECORDS,
  },
]

function point_inside_canvas(pt: Point, scene: LineformScene): boolean {
  return (
    pt[0] >= -0.5 &&
    pt[0] <= scene.width + 0.5 &&
    pt[1] >= -0.5 &&
    pt[1] <= scene.height + 0.5
  )
}

function rect_inside_canvas(rect: Rect, scene: LineformScene): boolean {
  return (
    rect.x >= -0.5 &&
    rect.y >= -0.5 &&
    rect.x + rect.w <= scene.width + 0.5 &&
    rect.y + rect.h <= scene.height + 0.5
  )
}

function wire_intersects_other_part(
  points: readonly Point[],
  ends: readonly [string, string],
  parts: readonly PlannedPart[],
): string | undefined {
  const [fromId, toId] = ends
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]!
    const b = points[i + 1]!
    const hit = parts.find(
      (part) =>
        part.shape !== 'label' &&
        part.scopedId !== fromId &&
        part.scopedId !== toId &&
        segmentIntersectsRect(a, b, part.rect, 0.5),
    )
    if (hit) return hit.scopedId
  }
  return undefined
}

function collect_non_iso_wire_intersections(
  scene: LineformScene,
): string[] {
  if (scene.iso) return []
  const hits: string[] = []
  for (const wire of scene.wires) {
    if (wire.curve === 'smooth') continue
    const hit = wire_intersects_other_part(
      wire.points,
      wire.ends,
      scene.parts,
    )
    if (hit) hits.push(`${wire.id} -> ${hit}`)
  }
  return hits
}

function collect_part_clips(scene: LineformScene): string[] {
  return scene.parts
    .filter((part) => !part.plane && !rect_inside_canvas(part.rect, scene))
    .map((part) => `part:${part.scopedId}`)
}

function collect_wire_clips(scene: LineformScene): string[] {
  return scene.wires
    .filter((wire) =>
      wire.points.some((pt) => !point_inside_canvas(pt, scene)),
    )
    .map((wire) => `wire:${wire.id}`)
}

function collect_frame_clips(scene: LineformScene): string[] {
  return (scene.frames ?? [])
    .filter((frame) => !rect_inside_canvas(frame.rect, scene))
    .map((frame) => `frame:${frame.key}`)
}

function collect_canvas_clips(scene: LineformScene): string[] {
  return [
    ...collect_part_clips(scene),
    ...collect_wire_clips(scene),
    ...collect_frame_clips(scene),
  ]
}

describe('Etch parity & geometric regression suite', () => {
  test('re-exports ANSI color & theme helpers from public core entrypoint', () => {
    expect(resolveColor('green', false)).toBe('green')
    expect(resolveColor(undefined, true)).toBe('accent')
    expect(colorClass('yellow')).toBe('color-yellow')
    expect(LINEFORM_THEMES.cosmofi.dark.magenta).toBe('#C88DA5')
  })

  for (const fixture of FIXTURES) {
    test(`${fixture.name} compiles cleanly, obstacle-free, unclipped, and in < 10ms`, () => {
      // Warmup single compile to eliminate JIT first-run noise
      const warmup = compileLineform(fixture.source)
      expect(warmup.ok).toBe(true)

      const t0 = performance.now()
      const res = compileLineform(fixture.source)
      const elapsedMs = performance.now() - t0

      const errors = res.diagnostics.filter((d) => d.severity === 'error')
      expect(res.ok).toBe(true)
      expect(errors).toHaveLength(0)
      expect(res.svg).toStartWith('<svg ')
      expect(res.svg).toEndWith('</svg>')
      expect(collect_non_iso_wire_intersections(res.scene)).toEqual([])
      expect(collect_canvas_clips(res.scene)).toEqual([])
      expect(elapsedMs).toBeLessThan(process.env.CI ? 50 : 10)
    })
  }

  test('verifies fixture-specific structural semantics across all 6 Etch archetypes', () => {
    const iso = compileLineform(ETCH_ISO_6TIER)
    expect(iso.scene.iso).toBe(true)
    expect(iso.scene.parts).toHaveLength(6)
    expect(iso.scene.notes).toHaveLength(6)
    const noteXs = new Set(
      iso.scene.notes.map((n) => Math.round(n.anchor[0])),
    )
    expect(noteXs.size).toBe(1)

    const seq = compileLineform(ETCH_SEQUENCE_FRAME)
    expect(seq.scene.lifelines).toHaveLength(5)
    expect(seq.scene.frames).toHaveLength(2)
    expect(seq.svg).toContain('L1-only interaction')
    expect(seq.svg).toContain('State or structure change')

    const sm = compileLineform(ETCH_GPU_STATE_MACHINE)
    expect(sm.scene.analysis.hasSmoothCurves).toBe(true)
    expect(sm.svg).toContain('color-green')
    expect(sm.svg).toContain('color-yellow')
    expect(sm.svg).toContain('color-red')

    const pkt = compileLineform(ETCH_PACKET_AND_RECORDS)
    expect(pkt.svg).toContain('is-packet')
    expect(pkt.svg).toContain('is-record')
    expect(pkt.svg).toContain('ETCHFRM2 Frame Header')
  })
})
