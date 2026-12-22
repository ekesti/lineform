import { describe, expect, test } from 'bun:test'

import { compile } from '#src/compile'
import type { PlannedPart, PlannedWire, LineformScene } from '#src/ir'
import {
  ISO_STORE_LIFT,
  UNIT,
  auditIsoRisers,
  auditSceneCollisions,
  hasRiserFootprintOverlap,
  wirePillRect,
} from '#src/route'
import type { SceneCollisionReport } from '#src/route'

function must<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error(`Expected ${label}`)
  return value
}

function find_part(scene: LineformScene, id: string): PlannedPart {
  return must(
    scene.parts.find((p) => p.scopedId === id) ??
      scene.groups.find((g) => g.scopedId === id),
    `part ${id}`,
  )
}

function find_wire(
  scene: LineformScene,
  from: string,
  to: string,
): PlannedWire {
  return must(
    scene.wires.find((w) => w.ends[0] === from && w.ends[1] === to),
    `wire ${from} -> ${to}`,
  )
}

function audit_scene(scene: LineformScene): SceneCollisionReport {
  return auditSceneCollisions(
    scene.wires,
    scene.parts,
    scene.groups,
    undefined,
    {
      notes: scene.notes,
      dims: scene.dims,
      frames: scene.frames,
      portLabels: scene.portLabels,
      iso: scene.iso,
    },
  )
}

function compile_clean(dsl: string): {
  readonly scene: LineformScene
  readonly report: SceneCollisionReport
} {
  const { scene, diagnostics } = compile(dsl)
  const errors = diagnostics.filter((d) => d.severity === 'error')
  expect(errors).toEqual([])
  return { scene, report: audit_scene(scene) }
}

