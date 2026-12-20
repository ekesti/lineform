/**
 * Isometric `stack` elevation container layout: auto-elevates stacked
 * `plate` children along `z` using explicit `dz` or an auto-clear minimum
 * elevation while aligning their footprints cleanly in plane coordinates.
 */

import type { ResolvedContainerNode, ResolvedNode } from '#src/ir/index.ts'
import { SIN } from '#src/route/index.ts'

import type {
  MeasureContext,
  MeasuredChild,
  MeasuredNode,
} from './types.ts'

const MIN_AUTO_DZ = 6

function autoClearDz(maxDepth: number): number {
  return Math.max(MIN_AUTO_DZ, Math.ceil(maxDepth * SIN * 1.45 + 3))
}

function explicitZ(node: ResolvedNode): number | undefined {
  return node.nodeType === 'shape' ? node.z : undefined
}

function childOffset(
  node: ResolvedNode,
  measured: MeasuredNode,
  maxW: number,
  maxH: number,
): { x: number; y: number } {
  if (node.at) return { x: node.at[0], y: node.at[1] }
  return { x: (maxW - measured.w) / 2, y: (maxH - measured.h) / 2 }
}

function maxFootprint(items: readonly MeasuredNode[]): {
  maxW: number
  maxH: number
} {
  let maxW = 0
  let maxH = 0
  for (const item of items) {
    maxW = Math.max(maxW, item.w)
    maxH = Math.max(maxH, item.h)
  }
  return { maxW, maxH }
}

/**
 * Measures an isometric `stack` container, assigning incremental `z`
 * elevations to each child using `dz` unless overridden by explicit `z`.
 */
export function measureStack(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
): MeasuredNode {
  const measuredList = node.children.map((child) =>
    ctx.measure(child, false),
  )
  const { maxW, maxH } = maxFootprint(measuredList)
  const dz = node.dz ?? autoClearDz(maxH)
  const children: MeasuredChild[] = measuredList.map((measured, index) => {
    const child = measured.node
    const z = explicitZ(child) ?? index * dz
    const { x, y } = childOffset(child, measured, maxW, maxH)
    return { node: child, x, y, z, measured }
  })
  return {
    node,
    w: maxW,
    h: maxH,
    children,
    meta: { isoStack: true },
  }
}
