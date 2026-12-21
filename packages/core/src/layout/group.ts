/**
 * Bounded `group` container layout with inner padding, header room for
 * `label`/`badge`, and automatic delegation to inner flow or manual
 * layout.
 */

import type { ResolvedContainerNode, ResolvedNode } from '#src/ir/index.ts'

import { measureLinear } from './linear.ts'
import { measureManual } from './manual.ts'
import { estimateTextWidth, snapHalf } from './measure.ts'
import type {
  MeasureContext,
  MeasuredChild,
  MeasuredNode,
} from './types.ts'

const DEFAULT_PADDING = 1
const DEFAULT_INNER_GAP = 1.5
const HEADER_HEIGHT = 1.25

function hasPositionedChild(children: readonly ResolvedNode[]): boolean {
  return children.some(
    (child) => child.at !== undefined || child.anchor !== undefined,
  )
}

function innerFlowLayout(dir: ResolvedContainerNode['dir']): 'row' | 'col' {
  return dir === 'lr' || dir === 'rl' ? 'row' : 'col'
}

function measureInnerContent(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
): { w: number; h: number; children: readonly MeasuredChild[] } {
  if (node.children.length === 0) {
    return { w: 4, h: 2, children: [] }
  }
  if (hasPositionedChild(node.children)) {
    return measureManual({ ...node, layout: 'manual' }, ctx, false)
  }
  return measureLinear(
    {
      ...node,
      layout: innerFlowLayout(node.dir),
      gap: node.gap ?? DEFAULT_INNER_GAP,
      align: node.align ?? 'center',
    },
    ctx,
  )
}

function headerMinWidth(node: ResolvedContainerNode): number {
  const labelW = estimateTextWidth(node.label)
  const badgeW = estimateTextWidth(node.badge)
  const sep = labelW > 0 && badgeW > 0 ? 1.5 : 0
  return labelW + badgeW + sep
}

function groupSize(
  node: ResolvedContainerNode,
  innerW: number,
  innerH: number,
  pad: number,
  padTop: number,
): { w: number; h: number } {
  const naturalW = snapHalf(
    Math.max(innerW, headerMinWidth(node)) + pad * 2,
  )
  const naturalH = snapHalf(innerH + padTop + pad)
  return node.size
    ? { w: node.size[0], h: node.size[1] }
    : { w: naturalW, h: naturalH }
}

/**
 * Measures a `group` frame around its children, reserving padding and top
 * header space for `label`/`badge`.
 */
export function measureGroup(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
): MeasuredNode {
  const pad = node.padding ?? DEFAULT_PADDING
  const hasHeader = Boolean(node.label ?? node.badge)
  const padTop = pad + (hasHeader ? HEADER_HEIGHT : 0)
  const inner = measureInnerContent(node, ctx)
  const { w, h } = groupSize(node, inner.w, inner.h, pad, padTop)
  const children = inner.children.map((child) => ({
    ...child,
    x: child.x + pad,
    y: child.y + padTop,
  }))
  return { node, w, h, children }
}