describe('Exhaustive 12-class scene collision auditor — zero blind spots', () => {
  test('Item 1: compiled parts emit neither chrome nor shadow fields', () => {
    const { scene, report } = compile_clean(`
row gap=2 {
  a: box "Ingress" color=blue
  b: group "Core" {
    c: box "Worker" accent
  }
}
a -> b.c "rpc"
`)
    expect(report.totalSeverity).toBe(0)
    for (const part of scene.parts) {
      expect('chrome' in part).toBe(false)
      expect('shadow' in part).toBe(false)
    }
  })

  test('detects synthetic 2D plan part-vs-part overlap', () => {
    const { scene } = compile_clean(`
row gap=2 {
  a: box "Alpha"
  b: box "Beta"
}
`)
    const a = find_part(scene, 'a')
    const b = find_part(scene, 'b')
    const overlapping: PlannedPart[] = [
      a,
      { ...b, rect: { ...b.rect, x: a.rect.x + 12, y: a.rect.y + 6 } },
    ]
    const report = auditSceneCollisions([], overlapping, [])
    expect(report.totalSeverity).toBeGreaterThan(0)
    expect(report.partCollisions).toHaveLength(1)
    expect(report.partCollisions[0]?.reason).toBe('plan-overlap')
  })

  test('detects synthetic isometric same-Z plane overlap and 2.5D lifted screen overlap', () => {
    const { scene } = compile_clean(`
@projection iso
manual {
  back: box "Back" at=[4, 0.5] size=[3.4, 2.2] z=0 depth=0.5 color=yellow
  front: box "Front" at=[12, 4] size=[3.8, 3.2] z=0 depth=2.6 wall=layered accent
}
`)
    const back = find_part(scene, 'back')
    const front = find_part(scene, 'front')

    const sameZParts: PlannedPart[] = [
      back,
      {
        ...front,
        rect: { ...front.rect, x: back.rect.x + 10, y: back.rect.y },
      },
    ]
    const sameZReport = auditSceneCollisions(
      [],
      sameZParts,
      [],
      undefined,
      { iso: true },
    )
    expect(sameZReport.partCollisions[0]?.reason).toBe('iso-plane-overlap')

    const screenClipped: PlannedPart[] = [
      back,
      {
        ...front,
        z: 0.6,
        rect: { ...front.rect, x: 7.2 * UNIT, y: 3.4 * UNIT },
      },
    ]
    const screenReport = auditSceneCollisions(
      [],
      screenClipped,
      [],
      undefined,
      { iso: true },
    )
    expect(
      screenReport.partCollisions.some(
        (c) => c.reason === 'iso-screen-overlap',
      ),
    ).toBe(true)
  })

  test('detects upper isometric plate occluding nested lower child text (iso-text-occluded)', () => {
    const { report } = compile_clean(`
@projection iso
stack dz=3.0 {
  hw: plate "Hardware" color=yellow {
    nic: box "NIC" color=yellow
  }
  kernel: plate "Kernel" color=cyan {
    ebpf: box "eBPF" color=cyan
  }
}
`)
    expect(report.totalSeverity).toBeGreaterThan(0)
    expect(
      report.partCollisions.some(
        (c) =>
          c.partA === 'kernel' &&
          c.partB === 'hw.nic' &&
          c.reason === 'iso-text-occluded',
      ),
    ).toBe(true)
  })

  test('detects non-member part intersecting a group border (groupCollisions)', () => {
    const { scene } = compile_clean(`
row gap=3 {
  outside: box "Outside"
  grp: group "Cluster" {
    inside: box "Inside"
  }
}
`)
    const outside = find_part(scene, 'outside')
    const grp = find_part(scene, 'grp')
    const inside = find_part(scene, 'grp.inside')
    const shifted: PlannedPart = {
      ...outside,
      rect: { ...outside.rect, x: grp.rect.x - 10, y: grp.rect.y + 12 },
    }
    const report = auditSceneCollisions([], [shifted, inside], [grp])
    expect(report.totalSeverity).toBeGreaterThan(0)
    expect(report.groupCollisions).toHaveLength(1)
    expect(report.groupCollisions[0]?.partId).toBe('outside')
    expect(report.groupCollisions[0]?.groupId).toBe('grp')
  })

  test('detects label overflow, subtitle overflow, and icon-vs-text overlap (textCollisions)', () => {
    const { scene } = compile_clean(`
@symbol cpu path="M9 3v2m6-2v2M7 7h10v10H7Z" view_box="0 0 24 24"
row gap=2 {
  a: box "Short"
  b: box "Ok" sub="Sub"
  c: box "CPU" icon="cpu"
}
`)
    const a = find_part(scene, 'a')
    const b = find_part(scene, 'b')
    const c = find_part(scene, 'c')
    const broken: PlannedPart[] = [
      {
        ...a,
        label: 'UnreasonablyLongUnfittedHeadingText',
        rect: { ...a.rect, w: 72 },
      },
      {
        ...b,
        sub: 'ExtremelyLongSubtitleOverflowingBoxEdge',
        rect: { ...b.rect, w: 76 },
      },
      { ...c, label: 'KernelCore', rect: { ...c.rect, w: 68 } },
    ]
    const report = auditSceneCollisions([], broken, [])
    expect(report.totalSeverity).toBeGreaterThan(0)
    const reasons = report.textCollisions.map((t) => t.reason)
    expect(reasons).toContain('label-overflow')
    expect(reasons).toContain('sub-overflow')
    expect(reasons).toContain('icon-text-overlap')
  })

  test('detects sequence wire riding within 8px of frame closing border', () => {
    const { scene } = compile_clean(`
sequence {
  a: box "Leader"
  b: box "Follower"
  opt "new entries" {
    a -> b "append"
  }
  b -> a "ack"
}
`)
    const frame = must(scene.frames?.[0], 'opt frame')
    const ack = find_wire(scene, 'b', 'a')
    const flushY = frame.rect.y + frame.rect.h + 2
    const brokenAck: PlannedWire = {
      ...ack,
      points: [
        [ack.points[0]![0], flushY],
        [ack.points[1]![0], flushY],
      ],
      labelAt: [ack.labelAt![0], flushY - 10],
    }
    const wires = scene.wires.map((w) => (w.id === ack.id ? brokenAck : w))
    const report = auditSceneCollisions(wires, scene.parts, [], undefined, {
      frames: scene.frames,
    })
    expect(report.totalSeverity).toBeGreaterThan(0)
    expect(report.sequenceCollisions.some((c) => c.wireId === ack.id)).toBe(
      true,
    )
  })

  test('detects collinear/pin-colliding risers and floating mid-air risers outside footprints', () => {
    const { scene } = compile_clean(`
@projection iso
stack dz=3.2 {
  bot: plate "Bottom" size=[8, 6]
  mid: plate "Middle" size=[8, 6]
  top: plate "Top" size=[8, 6]
}
top -> mid
mid -> bot
`)
    const w0 = must(scene.wires[0], 'w0')
    const w1 = must(scene.wires[1], 'w1')
    const [sharedX] = w0.points[0]!
    const collidingPair: PlannedWire[] = [
      w0,
      {
        ...w1,
        points: [
          [sharedX + 4, w0.points[1]![1] + 4],
          [sharedX + 4, w1.points[1]![1]],
        ],
      },
    ]
    const collinearAudit = auditIsoRisers(collidingPair, scene.parts)
    expect(collinearAudit.some((r) => r.riserHits > 0)).toBe(true)

    const floatingRiser: PlannedWire = {
      ...w0,
      points: [
        [sharedX + 420, w0.points[0]![1]],
        [sharedX + 420, w0.points[1]![1]],
      ],
    }
    const anchorAudit = auditIsoRisers([floatingRiser], scene.parts)
    expect(anchorAudit).toHaveLength(1)
    expect(anchorAudit[0]?.anchorHits).toBeGreaterThan(0)
  })

  test('detects detached non-riser isometric wires and pill-over-part overlaps', () => {
    const { scene } = compile_clean(`
@projection iso
manual {
  a: box "Alpha" at=[0, 0] size=[4, 3] z=0 depth=1 wall=solid
  b: box "Beta" at=[8, 0] size=[4, 3] z=0 depth=1 wall=solid
  a -> b "link"
}
`)
    const w = must(scene.wires[0], 'a -> b')
    const detached: PlannedWire = {
      ...w,
      points: [
        [w.points[0]![0] + 180, w.points[0]![1] - 120],
        [w.points[1]![0] + 180, w.points[1]![1] - 120],
      ],
      labelAt: w.points[0]!,
    }
    const report = auditSceneCollisions(
      [detached],
      scene.parts,
      [],
      undefined,
      { iso: true },
    )
    expect(report.totalSeverity).toBeGreaterThan(0)
    expect(report.isoWireCollisions).toHaveLength(1)
    expect(report.isoWireCollisions[0]?.detachHits).toBeGreaterThan(0)
    expect(report.isoWireCollisions[0]?.pillHits).toBeGreaterThan(0)
  })

  test('rejects invalid passUnder wire with a bend inside an intervening part', () => {
    const { scene } = compile_clean(`
lanes {
  l1: lane "L1" {
    a: bar "A" from=2 to=6
  }
  l2: lane "L2" {
    mid: bar "Middle" from=1 to=8
  }
  l3: lane "L3" {
    b: bar "B" from=5 to=9
  }
}
l1.a -> l3.b
`)
    const mid = find_part(scene, 'l2.mid')
    const wire = find_wire(scene, 'l1.a', 'l3.b')
    const badPassUnder: PlannedWire = {
      ...wire,
      passUnder: true,
      points: [
        wire.points[0]!,
        [mid.rect.x + mid.rect.w / 2, mid.rect.y + mid.rect.h / 2],
        wire.points.at(-1)!,
      ],
    }
    const report = auditSceneCollisions([badPassUnder], scene.parts, [])
    expect(report.totalSeverity).toBeGreaterThan(0)
    expect(report.collidingWires).toHaveLength(1)
    expect(report.collidingWires[0]?.partHits).toBeGreaterThan(0)
  })
})

