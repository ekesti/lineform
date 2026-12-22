import { describe, expect, test } from 'bun:test'

import {
  applyFix,
  compileLineform,
  compileLineformSvg,
  createInteractionState,
  getInspectorInfo,
  getInteractionSnapshot,
  goToStep,
  nextStep,
  pinPart,
  setTraceMode,
} from '../src'
import type { LineformSpec, Diagnostic, PlannedPart, Rect } from '../src'
import { segmentIntersectsRect } from '../src/route'

function find_part(parts: readonly PlannedPart[], id: string): PlannedPart {
  const part = parts.find((p) => p.scopedId === id || p.shortId === id)
  if (!part) throw new Error(`Missing part '${id}'`)
  return part
}

function shrink_rect(rect: Rect, pad: number): Rect {
  return {
    x: rect.x + pad,
    y: rect.y + pad,
    w: Math.max(0, rect.w - pad * 2),
    h: Math.max(0, rect.h - pad * 2),
  }
}

function assert_ids_in_svg(
  svg: string,
  parts: readonly PlannedPart[],
  wireIds: readonly string[],
): void {
  for (const part of parts) {
    expect(svg).toContain(`data-lf-id="${part.scopedId}"`)
  }
  for (const id of wireIds) {
    expect(svg).toContain(`data-lf-wire="${id}"`)
  }
}

function assert_wire_avoids_part(
  points: readonly (readonly [number, number])[],
  part: PlannedPart,
): void {
  const inner = shrink_rect(part.rect, 2)
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i]!
    const p1 = points[i + 1]!
    expect(segmentIntersectsRect(p0, p1, inner)).toBe(false)
  }
}

function assert_no_wire_hits_unrelated_parts(
  parts: readonly PlannedPart[],
  wires: readonly {
    readonly ends: readonly [string, string]
    readonly points: readonly (readonly [number, number])[]
  }[],
): void {
  for (const wire of wires) {
    const [fromId, toId] = wire.ends
    for (const part of parts) {
      if (part.scopedId === fromId || part.scopedId === toId) continue
      assert_wire_avoids_part(wire.points, part)
    }
  }
}

function apply_all_fixes(
  source: string,
  diagnostics: readonly Diagnostic[],
): string {
  const withFix = diagnostics
    .filter(
      (
        d,
      ): d is Diagnostic & {
        readonly fix: NonNullable<Diagnostic['fix']>
      } => Boolean(d.fix),
    )
    .toSorted((a, b) => b.fix.span.start.offset - a.fix.span.start.offset)
  let current = source
  for (const diag of withFix) {
    current = applyFix(current, diag.fix)
  }
  return current
}

const CI_SCALE = process.env.CI ? 5 : 1

