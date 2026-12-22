/**
 * Universal box-overflow typography fitter for laid-out Lineform parts.
 *
 * When a part's label exceeds its inner box width (for example, narrow
 * timeline `bar`/`region` slivers or explicit compact `size=[w, h]` boxes),
 * applies a progressive, collision-safe cascade:
 *
 * 1. Compact single-line font scale (`12px` -> `10.5px`)
 * 2. Balanced multi-line word wrapping when box height permits
 * 3. Collision-free external placement for narrow `bar`/`region` spans
 * 4. Bounded `textLength` fallback so glyphs never bleed outside borders
 */

import type {
  PlannedExternalLabel,
  PlannedMark,
  PlannedPart,
  PlannedPartTextFit,
  PlannedWire,
  Point,
  Rect,
} from '#src/ir'
import {
  collectSceneObstacles,
  estimateTextWidthPx,
  inflateRect,
  rectsOverlap,
  segmentIntersectsRect,
} from '#src/route'
import type { SceneObstacles } from '#src/route'

const DEFAULT_FONT_SIZE = 13.5
const COMPACT_SINGLE_SIZES: readonly number[] = [12, 11.5, 11, 10.5]
const WRAP_FONT_SIZES: readonly number[] = [12, 11, 10.5, 10]
const EXTERNAL_FONT_SIZE = 11.5
const EXTERNAL_LABEL_H = 16
const WEIGHT_EXTERNAL_BOX = 100_000
const WEIGHT_EXTERNAL_SEG = 40_000

const SKIP_SHAPES = new Set<PlannedPart['shape']>([
  'label',
  'record',
  'packet',
  'axis',
])

function is_small_state_circle(part: PlannedPart): boolean {
  return part.shape === 'circle' && part.state !== undefined
}

function should_fit_part(part: PlannedPart): boolean {
  if (!part.label || part.plane || part.isGroup) return false
  if (SKIP_SHAPES.has(part.shape)) return false
  return !is_small_state_circle(part)
}

interface _InnerSize {
  readonly w: number
  readonly h: number
}

const SHAPE_INNER_SIZERS: Readonly<
  Partial<Record<PlannedPart['shape'], (r: Rect) => _InnerSize>>
> = {
  bus: (r) => ({
    w: Math.max(8, r.w - (r.w >= 32 && r.h >= 12 ? 24 : 0) - 8),
    h: Math.max(10, r.h - 4),
  }),
  chip: (r) => ({ w: Math.max(8, r.w - 20), h: Math.max(10, r.h - 4) }),
  diamond: (r) => ({
    w: Math.max(8, r.w * 0.62),
    h: Math.max(10, r.h * 0.62),
  }),
  circle: (r) => ({
    w: Math.max(8, r.w * 0.78),
    h: Math.max(10, r.h * 0.78),
  }),
}

function inner_box_for_part(part: PlannedPart): _InnerSize {
  const fn = SHAPE_INNER_SIZERS[part.shape]
  const base = fn
    ? fn(part.rect)
    : {
        w: Math.max(8, part.rect.w - 10),
        h: Math.max(10, part.rect.h - 4),
      }
  const iconPad = part.icon ? 22 : 0
  const chromePad = part.chrome === 'window' ? 22 : 0
  return {
    w: Math.max(8, base.w - iconPad),
    h: Math.max(10, base.h - chromePad),
  }
}

function text_line_px(
  text: string,
  fontSize: number,
  mono = false,
): number {
  return estimateTextWidthPx(text, fontSize, mono) * 1.1
}

function widest_line_px(
  lines: readonly string[],
  fontSize: number,
  mono = false,
): number {
  let max = 0
  for (const line of lines) {
    max = Math.max(max, text_line_px(line, fontSize, mono))
  }
  return max
}

function try_compact_single_line(
  lines: readonly string[],
  innerW: number,
  mono = false,
): PlannedPartTextFit | undefined {
  for (const fontSize of COMPACT_SINGLE_SIZES) {
    if (widest_line_px(lines, fontSize, mono) <= innerW) {
      return { fontSize }
    }
  }
  return undefined
}