describe('Item 3 — sequence frame bottom border clearance', () => {
  test('Streaming Heartbeat ack wire and pill sit unmistakably clear below opt closing border', () => {
    const { scene, report } = compile_clean(`
@title "Streaming Heartbeat"

sequence gap=2.4 {
  leader: box "Leader" accent
  follower: box "Follower" color=cyan

  loop "every 200ms" {
    leader -> follower "heartbeat" color=blue
    opt "new entries" {
      leader -> follower "append" color=green
    }
    follower -> leader "ack" color=cyan
  }
}
`)
    expect(report.totalSeverity).toBe(0)
    expect(report.sequenceCollisions).toEqual([])
    const opt = must(
      scene.frames?.find((f) => f.kind === 'opt'),
      'opt frame',
    )
    const ack = find_wire(scene, 'follower', 'leader')
    const optBot = opt.rect.y + opt.rect.h
    expect(ack.points[0]![1] - optBot).toBeGreaterThanOrEqual(24)
    const ackPill = wirePillRect(
      must(ack.labelAt, 'ack labelAt'),
      ack.label,
    )
    expect(ackPill.y - optBot).toBeGreaterThanOrEqual(10)
  })

  test('OAuth2 and Distributed Lock nested frames clear subsequent wires with 0 collisions', () => {
    const { report } = compile_clean(`
@title "Distributed Lock & Lease Renewal"

sequence gap=2.5 {
  worker: box "Worker" color=blue
  coord: box "Coordinator" accent
  store: store "Object Store" fill=hatch color=green

  worker -> coord "Acquire(job_id)"
  alt "lease granted" {
    coord -> worker "Lease(ttl=30s)" color=green
    loop "every 10s" {
      worker -> worker "process batch"
      worker -> coord "Renew(token)" color=cyan
    }
    worker -> store "PutCheckpoint" color=green
    worker -> coord "Release(token)"
  } else "already held" {
    coord --> worker "ErrLocked" color=red
  }
}
`)
    expect(report.totalSeverity).toBe(0)
    expect(report.sequenceCollisions).toEqual([])
  })
})