describe('compileLineform — end-to-end pipeline', () => {
  test('1. request lifecycle: row + group + auto + col + ports + dim + note + 3 steps + interaction trace', () => {
    const dsl = `
@title "Request Lifecycle"
@variant draft

row gap=2 align=center {
  client: box "Client" href="https://example.com/client"
  edge: group "Edge Layer" badge="TLS" {
    auto dir=tb gap=1 {
      waf: box "WAF"
      cdn: box "CDN"
      auth: box "Auth"
      waf -> cdn
      cdn -> auth
    }
  }
  col gap=1.5 align=center {
    api: box "API" ports=[in, db, err] detail="REST gateway"
    db: store "Postgres" fill=hatch
  }
}

client -> edge.waf "HTTPS"
edge.auth -> api.in "JWT"
api.db -> db "SQL"

dim client::w .. api::e "request path"
note api side=n "Primary handler" n=1

@step "Ingress" focus=[client, edge.waf] wires=[client->edge.waf] caption="Client hits edge WAF"
@step "Auth & Routing" focus=[edge.cdn, edge.auth, api] wires=[edge.waf->edge.cdn, edge.cdn->edge.auth, edge.auth->api.in]
@step "Persistence" focus=[api, db] wires=[api.db->db]
`

    const result = compileLineform(dsl, { idPrefix: 'req' })

    expect(result.ok).toBe(true)
    expect(
      result.diagnostics.filter((d) => d.severity === 'error'),
    ).toHaveLength(0)

    const { scene, svg } = result
    expect(svg.startsWith('<svg ')).toBe(true)
    expect(svg.endsWith('</svg>')).toBe(true)
    expect(svg).toContain('href="https://example.com/client"')

    // <defs> pruning: hatch + arrow + dot (for note) are used; unused defs are pruned
    expect(svg).toContain('id="req-hatch"')
    expect(svg).toContain('id="req-arrow"')
    expect(svg).toContain('id="req-dot"')
    expect(svg).not.toContain('id="req-dots"')
    expect(svg).not.toContain('id="req-grid"')
    expect(svg).not.toContain('id="req-accent"')
    expect(svg).not.toContain('id="req-arrow-accent"')

    // All parts & wires have data-lf-id / data-lf-wire
    assert_ids_in_svg(
      svg,
      scene.parts,
      scene.wires.map((w) => w.id),
    )

    // Dim and note rendered inside viewBox bounds
    expect(scene.dims).toHaveLength(1)
    expect(scene.notes).toHaveLength(1)
    expect(svg).toContain('lf-dim')
    expect(svg).toContain('Primary handler')
    const [note] = scene.notes
    expect(note!.anchor[1]).toBeGreaterThanOrEqual(0)
    expect(note!.anchor[1]).toBeLessThanOrEqual(scene.height)

    // Interaction state machine traces full downstream path:
    // client -> edge.waf -> edge.cdn -> edge.auth -> api -> db
    let state = createInteractionState(scene)
    state = pinPart(state, 'client')
    state = setTraceMode(state, 'downstream')
    const snap = getInteractionSnapshot(state)
    expect(snap.activeParts.has('client')).toBe(true)
    expect(snap.activeParts.has('edge.waf')).toBe(true)
    expect(snap.activeParts.has('edge.cdn')).toBe(true)
    expect(snap.activeParts.has('edge.auth')).toBe(true)
    expect(snap.activeParts.has('api')).toBe(true)
    expect(snap.activeParts.has('db')).toBe(true)
    expect(snap.activeWires.size).toBe(5)

    // Inspector metadata works on api
    const info = getInspectorInfo(scene, 'api')
    expect(info?.detail).toBe('REST gateway')
    expect(info?.incoming).toHaveLength(1)
    expect(info?.outgoing).toHaveLength(1)

    // Walkthrough steps match resolved wires
    expect(scene.steps).toHaveLength(3)
    expect(scene.steps[0]!.wires.length).toBe(1)
    expect(scene.steps[1]!.wires.length).toBe(3)
    expect(scene.steps[2]!.wires.length).toBe(1)

    const step0 = getInteractionSnapshot(
      goToStep(createInteractionState(scene), 0),
    )
    expect(step0.activeParts.has('client')).toBe(true)
    expect(step0.activeParts.has('edge.waf')).toBe(true)
    expect(step0.activeWires.size).toBe(1)

    const step1 = getInteractionSnapshot(
      nextStep(goToStep(createInteractionState(scene), 0)),
    )
    expect(step1.activeParts.has('api')).toBe(true)
    expect(step1.activeWires.size).toBe(3)
  })

  test('2. manual + nested auto + relative anchors + obstacle-free wires', () => {
    const dsl = `
manual {
  host: box "Host" at=[0, 0]
  pool: group "Worker Pool" right_of=host {
    auto dir=lr gap=1.5 {
      q: bus "Queue"
      w1: box "Worker 1"
      w2: box "Worker 2"
      q -> w1
      q -> w2
    }
  }
  mon: box "Monitor" below=pool align=center
}

host -> pool.q
mon -> host
`

    const result = compileLineform(dsl)
    expect(result.ok).toBe(true)
    expect(
      result.diagnostics.filter((d) => d.severity === 'error'),
    ).toHaveLength(0)

    const { scene } = result
    const host = find_part(scene.parts, 'host')
    const mon = find_part(scene.parts, 'mon')
    const pool = find_part(scene.groups, 'pool')

    // pool sits cleanly to the right of host
    expect(pool.rect.x).toBeGreaterThan(host.rect.x + host.rect.w)
    // mon sits cleanly below pool, roughly centered horizontally on pool
    expect(mon.rect.y).toBeGreaterThan(pool.rect.y + pool.rect.h)
    const poolCx = pool.rect.x + pool.rect.w / 2
    const monCx = mon.rect.x + mon.rect.w / 2
    expect(Math.abs(monCx - poolCx)).toBeLessThanOrEqual(20)

    // Wires do not intersect unrelated obstacle boxes
    assert_no_wire_hits_unrelated_parts(scene.parts, scene.wires)
  })

  test('3. isometric stack with nested row inside plate + vertical risers', () => {
    const dsl = `
@projection iso

stack dz=3 {
  bottom: plate "Storage" {
    row gap=1 {
      pg: store "PG"
      s3: store "S3"
    }
  }
  top: plate "Compute" {
    row gap=1 {
      web: box "Web"
      jobs: box "Jobs"
      web -> jobs
    }
  }
}

top.web -> bottom.pg
top.jobs -> bottom.s3
`

    const result = compileLineform(dsl)
    expect(result.ok).toBe(true)
    expect(
      result.diagnostics.filter((d) => d.severity === 'error'),
    ).toHaveLength(0)

    const { scene, svg } = result
    expect(scene.iso).toBe(true)
    expect(svg).toContain('is-iso')

    const bottomPlate = find_part(scene.parts, 'bottom')
    const topPlate = find_part(scene.parts, 'top')
    const web = find_part(scene.parts, 'top.web')
    const pg = find_part(scene.parts, 'bottom.pg')

    // Plates and nested children carry isometric plane transforms
    expect(bottomPlate.plane).toBeDefined()
    expect(topPlate.plane).toBeDefined()
    expect(web.plane).toBeDefined()
    expect(pg.plane).toBeDefined()
    expect(topPlate.z).toBeGreaterThan(bottomPlate.z ?? 0)
    expect(web.z).toBe(topPlate.z)
    expect(pg.z).toBe(bottomPlate.z)

    // SVG renders plane transforms on both plates and nested children
    expect(svg).toContain('data-lf-id="top.web"')
    expect(svg).toContain('data-lf-id="bottom.pg"')
    expect(svg).toContain(`transform="${topPlate.plane}"`)
    expect(svg).toContain(`transform="${bottomPlate.plane}"`)

    // Risers carry under Z-order targeting enclosing upper plate ('top')
    // and interleave strictly between bottom plate children and top plate
    const risers = scene.wires.filter((w) => w.under !== undefined)
    expect(risers).toHaveLength(2)
    for (const riser of risers) {
      expect(riser.under).toBe('top')
    }
    const bottomPgIdx = svg.indexOf('data-lf-id="bottom.pg"')
    const firstRiserIdx = svg.indexOf(`data-lf-wire="${risers[0]!.id}"`)
    const topPlateIdx = svg.indexOf('data-lf-id="top"')
    expect(bottomPgIdx).toBeGreaterThan(-1)
    expect(firstRiserIdx).toBeGreaterThan(bottomPgIdx)
    expect(firstRiserIdx).toBeLessThan(topPlateIdx)

    // Same-plane wire on top plate renders AFTER top plate (not hidden under it)
    const samePlaneWire = scene.wires.find((w) => w.under === undefined)
    expect(samePlaneWire).toBeDefined()
    const samePlaneIdx = svg.indexOf(`data-lf-wire="${samePlaneWire!.id}"`)
    expect(samePlaneIdx).toBeGreaterThan(topPlateIdx)
  })

  test('4. timeline lanes: calibrated axis mark and bar spans render cleanly', () => {
    const dsl = `
lanes ticks=[0, 2, 4, 6, 8] {
  lane "Client" {
    dns: bar "DNS" from=0 to=1.5
    tls: bar "TLS" from=1.5 to=3
  }
  lane "Server" {
    exec: bar "Execute" from=3 to=6.5 accent
    flush: bar "Flush" from=6.5 to=8
  }
}
`

    const result = compileLineform(dsl)
    expect(result.ok).toBe(true)
    expect(
      result.diagnostics.filter((d) => d.severity === 'error'),
    ).toHaveLength(0)

    const { scene, svg } = result
    const axisMarks = scene.marks.filter((m) => m.kind === 'axis')
    expect(axisMarks.length).toBe(1)
    expect(axisMarks[0]!.ticks.length).toBeGreaterThanOrEqual(5)

    // Bars and axis ticks rendered cleanly
    expect(svg).toContain('is-axis')
    expect(svg).toContain('lf-tick')
    expect(svg).toContain('is-bar')
    expect(svg).toContain('DNS')
    expect(svg).toContain('Execute')

    const dns = find_part(scene.parts, 'dns')
    const tls = find_part(scene.parts, 'tls')
    const exec = find_part(scene.parts, 'exec')
    expect(tls.rect.x).toBeGreaterThan(dns.rect.x)
    expect(exec.rect.y).toBeGreaterThan(dns.rect.y)
  })

  test('5. all 4 variants render distinct styles and sketch is byte-deterministic', () => {
    const dsl = `
@seed 42
row gap=2 {
  a: box "Alpha" fill=hatch
  b: chip "Beta" accent
}
a -> b "link"
`

    const draft = compileLineform(dsl, { variant: 'draft', idPrefix: 'v' })
    const sketch1 = compileLineform(dsl, {
      variant: 'sketch',
      idPrefix: 'v',
    })
    const sketch2 = compileLineform(dsl, {
      variant: 'sketch',
      idPrefix: 'v',
    })
    const technical = compileLineform(dsl, {
      variant: 'technical',
      idPrefix: 'v',
    })
    const minimal = compileLineform(dsl, {
      variant: 'minimal',
      idPrefix: 'v',
    })

    expect(draft.ok).toBe(true)
    expect(sketch1.ok).toBe(true)
    expect(technical.ok).toBe(true)
    expect(minimal.ok).toBe(true)

    // Deterministic sketch output
    expect(sketch1.svg).toBe(sketch2.svg)

    // Distinct variant classes & features
    expect(draft.svg).toContain('lf-variant-draft')
    expect(draft.svg).toContain('lf-paper')
    expect(draft.svg).not.toContain('lf-margin-ticks')

    expect(sketch1.svg).toContain('lf-variant-sketch')
    expect(sketch1.svg).toContain('lf-paper')
    expect(sketch1.svg).toContain(' Q ')

    expect(technical.svg).toContain('lf-variant-technical')
    expect(technical.svg).toContain('lf-margin-ticks')

    expect(minimal.svg).toContain('lf-variant-minimal')
    expect(minimal.svg).not.toContain('lf-paper')

    // All 4 produce distinct SVG markup
    const unique = new Set([
      draft.svg,
      sketch1.svg,
      technical.svg,
      minimal.svg,
    ])
    expect(unique.size).toBe(4)
  })

  test('6. agent self-healing loop: typo wire target + unknown port auto-fixed via applyFix', () => {
    const brokenDsl = `
row gap=2 {
  client: box "Client"
  api: box "API" ports=[in, db, err]
  db: store "DB"
}
clinet -> api.in
api.dbb -> db
`

    const first = compileLineform(brokenDsl)
    expect(first.ok).toBe(false)

    const errors = first.diagnostics.filter((d) => d.severity === 'error')
    expect(errors.length).toBe(2)
    expect(errors.some((d) => d.code === 'LF2003' && Boolean(d.fix))).toBe(
      true,
    )
    expect(errors.some((d) => d.code === 'LF2004' && Boolean(d.fix))).toBe(
      true,
    )

    const healedDsl = apply_all_fixes(brokenDsl, errors)
    expect(healedDsl).toContain('client -> api.in')
    expect(healedDsl).toContain('api.db -> db')

    const second = compileLineform(healedDsl)
    expect(second.ok).toBe(true)
    expect(
      second.diagnostics.filter((d) => d.severity === 'error'),
    ).toHaveLength(0)
  })

  test('7. full end-to-end 30-node DSL compilation finishes in under 15ms', () => {
    const lines: string[] = ['row gap=2 {']
    for (let g = 0; g < 3; g += 1) {
      lines.push(`  g${g}: group "Tier ${g}" {`)
      lines.push(`    auto dir=tb gap=1 {`)
      for (let n = 0; n < 10; n += 1) {
        const id = `n${g}_${n}`
        lines.push(`      ${id}: box "Svc ${g}.${n}"`)
      }
      for (let n = 0; n < 9; n += 1) {
        lines.push(`      n${g}_${n} -> n${g}_${n + 1}`)
      }
      lines.push('    }')
      lines.push('  }')
    }
    lines.push('}')
    for (let n = 0; n < 10; n += 2) {
      lines.push(`g0.n0_${n} -> g1.n1_${n}`)
      lines.push(`g1.n1_${n} -> g2.n2_${n}`)
    }
    const dsl = lines.join('\n')

    // Warm up JIT once
    const warmup = compileLineform(dsl)
    expect(warmup.ok).toBe(true)
    expect(warmup.scene.parts.length).toBe(30)

    const start = performance.now()
    const result = compileLineform(dsl)
    const elapsed = performance.now() - start

    expect(result.ok).toBe(true)
    expect(result.svg).toContain('</svg>')
    expect(elapsed).toBeLessThan(15 * CI_SCALE)
  })

  test('supports structured LineformSpec input and compileLineformSvg helper', () => {
    const spec: LineformSpec = {
      title: 'Structured Spec',
      nodes: [
        {
          nodeType: 'container',
          layout: 'row',
          gap: 2,
          children: [
            { nodeType: 'shape', id: 'src', shape: 'box', label: 'Source' },
            { nodeType: 'shape', id: 'dst', shape: 'store', label: 'Sink' },
          ],
        },
      ],
      wires: [{ from: 'src', to: 'dst', label: 'stream' }],
    }

    const result = compileLineform(spec, { inlineStyles: true })
    expect(result.ok).toBe(true)
    expect(result.svg).toContain('<style>')
    expect(result.svg).toContain('Source')
    expect(result.svg).toContain('Sink')

    const svgOnly = compileLineformSvg(spec, { inlineStyles: true })
    expect(svgOnly).toBe(result.svg)
  })

  test('8. compiles v0.2.0 ABCDE features end-to-end (@style, :: field sides, structured records/packets, fan-out, dashed arrows, scoped annotations)', () => {
    const dsl = `
@title "v0.2.0 Full Stack"
@caption "REV 0.2"
@style svc {
  color=blue
  badge="SVC"
}

col gap=2.5 align=center {
  row gap=3 align=center {
    users: record "Users" color=green {
      id: "uuid" badge="PK" color=yellow
      email: "text"
    }
    sessions: record "Sessions" color=cyan {
      id: "uuid" badge="PK"
      user_id: "uuid" color=yellow
    }
    note users "Primary key" side=w
    dim users.id::e .. sessions.user_id::w "fk" offset=-1.5
  }
  row gap=2 {
    entry: start
    api: box "API" use=svc sub="REST"
    w1: box "Worker 1" use=svc
    w2: box "Worker 2" use=svc color=magenta
    done: end
  }
  pkt: packet "Frame" color=accent {
    ver: 4 color=blue badge="V2"
    flags: 4 color=yellow
    len: 16
  }
}

users.id::e -> sessions.user_id::w "1:N"
entry -> api "init" -> [w1, w2] "dispatch"
[w1, w2] --> done "finish"
`
    const result = compileLineform(dsl)
    expect(result.ok).toBe(true)
    expect(
      result.diagnostics.filter((d) => d.severity === 'error'),
    ).toHaveLength(0)
    expect(result.scene.caption).toBe('REV 0.2')
    expect(result.svg).toContain('PK')
    expect(result.svg).toContain('V2')
    expect(result.svg).toContain('Primary key')
    expect(result.svg).toContain('color-magenta')
    expect(result.scene.wires.some((w) => w.style === 'dashed')).toBe(true)

    // users.id::e and sessions.user_id::w attach to exact field-row sides on both wire and dim
    const usersPart = find_part(result.scene.parts, 'users')
    const sessionsPart = find_part(result.scene.parts, 'sessions')
    const fkWire = result.scene.wires.find((w) => w.label === '1:N')!
    expect(fkWire.points[0]![0]).toBeCloseTo(
      usersPart.rect.x + usersPart.rect.w,
      1,
    )
    expect(fkWire.points.at(-1)![0]).toBeCloseTo(sessionsPart.rect.x, 1)
    expect(result.scene.dims[0]!.extensions[0]![0][0]).toBeCloseTo(
      fkWire.points[0]![0],
      1,
    )
    expect(result.scene.dims[0]!.extensions[0]![0][1]).toBeCloseTo(
      fkWire.points[0]![1],
      1,
    )
    expect(result.scene.notes[0]!.part).toBe('users')
  })
})
