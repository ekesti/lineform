/**
 * Recursive two-pass composable layout engine for Blueprint.
 */

import { fitSceneBounds } from './bounds.ts'
import { layoutBlueprint } from './engine.ts'
import { measureGrid } from './grid.ts'
import { measureGroup } from './group.ts'
import { measureLanes, measureStandaloneLane } from './lanes.ts'
import { measureLinear } from './linear.ts'
import { measureManual } from './manual.ts'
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
} from './measure.ts'
import { measureSequence } from './sequence.ts'
import { measureStack } from './stack.ts'
import { measureAuto } from './sugiyama.ts'

export const LAYOUT_ENGINE_VERSION = 1 as const

export {
  MARGIN,
  RECORD_HEADER_H,
  RECORD_ROW_H,
  UNIT,
  estimateTextWidth,
  fitSceneBounds,
  layoutBlueprint,
  measureAuto,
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
  snapHalf,
  snapUnit,
}

export type { FittedScene, SceneElements } from './bounds.ts'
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
} from './types.ts'