describe('Items 4, 5, 6, 7, 8, 9 — isometric 3D elevation, riser separation & 3D connectors', () => {
  test('Item 4: raised depth/wall boxes lift upward from base z while plates drop downward', () => {
    const { scene, report } = compile_clean(`
@title "Upright Screens, Extruded Pedestals & Wall Finishes"
@projection iso
@grid iso dashed
@symbol cpu path="M9 3v2m6-2v2M9 19v2m6-2v2M3 9h2m-2 6h2m14-6h2m-2 6h2M7 7h10v10H7Z" view_box="0 0 24 24"

manual {
  editor: plate "Editor (xz)" plane=xz at=[0, 0] size=[5.4, 3.6] z=0 depth=0.35 fill=lines color=blue
  preview: plate "Preview (yz)" plane=yz at=[12.6, 0] size=[5.4, 3.6] z=0 depth=0.35 fill=lines color=cyan

  solid_cube: box "wall=solid" at=[0.4, 6.4] size=[3.8, 3] z=0 depth=2 wall=solid color=blue
  dots_ped: box "wall=dots" at=[6.4, 6.4] size=[3.8, 3] z=0 depth=1.8 wall=dots icon="cpu" accent
  layered_box: box "wall=layered" at=[12.4, 6.4] size=[4, 3] z=0 depth=2.2 wall=layered color=green

  editor --> solid_cube mid=dot color=blue
  solid_cube -> dots_ped mid=chevron accent
  dots_ped -> layered_box mid=chevron color=green
  preview --> layered_box mid=dot color=cyan
}
`)
    expect(report.totalSeverity).toBe(0)
    expect(report.textCollisions).toEqual([])
    expect(report.isoWireCollisions).toEqual([])
    expect(report.riserCollisions).toEqual([])
    expect(scene.wires.every((w) => !w.under)).toBe(true)

    const solid = find_part(scene, 'solid_cube')
    const dots = find_part(scene, 'dots_ped')
    const layered = find_part(scene, 'layered_box')
    expect(solid.lift).toBe(2 * UNIT)
    expect(solid.drop).toBeUndefined()
    expect(dots.lift).toBe(1.8 * UNIT)
    expect(dots.drop).toBeUndefined()
    expect(layered.lift).toBe(2.2 * UNIT)
    expect(layered.drop).toBeUndefined()

    const wSolidDots = find_wire(scene, 'solid_cube', 'dots_ped')
    const wDotsLayered = find_wire(scene, 'dots_ped', 'layered_box')
    expect(wSolidDots.points).toHaveLength(2)
    expect(wDotsLayered.points).toHaveLength(2)
  })

  test('Item 5: Layered Graphics stack separates all 6 chain & bypass risers >= 24px with 0 collisions', () => {
    const { scene, report } = compile_clean(`
@title "Layered Graphics & UI Architecture"
@projection iso

stack dz=3.2 {
  gpu: plate "L0 · gfx/* · gpu/*" size=[9, 7] fill=hatch color=green
  motion: plate "L1 · motion · runtime" size=[9, 7] accent
  ui: plate "L2 · ui · ui/uitest" size=[9, 7] fill=grid color=cyan
  kit: plate "L3 · kit/*" size=[9, 7] fill=dots color=blue
  app: plate "Application" size=[9, 7] fill=none
}

app -> kit style=signal
kit -> ui
kit -> [motion, gpu] style=signal
ui -> motion -> gpu

note app "Composes any public layer" side=e
note kit "Public imports only — zero internal/*" side=e
note ui "Retained arena, scopes, layout, segments" side=e
note motion "ChannelBank, HitIndex, DirtyGrid, Pacer" side=e
note gpu "GPULineformScene, RDGCompiler, Metal/VK/D3D12/SW" side=e
`)
    expect(report.totalSeverity).toBe(0)
    expect(report.riserCollisions).toEqual([])
    expect(scene.wires).toHaveLength(6)
    for (let i = 0; i < scene.wires.length; i += 1) {
      const a = scene.wires[i]!
      const aTop = Math.min(a.points[0]![1], a.points[1]![1])
      const aBot = Math.max(a.points[0]![1], a.points[1]![1])
      for (let j = i + 1; j < scene.wires.length; j += 1) {
        const b = scene.wires[j]!
        const bTop = Math.min(b.points[0]![1], b.points[1]![1])
        const bBot = Math.max(b.points[0]![1], b.points[1]![1])
        if (aTop < bBot + 10 && bTop < aBot + 10) {
          expect(
            Math.abs(a.points[0]![0] - b.points[0]![0]),
          ).toBeGreaterThanOrEqual(24)
        }
      }
    }
  })

  test('Items 6 & 9: Multi-Target Deployment routes non-overlapping cross-Z wires as attached 3D drop-elbows (zero floating risers)', () => {
    const { scene, report } = compile_clean(`
@title "Multi-Target Deployment Fan-Out"
@projection iso
@grid iso dashed
@symbol edge path="M12 2L2 7l10 5 10-5-10-5ZM2 17l10 5 10-5M2 12l10 5 10-5" view_box="0 0 24 24"
@symbol bolt path="M13 2L3 14h9l-1 8 10-12h-9l1-8Z" view_box="0 0 24 24"
@symbol server path="M4 4h16v6H4ZM4 14h16v6H4Z" view_box="0 0 24 24"

manual {
  bundle: plate "Portable Workflow Bundle" at=[5.2, 0.2] z=4.4 depth=0.5 accent {
    row gap=1.2 align=center {
      def: box "Definition" mono color=blue
      ir: box "IR Artifact" mono accent
    }
    def -> ir
  }

  edge_ped: box "Edge Workers" at=[0, 7.6] size=[4.4, 3.2] z=0 depth=1.6 wall=dots icon="edge" color=cyan
  fn_ped: box "Serverless" at=[7.2, 7.6] size=[4.4, 3.2] z=0 depth=1.6 wall=dots icon="bolt" color=blue
  self_ped: box "Self-Hosted" at=[14.4, 7.6] size=[4.6, 3.2] z=0 depth=1.6 wall=dots icon="server" color=green

  state_db: store "State Store" at=[7.6, 13.4] size=[3.6, 2.8] fill=hatch color=yellow
  runner_cube: box "Cluster Pod" at=[15, 13.2] size=[3.6, 3] z=0 depth=2.2 wall=solid color=magenta

  bundle --> edge_ped style=dotted mid=dot color=cyan
  bundle --> fn_ped style=dotted mid=dot color=blue
  bundle --> self_ped style=dotted mid=dot color=green
  fn_ped -> state_db color=yellow
  self_ped -> runner_cube color=magenta
}
`)
    expect(report.totalSeverity).toBe(0)
    expect(report.riserCollisions).toEqual([])
    expect(report.isoWireCollisions).toEqual([])
    expect(report.textCollisions).toEqual([])
    expect(report.partCollisions).toEqual([])
    expect(scene.wires.every((w) => !w.under)).toBe(true)

    const bundle = find_part(scene, 'bundle')
    const fnPed = find_part(scene, 'fn_ped')
    const stateDb = find_part(scene, 'state_db')
    expect(hasRiserFootprintOverlap(bundle, fnPed)).toBe(false)
    expect(bundle.drop).toBe(0.5 * UNIT)
    expect(bundle.lift).toBeUndefined()
    expect(stateDb.lift).toBe(ISO_STORE_LIFT * UNIT)
  })

  test('Item 8: Virtual Clock labeled 3D stepped connectors attach cleanly and clear all part silhouettes', () => {
    const { scene, report } = compile_clean(`
@title "Real vs. Virtual Clock Compression"
@projection iso
@grid iso dashed
@symbol clock path="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 4v6l4 2" view_box="0 0 24 24"

manual {
  t0: box "t = 0s" mono at=[0, 5.4] size=[3.4, 2.4] z=0 depth=0.6 wall=solid color=blue
  step1: box "Wait 6h" at=[4.5, 0.2] size=[3.4, 2.2] z=0 depth=0.5 color=yellow
  step2: box "Wait 18h" at=[10.5, 0.2] size=[3.6, 2.2] z=0 depth=0.5 color=yellow
  vclock: box "Virtual Clock" at=[7.4, 5.0] size=[4.0, 3.2] z=0 depth=2.4 wall=layered icon="clock" accent
  t24: box "t = 24h" mono at=[15.2, 5.4] size=[3.6, 2.4] z=0 depth=0.6 wall=solid color=green

  t0 --> step1 style=dashed color=yellow
  step1 --> step2 style=dashed color=yellow
  step2 --> t24 style=dashed color=yellow
  t0 -> vclock "real time" mid=chevron accent
  vclock -> t24 "12ms test" mid=chevron color=green
}
`)
    expect(report.totalSeverity).toBe(0)
    expect(report.partCollisions).toEqual([])
    expect(report.isoWireCollisions).toEqual([])
    expect(report.textCollisions).toEqual([])
    expect(scene.wires.every((w) => !w.under)).toBe(true)

    const wReal = find_wire(scene, 't0', 'vclock')
    const wTest = find_wire(scene, 'vclock', 't24')
    expect(wReal.points).toHaveLength(2)
    expect(wTest.points).toHaveLength(2)
    expect(
      Math.hypot(
        wTest.labelAt![0] - wTest.midAt![0],
        wTest.labelAt![1] - wTest.midAt![1],
      ),
    ).toBeGreaterThanOrEqual(12)
  })

  test('composite plate expands to contain nested child when explicit size is smaller', () => {
    const { scene, report } = compile_clean(`
@projection iso
manual {
  overlay: plate "Live Policy" at=[0, 0] size=[5.2, 2.4] z=0 depth=0.35 color=magenta {
    rule: chip "Quota Guard" color=magenta
  }
}
`)
    expect(report.totalSeverity).toBe(0)
    const overlay = find_part(scene, 'overlay')
    const rule = find_part(scene, 'overlay.rule')
    expect(rule.rect.x).toBeGreaterThanOrEqual(overlay.rect.x)
    expect(rule.rect.x + rule.rect.w).toBeLessThanOrEqual(
      overlay.rect.x + overlay.rect.w,
    )
    expect(rule.rect.y + rule.rect.h).toBeLessThanOrEqual(
      overlay.rect.y + overlay.rect.h,
    )
  })
})