function step_greedy_word(
  lines: string[],
  curr: string,
  word: string,
  fontSize: number,
  innerW: number,
): string {
  if (!curr) return word
  const joined = `${curr} ${word}`
  if (text_line_px(joined, fontSize) <= innerW) return joined
  lines.push(curr)
  return word
}

function greedy_wrap_words(
  words: readonly string[],
  fontSize: number,
  innerW: number,
): string[] | undefined {
  const lines: string[] = []
  let curr = ''
  for (const word of words) {
    if (text_line_px(word, fontSize) > innerW) return undefined
    curr = step_greedy_word(lines, curr, word, fontSize, innerW)
  }
  if (curr) lines.push(curr)
  return lines
}

function balanced_two_line_split(
  words: readonly string[],
  fontSize: number,
  innerW: number,
): readonly string[] | undefined {
  let bestPair: readonly [string, string] | undefined
  let bestMax = Infinity
  for (let i = 1; i < words.length; i += 1) {
    const a = words.slice(0, i).join(' ')
    const b = words.slice(i).join(' ')
    const w = Math.max(text_line_px(a, fontSize), text_line_px(b, fontSize))
    if (w <= innerW && w < bestMax) {
      bestMax = w
      bestPair = [a, b]
    }
  }
  return bestPair
}

function wrap_at_font_size(
  words: readonly string[],
  fontSize: number,
  innerW: number,
  maxLines: number,
): readonly string[] | undefined {
  const pair = balanced_two_line_split(words, fontSize, innerW)
  if (pair) return pair
  if (maxLines < 3) return undefined
  const wrapped = greedy_wrap_words(words, fontSize, innerW)
  return wrapped && wrapped.length <= maxLines ? wrapped : undefined
}

function try_wrap_at_size(
  words: readonly string[],
  fontSize: number,
  innerW: number,
  availH: number,
): PlannedPartTextFit | undefined {
  const lineHeight = Math.round(fontSize * 1.15)
  const maxLines = Math.floor((availH + 2) / lineHeight)
  if (maxLines < 2) return undefined
  const lines = wrap_at_font_size(words, fontSize, innerW, maxLines)
  return lines ? { labelLines: lines, fontSize, lineHeight } : undefined
}

function try_word_wrap(
  label: string,
  hasNote: boolean,
  innerW: number,
  innerH: number,
): PlannedPartTextFit | undefined {
  const words = label.trim().split(/\s+/)
  if (words.length < 2) return undefined
  const availH = hasNote ? innerH - 13 : innerH
  for (const fontSize of WRAP_FONT_SIZES) {
    const fit = try_wrap_at_size(words, fontSize, innerW, availH)
    if (fit) return fit
  }
  return undefined
}

interface _ExternalCandidate {
  readonly external: PlannedExternalLabel
  readonly penalty: number
}

function build_external_candidates(
  rect: Rect,
  labelW: number,
): readonly _ExternalCandidate[] {
  const h = EXTERNAL_LABEL_H
  const cy = rect.y + rect.h / 2
  const cx = rect.x + rect.w / 2
  return [
    {
      external: {
        at: [rect.x + rect.w + 6, cy],
        anchor: 'start',
        rect: { x: rect.x + rect.w + 4, y: cy - h / 2, w: labelW, h },
      },
      penalty: 0,
    },
    {
      external: {
        at: [cx, rect.y - 9],
        anchor: 'middle',
        rect: { x: cx - labelW / 2, y: rect.y - 17, w: labelW, h },
      },
      penalty: 20,
    },
    {
      external: {
        at: [cx, rect.y + rect.h + 10],
        anchor: 'middle',
        rect: { x: cx - labelW / 2, y: rect.y + rect.h + 2, w: labelW, h },
      },
      penalty: 30,
    },
    {
      external: {
        at: [rect.x - 6, cy],
        anchor: 'end',
        rect: { x: rect.x - 4 - labelW, y: cy - h / 2, w: labelW, h },
      },
      penalty: 40,
    },
  ]
}

