/**
 * Pure SVG geometry renderers for all 13 Blueprint part shapes (`box`,
 * `plate`, `store`, `bus`, `chip`, `circle`, `bar`, `label`, `region`,
 * `diamond`, `cards`, `record`, `packet`), 3D extruded isometric cylinders
 * & slabs, and sketch-variant outlines.
 */

import type {
  FieldEntry,
  Fill,
  PlannedPart,
  Point,
  Rect,
} from '../ir/index.ts'
import { escapeXml, fmt } from './escape.ts'
import {
  sketchCircle,
  sketchHatch,
  sketchLine,
  sketchRect,
} from './sketch.ts'
import { renderTextBlock, renderWordsInBox } from './text.ts'
import { toneClass } from './tone.ts'
import type { StyleVariantConfig } from './variants.ts'

/**
 * Minimal rendering context required by shape geometry builders.
 */
export interface GeometryContext {
  readonly prefix: string
  readonly variant: StyleVariantConfig
  readonly iso: boolean
}

const PATTERN_FILLS = new Set<Fill>(['hatch', 'dots', 'grid', 'accent'])

function patternUrl(fill: Fill, prefix: string): string | undefined {
  return PATTERN_FILLS.has(fill) ? `url(#${prefix}-${fill})` : undefined
}

function sanitizeClipKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9_-]/g, '-')
}

function renderSketchFill(
  rect: Rect,
  accent: boolean,
  rand: () => number,
  clipId?: string,
): string {
  const d = sketchHatch(
    rect.x + 2,
    rect.y + 2,
    rect.w - 4,
    rect.h - 4,
    rand,
  )
  if (!d) return ''
  const cls = accent ? 'bp-hatch is-accent' : 'bp-hatch'
  const clip = clipId ? ` clip-path="url(#${clipId})"` : ''
  return `<path class="${cls}" d="${d}"${clip} />`
}

function renderClippedSketchFill(
  clipId: string,
  clipShape: string,
  rect: Rect,
  accent: boolean,
  rand: () => number,
): string {
  const hatch = renderSketchFill(rect, accent, rand, clipId)
  if (!hatch) return ''
  return `<clipPath id="${clipId}">${clipShape}</clipPath>${hatch}`
}

/* ---------- 2D Affine Transform Parser (for 3D Iso Projections) ---------- */

type Matrix2D = readonly [number, number, number, number, number, number]

const IDENTITY_MATRIX: Matrix2D = [1, 0, 0, 1, 0, 0]

function mulMatrix(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ]
}

function rotateMatrix(deg: number): Matrix2D {
  const rad = (deg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return [cos, sin, -sin, cos, 0, 0]
}

function affineMatrix(nums: readonly number[]): Matrix2D {
  return nums.length >= 6
    ? [
        nums[0] as number,
        nums[1] as number,
        nums[2] as number,
        nums[3] as number,
        nums[4] as number,
        nums[5] as number,
      ]
    : IDENTITY_MATRIX
}

const MATRIX_PARSERS: Readonly<
  Record<string, (nums: readonly number[]) => Matrix2D>
> = {
  translate: (n) => [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0],
  scale: (n) => [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0],
  rotate: (n) => rotateMatrix(n[0] ?? 0),
  matrix: affineMatrix,
}

function tokenToMatrix(name: string, nums: readonly number[]): Matrix2D {
  const fn = MATRIX_PARSERS[name]
  return fn ? fn(nums) : IDENTITY_MATRIX
}

function parsePlaneMatrix(plane: string): Matrix2D {
  let mat: Matrix2D = IDENTITY_MATRIX
  const re = /([a-zA-Z]+)\(([^)]+)\)/g
  let match = re.exec(plane)
  while (match !== null) {
    const name = match[1] ?? ''
    const nums = (match[2] ?? '')
      .trim()
      .split(/[\s,]+/)
      .map(Number)
    mat = mulMatrix(mat, tokenToMatrix(name, nums))
    match = re.exec(plane)
  }
  return mat
}