describe('Item 10 — calibrated axis auto-expansion & anchored card spacing', () => {
  test('2D Authoring Spectrum Axis auto-expands axis length so cards, group, and captions never overlap', () => {
    const { scene, report } = compile_clean(`
@title "2D Authoring Spectrum Axis"

manual {
  spectrum: axis stops=["Visual", "DSL", "Code"] arrow=both length=24 accent

  visual_card: box "Canvas Editor" fill=lines size=[5.6, 4.2] below=spectrum#visual gap=2.4 color=blue
  dsl_card: group "Lineform DSL" below=spectrum#dsl gap=2.4 accent {
    row gap=1 align=center {
      a: chip "In" color=blue
      b: chip "Out" accent
    }
    a -> b
  }
  code_card: box "TypeScript SDK" fill=lines size=[5.6, 4.2] below=spectrum#code gap=2.4 color=green

  visual_cap: label "Direct Manipulation" sub="Drag, pan & inspect" below=visual_card gap=0.9
  dsl_cap: label "Declarative Text" sub="Diffable & deterministic" below=dsl_card gap=0.9
  code_cap: label "Typed IR API" sub="Compile-time verified" below=code_card gap=0.9

  spectrum#visual --> visual_card style=dotted start=dot end=dot arrow=none color=blue
  spectrum#dsl --> dsl_card style=dotted start=dot end=dot arrow=none accent
  spectrum#code --> code_card style=dotted start=dot end=dot arrow=none color=green
}
`)
    expect(report.totalSeverity).toBe(0)
    expect(report.partCollisions).toEqual([])
    expect(report.groupCollisions).toEqual([])
    expect(report.textCollisions).toEqual([])

    const spectrum = find_part(scene, 'spectrum')
    const visual = find_part(scene, 'visual_card')
    const dsl = find_part(scene, 'dsl_card')
    const code = find_part(scene, 'code_card')
    expect(spectrum.rect.w).toBeGreaterThan(24 * UNIT)
    expect(
      dsl.rect.x - (visual.rect.x + visual.rect.w),
    ).toBeGreaterThanOrEqual(24)
    expect(code.rect.x - (dsl.rect.x + dsl.rect.w)).toBeGreaterThanOrEqual(
      24,
    )
  })
})

