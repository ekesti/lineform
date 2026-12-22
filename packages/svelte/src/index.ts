import { VERSION } from 'lineform'
import type { Component } from 'svelte'

import LineformComponent from './lineform.svelte'
import ShotComponent from './shot.svelte'
import type { LineformProps, ShotProps } from './types'

export { VERSION }
export const Lineform: Component<LineformProps> = LineformComponent
export const Shot: Component<ShotProps> = ShotComponent

export type {
  AssetResolver,
  AxisDir,
  AxisTickValue,
  ChromeStyle,
  Color,
  Diagnostic,
  DimSpec,
  FieldEntry,
  Fill,
  Fix,
  GridMode,
  GridSpec,
  IsoPlane,
  LayerSpec,
  LayoutKind,
  MarkSpec,
  NodeSpec,
  NoteSpec,
  Options,
  PlannedAxis,
  PlannedAxisTick,
  PlannedPart,
  PlannedWire,
  Point,
  PortSpec,
  Projection,
  RadiusStyle,
  Rect,
  Result,
  Scene,
  ShadowStyle,
  ShapeKind,
  Side,
  Spec,
  StepSpec,
  StylePresetSpec,
  SvgAsset,
  SymbolDef,
  Theme,
  Variant,
  VariantConfig,
  WallStyle,
  WireEndMarker,
  WireMidMarker,
  WireSpec,
  WireStyle,
} from 'lineform'
export type {
  LineformLabels,
  LineformProps,
  ShotNote,
  ShotProps,
} from './types'