function projectPoint(mat: Matrix2D, u: number, v: number): Point {
  return [
    mat[0] * u + mat[2] * v + mat[4],
    mat[1] * u + mat[3] * v + mat[5],
  ]
}

/**
 * Parses an SVG `transform` string (`translate`, `matrix`, `scale`,
 * `rotate`) into a point projector `(u, v) => [screenX, screenY]`.
 */
export function parsePlaneTransform(
  plane: string,
): (u: number, v: number) => Point {
  const mat = parsePlaneMatrix(plane)
  return (u: number, v: number): Point => projectPoint(mat, u, v)
}

/* ---------- 3D Extruded Isometric Cylinder (`store` in iso mode) --------- */

function isoLabelRadius(label: string | undefined): number {
  if (!label) return 0
  let longest = 0
  for (const line of label.split('\n')) {
    if (line.length > longest) longest = line.length
  }
  return (longest * 7.2 + 20) / 2
}

function isoCylinderMetrics(part: PlannedPart): {
  readonly cx: number
  readonly topY: number
  readonly botY: number
  readonly rx: number
  readonly ry: number
} {
  const { x, y, w, h } = part.rect
  const project = parsePlaneTransform(part.plane ?? '')
  const cx0 = x + w / 2
  const cy0 = y + h / 2
  const [bcx, bcy] = project(cx0, cy0)
  const pE = project(x + w, cy0)
  const pW = project(x, cy0)
  const pN = project(cx0, y)
  const pS = project(cx0, y + h)
  const projHalfW = (Math.abs(pE[0] - pW[0]) + Math.abs(pS[0] - pN[0])) / 2
  const baseRx = Math.max(20, Math.min(w * 0.56, projHalfW * 0.41))
  const maxSafeRx = Math.max(baseRx, projHalfW * 0.85)
  const rx = Math.max(
    baseRx,
    Math.min(maxSafeRx, isoLabelRadius(part.label)),
  )
  const ry = Math.max(9, Math.min(14, rx * 0.28))
  const cylH = Math.max(28, Math.min(54, h * 0.72))
  const botY = bcy + ry * 0.45
  return { cx: bcx, topY: botY - cylH, botY, rx, ry }
}

/**
 * Renders a true vertical 3D screen-space isometric cylinder for `store`
 * parts in isometric scenes (elliptical top cap lifted along `-Y`, vertical
 * walls, curved bottom arc, clipped hatch fill, and un-skewed label).
 */
export function renderIsoStore3D(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const { cx, topY, botY, rx, ry } = isoCylinderMetrics(part)
  const lx = cx - rx
  const rgtX = cx + rx
  const body = [
    `M ${fmt(lx)} ${fmt(topY)}`,
    `A ${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(rgtX)} ${fmt(topY)}`,
    `V ${fmt(botY)}`,
    `A ${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(lx)} ${fmt(botY)}`,
    'Z',
  ].join(' ')
  const pat = patternUrl(part.fill, ctx.prefix)
  const clipRect: Rect = {
    x: lx,
    y: topY - ry,
    w: rx * 2,
    h: botY - topY + ry * 2,
  }
  const clipId = `${ctx.prefix}-clip-${sanitizeClipKey(part.key)}`
  const fillEl =
    ctx.variant.handDrawn && part.fill === 'hatch'
      ? renderClippedSketchFill(
          clipId,
          `<path d="${body}" />`,
          clipRect,
          part.accent,
          rand,
        )
      : pat
        ? `<path class="bp-fill" d="${body}" fill="${pat}" />`
        : ''
  const topCap = `<ellipse class="bp-face bp-iso-cyl-top" cx="${fmt(cx)}" cy="${fmt(topY)}" rx="${fmt(rx)}" ry="${fmt(ry)}" />`
  const rim = `<path class="bp-store-cap" d="M ${fmt(lx)} ${fmt(topY)} A ${fmt(rx)} ${fmt(ry)} 0 0 0 ${fmt(rgtX)} ${fmt(topY)}" />`
  const wallTop = topY + ry
  const wallBottom = botY + ry * 0.6
  const wallH = Math.max(16, wallBottom - wallTop)
  const words = renderWordsInBox(
    part.label,
    part.note,
    {
      x: lx + 4,
      y: wallTop,
      w: Math.max(12, rx * 2 - 8),
      h: wallH,
      centerY: wallTop + wallH / 2,
    },
    'center',
  )
  return `<path class="bp-face bp-iso-cyl-body" d="${body}" />${fillEl}${topCap}${rim}${words}`
}