function score_external_box(
  box: Rect,
  boxObs: readonly Rect[],
  segObs: readonly (readonly [Point, Point])[],
): number {
  let score = 0
  for (const obs of boxObs) {
    if (rectsOverlap(box, obs, -1)) score += WEIGHT_EXTERNAL_BOX
  }
  const padded = inflateRect(box, 1)
  for (const [a, b] of segObs) {
    if (segmentIntersectsRect(a, b, padded, 0.1)) {
      score += WEIGHT_EXTERNAL_SEG
    }
  }
  return score
}

function place_external_label(
  part: PlannedPart,
  boxObs: readonly Rect[],
  segObs: readonly (readonly [Point, Point])[],
): PlannedExternalLabel {
  const single = (part.label ?? '').replace(/\s+/g, ' ').trim()
  const labelW = Math.ceil(text_line_px(single, EXTERNAL_FONT_SIZE) + 6)
  const candidates = build_external_candidates(part.rect, labelW)
  let best = candidates[0]!
  let bestScore = Infinity
  for (const cand of candidates) {
    const score =
      score_external_box(cand.external.rect, boxObs, segObs) + cand.penalty
    if (score < bestScore) {
      bestScore = score
      best = cand
    }
  }
  return best.external
}

function is_timeline_span_shape(shape: PlannedPart['shape']): boolean {
  return shape === 'bar' || shape === 'region'
}

function collect_external_box_obstacles(
  partIndex: number,
  parts: readonly PlannedPart[],
  obs: SceneObstacles,
  placedExternals: readonly Rect[],
): Rect[] {
  const out: Rect[] = []
  for (let i = 0; i < parts.length; i += 1) {
    if (i !== partIndex && obs.partRects[i]) out.push(obs.partRects[i]!)
  }
  out.push(
    ...obs.chromeRects,
    ...obs.wirePills,
    ...obs.markRects,
    ...placedExternals,
  )
  return out
}

function fit_overflowing_part(
  part: PlannedPart,
  partIndex: number,
  parts: readonly PlannedPart[],
  inner: _InnerSize,
  obs: SceneObstacles,
  placedExternals: Rect[],
): PlannedPartTextFit {
  const label = part.label ?? ''
  const mono = Boolean(part.mono)
  const compact = try_compact_single_line(label.split('\n'), inner.w, mono)
  if (compact) return compact
  const wrapped = try_word_wrap(label, Boolean(part.sub), inner.w, inner.h)
  if (wrapped) return wrapped
  if (is_timeline_span_shape(part.shape)) {
    const boxObs = collect_external_box_obstacles(
      partIndex,
      parts,
      obs,
      placedExternals,
    )
    const external = place_external_label(part, boxObs, obs.wireSegments)
    placedExternals.push(external.rect)
    return { fontSize: EXTERNAL_FONT_SIZE, external }
  }
  return { fontSize: 10, maxTextWidth: Math.max(12, Math.floor(inner.w)) }
}

function compute_part_text_fit(
  part: PlannedPart,
  partIndex: number,
  parts: readonly PlannedPart[],
  obs: SceneObstacles,
  placedExternals: Rect[],
): PlannedPartTextFit | undefined {
  if (!should_fit_part(part) || !part.label) return undefined
  const inner = inner_box_for_part(part)
  if (
    widest_line_px(
      part.label.split('\n'),
      DEFAULT_FONT_SIZE,
      Boolean(part.mono),
    ) <= inner.w
  ) {
    return undefined
  }
  return fit_overflowing_part(
    part,
    partIndex,
    parts,
    inner,
    obs,
    placedExternals,
  )
}

/**
 * Fits labels inside narrow boxes across the entire scene, attaching
 * `textFit` only to parts whose label would otherwise overflow their
 * borders.
 */
export function fitScenePartTexts(
  parts: readonly PlannedPart[],
  groups: readonly PlannedPart[],
  wires: readonly PlannedWire[],
  marks: readonly PlannedMark[],
  origin: Point,
): PlannedPart[] {
  const obs = collectSceneObstacles({ parts, groups, wires, marks, origin })
  const placedExternals: Rect[] = []
  return parts.map((part, idx) => {
    const fit = compute_part_text_fit(
      part,
      idx,
      parts,
      obs,
      placedExternals,
    )
    return fit ? { ...part, textFit: fit } : part
  })
}