describe('Item 11 — smart pass-under orthogonal routing', () => {
  test('Render Pipeline Frame Trace routes main.layout -> gpu.upload as clean 1-bend passUnder L-route', () => {
    const { scene, report } = compile_clean(`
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
`)
    expect(report.totalSeverity).toBe(0)
    expect(report.collidingWires).toEqual([])
    const wire = find_wire(scene, 'main.layout', 'gpu.upload')
    expect(wire.passUnder).toBe(true)
    expect(wire.points.length).toBeLessThanOrEqual(3)
  })

  test('Interactive Edge-to-Core Service passUnder dodges sibling wire & SQL pill cleanly', () => {
    const { report } = compile_clean(`
@title "Interactive Edge-to-Core Service"
@port_labels
@layer obs "Observability" visible=false
@style telemetry { color=magenta layer=obs }

row gap=2.4 align=center {
  client: box "Client" color=blue
  edge: group "Edge Layer" badge="TLS 1.3" {
    auto dir=tb gap=1 {
      waf: box "WAF" color=yellow
      auth: box "Auth" color=cyan
      waf -> auth
    }
  }
  col gap=1.2 align=stretch {
    api: box "Core API" accent ports=[in, sql]
    db: store "Postgres" fill=hatch color=green
    metrics: chip "OTel Collector" use=telemetry
  }
}

client -> edge.waf "HTTPS"
edge.auth -> api.in "JWT"
api.sql -> db "SQL" color=green
edge.waf --> metrics "spans" use=telemetry
api --> metrics "metrics" use=telemetry
`)
    expect(report.totalSeverity).toBe(0)
    expect(report.collidingWires).toEqual([])
  })
})