/* ---------- 3D Isometric Extruded Slabs (plates & iso boxes) ------------- */

const ISO_SLAB_RADIUS = 6

function unitXGradient(mat: Matrix2D): Point {
  const [a, , c] = mat
  const len = Math.hypot(a, c)
  return len > 1e-6 ? [a / len, c / len] : [1, 0]
}

function extremeCorner(
  rect: Rect,
  r: number,
  signA: number,
  signC: number,
): Point {
  const uc = signA >= 0 ? rect.x + rect.w - r : rect.x + r
  const vc = signC >= 0 ? rect.y + rect.h - r : rect.y + r
  return [uc, vc]
}

function isoSlabTangents(
  rect: Rect,
  mat: Matrix2D,
  r: number,
): { readonly left: Point; readonly right: Point } {
  const [gx, gy] = unitXGradient(mat)
  const [minUc, minVc] = extremeCorner(rect, r, -mat[0], -mat[2])
  const [maxUc, maxVc] = extremeCorner(rect, r, mat[0], mat[2])
  return {
    left: projectPoint(mat, minUc - r * gx, minVc - r * gy),
    right: projectPoint(mat, maxUc + r * gx, maxVc + r * gy),
  }
}

function isoSlabWallPath(left: Point, right: Point, drop: number): string {
  return [
    `M ${fmt(left[0])} ${fmt(left[1])}`,
    `L ${fmt(right[0])} ${fmt(right[1])}`,
    `V ${fmt(right[1] + drop)}`,
    `L ${fmt(left[0])} ${fmt(left[1] + drop)}`,
    'Z',
  ].join(' ')
}

function isoSlabEdgePath(left: Point, right: Point, drop: number): string {
  return `M ${fmt(left[0])} ${fmt(left[1])} V ${fmt(left[1] + drop)} M ${fmt(right[0])} ${fmt(right[1])} V ${fmt(right[1] + drop)}`
}

/**
 * Renders the 3D extruded slab beneath any isometric part (`plate` or
 * `box`) that carries `part.plane` and `part.drop`, matching the top face's
 * rounded corner radius (`rx="6"`) with tangent-continuous vertical side
 * walls and zero sharp corner protrusions.
 */
export function renderIsoSlab(part: PlannedPart): string {
  if (!part.plane || !part.drop) return ''
  const { x, y, w, h } = part.rect
  const r = Math.min(ISO_SLAB_RADIUS, w / 2, h / 2)
  const mat = parsePlaneMatrix(part.plane)
  const { left, right } = isoSlabTangents(part.rect, mat, r)
  const bottom = [
    `<g transform="translate(0 ${fmt(part.drop)})">`,
    `<g transform="${escapeXml(part.plane)}">`,
    `<rect class="bp-slab" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(r)}" />`,
    '</g></g>',
  ].join('')
  const wall = `<path class="bp-slab-wall" d="${isoSlabWallPath(left, right, part.drop)}" />`
  const edges = `<path class="bp-slab-edge" d="${isoSlabEdgePath(left, right, part.drop)}" />`
  return `${bottom}${wall}${edges}`
}

/* ---------- 2D Store (Cylinder) ------------------------------------------ */

