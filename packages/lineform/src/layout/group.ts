/**
 * Bounded `group` container layout with inner padding, header room for
 * `label`/`badge`, and automatic delegation to inner flow or manual
 * layout.
 */

import type { ResolvedContainerNode, ResolvedNode } from '#src/ir'

import { measureLinear } from './linear'
import { measureManual } from './manual'
import { estimateTextWidth, snapHalf } from './measure'
import type { MeasureContext, MeasuredChild, MeasuredNode } from './types'

const DEFAULT_PADDING = 1
const DEFAULT_INNER_GAP = 1.5
const HEADER_HEIGHT = 1.25
const WINDOW_CHROME_HEIGHT = 1.1

function has_positioned_child(children: readonly ResolvedNode[]): boolean {
  return children.some(
    (child) => child.at !== undefined || child.anchor !== undefined,
  )
}

function inner_flow_layout(
  dir: ResolvedContainerNode['dir'],
): 'row' | 'col' {
  return dir === 'lr' || dir === 'rl' ? 'row' : 'col'
}

function measure_inner_content(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
): { w: number; h: number; children: readonly MeasuredChild[] } {
  if (node.children.length === 0) {
    return { w: 4, h: 2, children: [] }
  }
  if (has_positioned_child(node.children)) {
    return measureManual({ ...node, layout: 'manual' }, ctx, false)
  }
  return measureLinear(
    {
      ...node,
      layout: inner_flow_layout(node.dir),
      gap: node.gap ?? DEFAULT_INNER_GAP,
      align: node.align ?? 'center',
    },
    ctx,
  )
}

function header_min_width(node: ResolvedContainerNode): number {
  const labelW = estimateTextWidth(node.label)
  const badgeW = estimateTextWidth(node.badge)
  const sep = labelW > 0 && badgeW > 0 ? 1.5 : 0
  return labelW + badgeW + sep
}

function group_size(
  node: ResolvedContainerNode,
  innerW: number,
  innerH: number,
  pad: number,
  padTop: number,
): { w: number; h: number } {
  const naturalW = snapHalf(
    Math.max(innerW, header_min_width(node)) + pad * 2,
  )
  const naturalH = snapHalf(innerH + padTop + pad)
  return node.size
    ? { w: node.size[0], h: node.size[1] }
    : { w: naturalW, h: naturalH }
}

function extra_x_offset(
  align: ResolvedContainerNode['align'],
  extra: number,
): number {
  if (extra <= 0 || align === 'start') return 0
  return align === 'end' ? extra : extra / 2
}

/**
 * Measures a `group` frame around its children, reserving padding and top
 * header space for `label`/`badge`, and aligning children horizontally when
 * the frame is widened past its inner content.
 */
export function measureGroup(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
): MeasuredNode {
  const pad = node.padding ?? DEFAULT_PADDING
  const hasHeader = Boolean(node.label ?? node.badge)
  const chromeH = node.chrome === 'window' ? WINDOW_CHROME_HEIGHT : 0
  const padTop = pad + (hasHeader ? HEADER_HEIGHT : 0) + chromeH
  const inner = measure_inner_content(node, ctx)
  const { w, h } = group_size(node, inner.w, inner.h, pad, padTop)
  const extraX = extra_x_offset(node.align, w - pad * 2 - inner.w)
  const children = inner.children.map((child) => ({
    ...child,
    x: child.x + pad + extraX,
    y: child.y + padTop,
  }))
  return { node, w, h, children }
}
