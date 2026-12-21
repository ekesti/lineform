import type {
  BlueprintSpec,
  BlueprintTheme,
  ColorValue,
  DimSpec,
  LayerSpec,
  MarkSpec,
  NodeSpec,
  NoteSpec,
  Point,
  Projection,
  StepSpec,
  StyleVariantConfig,
  Variant,
  WireSpec,
} from '@ekesti/blueprint-core'

/**
 * Localizable UI labels for interactive Blueprint controls and
 * accessibility.
 */
export interface BlueprintLabels {
  readonly expand?: string
  readonly dialog?: string
  readonly close?: string
  readonly copySvg?: string
  readonly copied?: string
  readonly zoomIn?: string
  readonly zoomOut?: string
  readonly fit?: string
  readonly prevStep?: string
  readonly nextStep?: string
  readonly reset?: string
  readonly traceDirect?: string
  readonly traceUpstream?: string
  readonly traceDownstream?: string
  readonly traceAll?: string
  readonly clearPin?: string
  readonly layers?: string
  readonly openLink?: string
}

/**
 * Fully resolved, non-optional UI labels used internally by Blueprint
 * views.
 */
export interface ResolvedBlueprintLabels {
  readonly expand: string
  readonly dialog: string
  readonly close: string
  readonly copySvg: string
  readonly copied: string
  readonly zoomIn: string
  readonly zoomOut: string
  readonly fit: string
  readonly prevStep: string
  readonly nextStep: string
  readonly reset: string
  readonly traceDirect: string
  readonly traceUpstream: string
  readonly traceDownstream: string
  readonly traceAll: string
  readonly clearPin: string
  readonly layers: string
  readonly openLink: string
}

/**
 * Props accepted by the `<Blueprint>` Svelte 5 component.
 *
 * Provide diagram content via either `source` (Blueprint DSL), `spec`
 * (structured {@link BlueprintSpec}), or direct top-level spec fields.
 */
export interface BlueprintProps {
  readonly source?: string
  readonly spec?: BlueprintSpec
  readonly title?: string
  readonly label?: string
  readonly variant?: Variant | StyleVariantConfig
  readonly theme?: string
  readonly accent?: ColorValue
  readonly customThemes?: Readonly<Record<string, BlueprintTheme>>
  readonly projection?: Projection
  readonly grid?: Point
  readonly origin?: Point
  readonly seed?: number
  readonly nodes?: readonly NodeSpec[]
  readonly wires?: readonly WireSpec[]
  readonly dims?: readonly DimSpec[]
  readonly notes?: readonly NoteSpec[]
  readonly marks?: readonly MarkSpec[]
  readonly steps?: readonly StepSpec[]
  readonly layers?: readonly LayerSpec[]
  readonly interactive?: boolean
  readonly showControls?: boolean
  /**
   * Enables clicking or keyboard-activating parts to pin them and reveal
   * the detail/trace inspector bar below the diagram. Defaults to `false`.
   */
  readonly showInspector?: boolean
  readonly initialStep?: number
  readonly labels?: BlueprintLabels
  readonly class?: string
  readonly onSelect?: (partId: string | undefined) => void
  readonly onStepChange?: (stepIndex: number | undefined) => void
}

/**
 * Callout annotation pinned to percentage coordinates on a `<Shot>` frame.
 */
export interface ShotNote {
  readonly at: readonly [number, number]
  readonly text: string
  readonly n?: number | string
}

/**
 * Props accepted by the `<Shot>` annotated screenshot/media component.
 */
export interface ShotProps {
  readonly src?: string
  readonly alt?: string
  readonly label?: string
  readonly defaultAlt?: string
  readonly ratio?: string
  readonly notes?: readonly ShotNote[]
  readonly class?: string
}