function storeOutlinePath(rect: Rect): {
  readonly body: string
  readonly cap: string
} {
  const { x, y, w, h } = rect
  const rx = w / 2
  const ry = Math.min(10, Math.max(4, h * 0.14))
  const topY = y + ry
  const botY = y + h - ry
  const body = [
    `M ${fmt(x)} ${fmt(topY)}`,
    `A ${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x + w)} ${fmt(topY)}`,
    `V ${fmt(botY)}`,
    `A ${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x)} ${fmt(botY)}`,
    'Z',
  ].join(' ')
  const cap = `M ${fmt(x)} ${fmt(topY)} A ${fmt(rx)} ${fmt(ry)} 0 0 0 ${fmt(x + w)} ${fmt(topY)}`
  return { body, cap }
}

function renderStoreGeometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const { body, cap } = storeOutlinePath(part.rect)
  const pat = patternUrl(part.fill, ctx.prefix)
  const fillEl = pat
    ? `<path class="bp-fill" d="${body}" fill="${pat}" />`
    : ''
  const clipId = `${ctx.prefix}-clip-${sanitizeClipKey(part.key)}`
  const hatchOverlay =
    ctx.variant.handDrawn && part.fill === 'hatch'
      ? renderClippedSketchFill(
          clipId,
          `<path d="${body}" />`,
          part.rect,
          part.accent,
          rand,
        )
      : fillEl
  return [
    `<path class="bp-face" d="${body}" />`,
    hatchOverlay,
    `<path class="bp-store-cap" d="${cap}" />`,
  ].join('')
}

/* ---------- Circle & State Machine Initial/Terminal Markers -------------- */

function renderCircleFill(
  part: PlannedPart,
  ctx: GeometryContext,
  cx: number,
  cy: number,
  r: number,
  rand: () => number,
): string {
  if (ctx.variant.handDrawn && part.fill === 'hatch') {
    const clipId = `${ctx.prefix}-clip-${sanitizeClipKey(part.key)}`
    const shape = `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" />`
    return renderClippedSketchFill(
      clipId,
      shape,
      part.rect,
      part.accent,
      rand,
    )
  }
  const pat = patternUrl(part.fill, ctx.prefix)
  return pat
    ? `<circle class="bp-fill" cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" fill="${pat}" />`
    : ''
}

function renderStateCircle(
  part: PlannedPart,
  cx: number,
  cy: number,
  r: number,
): string {
  const scx = fmt(cx)
  const scy = fmt(cy)
  if (part.state === 'initial') {
    return `<circle class="bp-face bp-state-dot" cx="${scx}" cy="${scy}" r="${fmt(r)}" />`
  }
  const innerR = Math.max(3, r * 0.58)
  return `<circle class="bp-face bp-state-ring" cx="${scx}" cy="${scy}" r="${fmt(r)}" /><circle class="bp-state-dot" cx="${scx}" cy="${scy}" r="${fmt(innerR)}" />`
}

function renderCircleGeometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const { x, y, w, h } = part.rect
  const cx = x + w / 2
  const cy = y + h / 2
  const r = Math.min(w, h) / 2
  if (part.state !== undefined) return renderStateCircle(part, cx, cy, r)
  const fillEl = renderCircleFill(part, ctx, cx, cy, r, rand)
  if (ctx.variant.handDrawn) {
    const d = sketchCircle(cx, cy, r, rand)
    return `<circle class="bp-face" cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" stroke="none" />${fillEl}<path class="bp-face" d="${d}" fill="none" />`
  }
  return `<circle class="bp-face" cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" />${fillEl}`
}

/* ---------- Diamond (Decision Rhombus) ----------------------------------- */

