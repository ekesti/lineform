import { VERSION } from 'lineform'
import type { Component } from 'svelte'

import LineformComponent from './lineform.svelte'
import ShotComponent from './shot.svelte'
import type { LineformProps, ShotProps } from './types'

export { VERSION }
export const Lineform: Component<LineformProps> = LineformComponent
export const Shot: Component<ShotProps> = ShotComponent

export type {
  Color,
  Diagnostic,
  DimSpec,
  FieldEntry,
  Fill,
  Fix,
  LayerSpec,
  LayoutKind,
  MarkSpec,
  NodeSpec,
  NoteSpec,
  Options,
  PlannedPart,
  PlannedWire,
  Point,
  PortSpec,
  Projection,
  Rect,
  Result,
  Scene,
  ShapeKind,
  Side,
  Spec,
  StepSpec,
  StylePresetSpec,
  Theme,
  Variant,
  VariantConfig,
  WireSpec,
  WireStyle,
} from 'lineform'
export type {
  LineformLabels,
  LineformProps,
  ShotNote,
  ShotProps,
} from './types'
