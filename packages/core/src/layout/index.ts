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
  UNIT,
  estimateTextWidth,
  measureShape,
  measureShapeSize,
  snapHalf,
  snapUnit,
} from './measure.ts'
import { measureStack } from './stack.ts'
import { measureAuto } from './sugiyama.ts'

export const LAYOUT_ENGINE_VERSION = 1 as const

export {
  MARGIN,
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
} from './types.ts'