function lerpPoint(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

function diamondPath(rect: Rect, cornerR: number): string {
  const { x, y, w, h } = rect
  const cx = x + w / 2
  const cy = y + h / 2
  const verts: readonly Point[] = [
    [cx, y],
    [x + w, cy],
    [cx, y + h],
    [x, cy],
  ]
  const edgeLen = Math.hypot(w / 2, h / 2)
  const t = edgeLen > 0 ? Math.min(0.16, cornerR / edgeLen) : 0
  if (t <= 0.005) {
    return `M ${fmt(cx)} ${fmt(y)} L ${fmt(x + w)} ${fmt(cy)} L ${fmt(cx)} ${fmt(y + h)} L ${fmt(x)} ${fmt(cy)} Z`
  }
  const segs: string[] = []
  for (let i = 0; i < 4; i += 1) {
    const prev = verts[(i + 3) % 4] as Point
    const curr = verts[i] as Point
    const next = verts[(i + 1) % 4] as Point
    const pIn = lerpPoint(curr, prev, t)
    const pOut = lerpPoint(curr, next, t)
    segs.push(
      i === 0
        ? `M ${fmt(pIn[0])} ${fmt(pIn[1])}`
        : `L ${fmt(pIn[0])} ${fmt(pIn[1])}`,
    )
    segs.push(
      `Q ${fmt(curr[0])} ${fmt(curr[1])} ${fmt(pOut[0])} ${fmt(pOut[1])}`,
    )
  }
  segs.push('Z')
  return segs.join(' ')
}

function sketchDiamondOutline(rect: Rect, rand: () => number): string {
  const { x, y, w, h } = rect
  const cx = x + w / 2
  const cy = y + h / 2
  const edges: readonly (readonly [number, number, number, number])[] = [
    [cx, y, x + w, cy],
    [x + w, cy, cx, y + h],
    [cx, y + h, x, cy],
    [x, cy, cx, y],
  ]
  return edges
    .map(([x1, y1, x2, y2]) => sketchLine(x1, y1, x2, y2, rand))
    .join(' ')
}

function renderDiamondGeometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const cornerR = Math.min(4, ctx.variant.cornerRadius)
  const d = diamondPath(part.rect, cornerR)
  const pat = patternUrl(part.fill, ctx.prefix)
  const clipId = `${ctx.prefix}-clip-${sanitizeClipKey(part.key)}`
  const fillEl =
    ctx.variant.handDrawn && part.fill === 'hatch'
      ? renderClippedSketchFill(
          clipId,
          `<path d="${d}" />`,
          part.rect,
          part.accent,
          rand,
        )
      : pat
        ? `<path class="bp-fill" d="${d}" fill="${pat}" />`
        : ''
  if (ctx.variant.handDrawn) {
    const outline = sketchDiamondOutline(part.rect, rand)
    return `<path class="bp-face" d="${d}" stroke="none" />${fillEl}<path class="bp-face" d="${outline}" fill="none" />`
  }
  return `<path class="bp-face" d="${d}" />${fillEl}`
}

/* ---------- Cards (3-Layer Stacked Deck) --------------------------------- */

function renderCardsLayer(
  rect: Rect,
  rx: number,
  handDrawn: boolean,
  rand: () => number,
): string {
  const { x, y, w, h } = rect
  if (handDrawn) {
    const d = sketchRect(x, y, w, h, rand, { doubleStroke: false })
    return `<rect class="bp-cards-back" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" stroke="none" /><path class="bp-cards-back" d="${d}" fill="none" />`
  }
  return `<rect class="bp-cards-back" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" />`
}

function renderCardsGeometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const { x, y, w, h } = part.rect
  const step = 3
  const cw = Math.max(12, w - step * 2)
  const ch = Math.max(12, h - step * 2)
  const rx = ctx.variant.cornerRadius
  const back2 = renderCardsLayer(
    { x: x + step * 2, y, w: cw, h: ch },
    rx,
    ctx.variant.handDrawn,
    rand,
  )
  const back1 = renderCardsLayer(
    { x: x + step, y: y + step, w: cw, h: ch },
    rx,
    ctx.variant.handDrawn,
    rand,
  )
  const frontRect: Rect = { x, y: y + step * 2, w: cw, h: ch }
  const front = renderRectBox(frontRect, part, ctx, rx, rand)
  return `${back2}${back1}${front}`
}

