/**
 * Recursive two-pass composable layout engine for Lineform.
 */

import { measureAxisSize, resolveAxisLocalAnchor } from './axis'
import { fitSceneBounds } from './bounds'
import { layoutLineform } from './engine'
import { measureGrid } from './grid'
import { measureGroup } from './group'
import { measureLanes, measureStandaloneLane } from './lanes'
import { measureLinear } from './linear'
import { measureManual } from './manual'
import {
  MARGIN,
  RECORD_HEADER_H,
  RECORD_ROW_H,
  UNIT,
  estimateTextWidth,
  measureShape,
  measureShapeSize,
  snapHalf,
  snapUnit,
} from './measure'
import { measureSequence } from './sequence'
import { measureStack } from './stack'
import { measureAuto } from './sugiyama'

export const LAYOUT_ENGINE_VERSION = 1 as const

export {
  MARGIN,
  RECORD_HEADER_H,
  RECORD_ROW_H,
  UNIT,
  estimateTextWidth,
  fitSceneBounds,
  layoutLineform,
  measureAuto,
  measureAxisSize,
  measureGrid,
  measureGroup,
  measureLanes,
  measureLinear,
  measureManual,
  measureSequence,
  measureShape,
  measureShapeSize,
  measureStack,
  measureStandaloneLane,
  resolveAxisLocalAnchor,
  snapHalf,
  snapUnit,
}

export type { FittedScene, SceneElements } from './bounds'
export type {
  LaneAxisSpec,
  LaneHeaderSpec,
  MeasureContext,
  MeasuredChild,
  MeasuredMeta,
  MeasuredNode,
  SequenceFrameLayoutSpec,
  SequenceLayoutMeta,
  SequenceLifelineSpec,
  SequenceWireLayoutSpec,
} from './types'