/* ---------- Record (Tabular Schema / Struct Box) ------------------------- */

function topRoundedBandPath(rect: Rect, h: number, rx: number): string {
  const { x, y, w } = rect
  const r = Math.min(rx, w / 2, h)
  return [
    `M ${fmt(x)} ${fmt(y + h)}`,
    `V ${fmt(y + r)}`,
    `Q ${fmt(x)} ${fmt(y)} ${fmt(x + r)} ${fmt(y)}`,
    `H ${fmt(x + w - r)}`,
    `Q ${fmt(x + w)} ${fmt(y)} ${fmt(x + w)} ${fmt(y + r)}`,
    `V ${fmt(y + h)}`,
    'Z',
  ].join(' ')
}

function renderRecordHeader(
  part: PlannedPart,
  headerH: number,
  rx: number,
): string {
  if (!part.label || headerH <= 0) return ''
  const { x, y, w } = part.rect
  const band = `<path class="bp-record-header" d="${topRoundedBandPath(part.rect, headerH, rx)}" />`
  const sep = `<path class="bp-record-sep" d="M ${fmt(x)} ${fmt(y + headerH)} H ${fmt(x + w)}" />`
  const title = renderTextBlock(
    [part.label],
    x + w / 2,
    y + headerH / 2,
    15,
    'bp-label bp-record-title',
    'middle',
    false,
  )
  return `${band}${sep}${title}`
}

function renderRecordRow(
  field: FieldEntry,
  rect: Rect,
  rowTop: number,
  rowH: number,
  index: number,
): string {
  const { x, w } = rect
  const midY = fmt(rowTop + rowH / 2)
  const sep =
    index > 0
      ? `<path class="bp-record-row-sep" d="M ${fmt(x + 1)} ${fmt(rowTop)} H ${fmt(x + w - 1)}" />`
      : ''
  const name = `<text class="bp-record-name" x="${fmt(x + 10)}" y="${midY}">${escapeXml(field.name)}</text>`
  const type = field.type
    ? `<text class="bp-record-type" x="${fmt(x + w - 10)}" y="${midY}">${escapeXml(field.type)}</text>`
    : ''
  return `${sep}${name}${type}`
}

function renderRecordGeometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const rx = ctx.variant.cornerRadius
  const base = renderRectBox(part.rect, part, ctx, rx, rand)
  const fields = part.parsedFields ?? []
  const headerRows = part.label ? 1.25 : 0
  const totalRows = Math.max(1, headerRows + fields.length)
  const rowH = part.rect.h / totalRows
  const headerH = headerRows * rowH
  const header = renderRecordHeader(part, headerH, rx)
  const rows = fields
    .map((field, idx) =>
      renderRecordRow(
        field,
        part.rect,
        part.rect.y + headerH + idx * rowH,
        rowH,
        idx,
      ),
    )
    .join('')
  return `${base}${header}${rows}`
}

/* ---------- Packet (Proportional Bitfield Protocol Frame) ---------------- */

function renderPacketOffsetTick(
  cx: number,
  y: number,
  bitOffset: number,
): string {
  const sx = fmt(cx)
  return `<path class="bp-packet-tick" d="M ${sx} ${fmt(y - 3)} V ${fmt(y)}" /><text class="bp-packet-offset" x="${sx}" y="${fmt(y - 5)}">${bitOffset}</text>`
}

function renderPacketCellWash(
  field: FieldEntry,
  cx: number,
  cw: number,
  topY: number,
  cellH: number,
): string {
  const toneCls = toneClass(field.tone, false)
  if (!toneCls) return ''
  return `<rect class="bp-packet-cell-tint ${toneCls}" x="${fmt(cx + 0.5)}" y="${fmt(topY + 0.5)}" width="${fmt(Math.max(1, cw - 1))}" height="${fmt(Math.max(1, cellH - 1))}" />`
}

function renderPacketCellLabels(
  field: FieldEntry,
  midX: number,
  midY: number,
  cw: number,
  cellH: number,
): string {
  const showBits = field.bits !== undefined && cellH >= 30 && cw >= 24
  const nameY = showBits ? midY - 6 : midY
  const nameEl = `<text class="bp-packet-name" x="${fmt(midX)}" y="${fmt(nameY)}">${escapeXml(field.name)}</text>`
  const bitsEl = showBits
    ? `<text class="bp-packet-bits" x="${fmt(midX)}" y="${fmt(midY + 8)}">${field.bits}b</text>`
    : ''
  return `${nameEl}${bitsEl}`
}

function renderPacketCell(
  field: FieldEntry,
  cx: number,
  cw: number,
  topY: number,
  cellH: number,
  index: number,
): string {
  const sep =
    index > 0
      ? `<path class="bp-packet-sep" d="M ${fmt(cx)} ${fmt(topY)} V ${fmt(topY + cellH)}" />`
      : ''
  const wash = renderPacketCellWash(field, cx, cw, topY, cellH)
  const labels = renderPacketCellLabels(
    field,
    cx + cw / 2,
    topY + cellH / 2,
    cw,
    cellH,
  )
  return `${wash}${sep}${labels}`
}

function renderPacketCaption(
  part: PlannedPart,
  hasHeader: boolean,
): string {
  if (!part.label) return ''
  const { x, y, w, h } = part.rect
  if (hasHeader) {
    return `<text class="bp-packet-title" x="${fmt(x + w / 2)}" y="${fmt(y + 9)}">${escapeXml(part.label)}</text><path class="bp-packet-sep" d="M ${fmt(x)} ${fmt(y + 18)} H ${fmt(x + w)}" />`
  }
  return `<text class="bp-note is-center" x="${fmt(x + w / 2)}" y="${fmt(y + h + 11)}">${escapeXml(part.label)}</text>`
}

function renderPacketCells(
  part: PlannedPart,
  fields: readonly FieldEntry[],
  cellTop: number,
  cellH: number,
): string {
  const { x, y, w } = part.rect
  const totalBits = fields.reduce((acc, f) => acc + (f.bits ?? 1), 0)
  const out: string[] = []
  let bitAcc = 0
  for (let i = 0; i < fields.length; i += 1) {
    const field = fields[i] as FieldEntry
    const bits = field.bits ?? 1
    const cx = x + (bitAcc / totalBits) * w
    const cw = (bits / totalBits) * w
    out.push(renderPacketOffsetTick(cx, y, bitAcc))
    out.push(renderPacketCell(field, cx, cw, cellTop, cellH, i))
    bitAcc += bits
  }
  out.push(renderPacketOffsetTick(x + w, y, bitAcc))
  return out.join('')
}

function renderPacketGeometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const rx = Math.min(3, ctx.variant.cornerRadius)
  const base = renderRectBox(part.rect, part, ctx, rx, rand)
  const fields = part.parsedFields ?? []
  if (fields.length === 0) {
    const words = renderWordsInBox(
      part.label,
      part.note,
      { ...part.rect, centerY: part.rect.y + part.rect.h / 2 },
      'center',
    )
    return `${base}${words}`
  }
  const hasHeader = Boolean(part.label) && part.rect.h >= 54
  const headerOffset = hasHeader ? 18 : 0
  return `${base}${renderPacketCaption(part, hasHeader)}${renderPacketCells(part, fields, part.rect.y + headerOffset, part.rect.h - headerOffset)}`
}

/* ---------- Rect-Based Shapes (`box`, `plate`, `bus`, `chip`, `bar`, `region`) */

function rectRadius(
  part: PlannedPart,
  variant: StyleVariantConfig,
): number {
  if (part.plane) return 6
  if (part.shape === 'bar') return Math.min(2, variant.cornerRadius)
  return variant.cornerRadius
}

function renderRectBox(
  rect: Rect,
  part: PlannedPart,
  ctx: GeometryContext,
  rx: number,
  rand: () => number,
): string {
  const { x, y, w, h } = rect
  const pat = patternUrl(part.fill, ctx.prefix)
  const fillOverlay =
    ctx.variant.handDrawn && part.fill === 'hatch'
      ? renderSketchFill(rect, part.accent, rand)
      : pat
        ? `<rect class="bp-fill" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" fill="${pat}" />`
        : ''

  if (ctx.variant.handDrawn) {
    const outline = sketchRect(x, y, w, h, rand, {
      doubleStroke: part.shape !== 'region',
    })
    return [
      `<rect class="bp-face" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" stroke="none" />`,
      fillOverlay,
      `<path class="bp-face" d="${outline}" fill="none" />`,
    ].join('')
  }
  return `<rect class="bp-face" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" />${fillOverlay}`
}

function renderBusStripes(
  rect: Rect,
  handDrawn: boolean,
  rand: () => number,
): string {
  const { x, y, w, h } = rect
  if (w < 32 || h < 12) return ''
  const offsets = [w - 18, w - 12, w - 6]
  const segs: string[] = []
  for (const offset of offsets) {
    const sx = x + offset
    const d = handDrawn
      ? sketchLine(sx, y + 4, sx, y + h - 4, rand, {
          overshoot: 0,
          doubleStroke: false,
        })
      : `M ${fmt(sx)} ${fmt(y + 4)} V ${fmt(y + h - 4)}`
    segs.push(`<path class="bp-bus-stripe" d="${d}" />`)
  }
  return segs.join('')
}

function renderChipPins(rect: Rect): string {
  const { x, y, w, h } = rect
  const count = Math.max(2, Math.min(8, Math.floor((w - 16) / 14)))
  const step = (w - 16) / Math.max(1, count - 1)
  const segs: string[] = []
  for (let i = 0; i < count; i += 1) {
    const px = count === 1 ? x + w / 2 : x + 8 + i * step
    segs.push(
      `M ${fmt(px)} ${fmt(y - 4)} V ${fmt(y)} M ${fmt(px)} ${fmt(y + h)} V ${fmt(y + h + 4)}`,
    )
  }
  const notch = `<circle class="bp-chip-notch" cx="${fmt(x + 6)}" cy="${fmt(y + 6)}" r="1.6" />`
  return `<path class="bp-chip-pin" d="${segs.join(' ')}" />${notch}`
}

function renderRectAccent(
  part: PlannedPart,
  handDrawn: boolean,
  rand: () => number,
): string {
  if (part.shape === 'bus') {
    return renderBusStripes(part.rect, handDrawn, rand)
  }
  if (part.shape === 'chip') return renderChipPins(part.rect)
  return ''
}

type ShapeBuilder = (
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
) => string

const SPECIAL_SHAPES: Readonly<
  Partial<Record<PlannedPart['shape'], ShapeBuilder>>
> = {
  circle: renderCircleGeometry,
  store: renderStoreGeometry,
  diamond: renderDiamondGeometry,
  cards: renderCardsGeometry,
  record: renderRecordGeometry,
  packet: renderPacketGeometry,
}

/**
 * Renders the geometry body for any non-label {@link PlannedPart} (excluding
 * 3D isometric `store` cylinders, which render directly in screen space).
 */
export function renderShapeBody(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const special = SPECIAL_SHAPES[part.shape]
  if (special) return special(part, ctx, rand)
  const rx = rectRadius(part, ctx.variant)
  const base = renderRectBox(part.rect, part, ctx, rx, rand)
  return `${base}${renderRectAccent(part, ctx.variant.handDrawn, rand)}`
}
