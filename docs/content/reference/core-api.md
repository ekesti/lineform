+++
title = "Core TypeScript API"
description = "Complete API reference for the zero-dependency lineform package, canonical v0.2 IR types, and all 7 subpath exports."
+++

# Core TypeScript API (`lineform`)

The main `lineform` package has **zero runtime dependencies** and ships ESM `.js` + `.d.ts` bundles for `.` and every compiler stage subpath (`IR_SCHEMA_VERSION = 2`).

## High-Level Compilation

::param-field{name="compileLineform(input, options?)" type="CompileResult"}
Runs the full pipeline: `parseLineform` (when `input` is a DSL string) → `analyzeLineform` → `layoutLineform` → `renderSvg`. Always returns `{ ok, spec, analyzed, scene, svg, diagnostics }` — even on syntax errors, `svg` contains the best-effort recovered diagram.
::

::param-field{name="compileLineformSvg(input, options?)" type="string"}
Convenience wrapper returning the rendered standalone `<svg>...</svg>` markup directly.
::

### `CompileOptions`

```ts
export interface CompileOptions {
  readonly variant?: Variant | StyleVariantConfig
  readonly theme?: string
  readonly accent?: ColorValue
  readonly customThemes?: Readonly<Record<string, LineformTheme>>
  readonly idPrefix?: string
  readonly inlineStyles?: boolean
  readonly activeState?: InteractionSnapshot
  readonly className?: string
  readonly armed?: boolean
  readonly live?: boolean
}
```

## Canonical IR Types (`lineform/ir`)

Programmatic callers can construct a typed `LineformSpec` directly and pass it to `compileLineform` or `<Lineform spec={...} />`, or serialize it back to canonical DSL with `formatLineform(spec)`:

```ts
export interface LineformSpec {
  readonly title?: string
  readonly caption?: string
  readonly variant?: Variant
  readonly theme?: string
  readonly accent?: ColorValue
  readonly projection?: Projection
  readonly canvas?: Point
  readonly origin?: Point
  readonly seed?: number
  readonly portLabels?: boolean
  readonly styles?: readonly StylePresetSpec[]
  readonly nodes: readonly NodeSpec[]
  readonly wires?: readonly WireSpec[]
  readonly dims?: readonly DimSpec[]
  readonly notes?: readonly NoteSpec[]
  readonly marks?: readonly MarkSpec[]
  readonly steps?: readonly StepSpec[]
  readonly layers?: readonly LayerSpec[]
}

export interface StylePresetSpec {
  readonly name: string
  readonly color?: ColorValue
  readonly accent?: boolean
  readonly fill?: Fill
  readonly border?: GroupBorder
  readonly badge?: string
  readonly style?: WireStyle
  readonly curve?: WireCurve
  readonly arrow?: ArrowKind
  readonly align?: Align
  readonly justify?: Justify
  readonly gap?: number
  readonly colGap?: number
  readonly rowGap?: number
  readonly padding?: number
  readonly layer?: string
  readonly portLabels?: boolean
}

export interface FieldEntry {
  readonly name: string
  readonly type?: string
  readonly bits?: number
  readonly color?: ColorValue
  readonly badge?: string
  readonly detail?: string
}
```

Key v0.2 IR highlights:

- `LineformSpec.caption` and `LineformSpec.canvas` (mapped from `@caption` and `@canvas`).
- `NodeCommonSpec.sub` for shape subtitles and `use?: readonly string[]` on nodes, containers, wires, dims, marks, and lane phases.
- `ShapeNodeSpec.fields?: readonly FieldEntry[]` for structured `record` / `packet` blocks, `ShapeNodeSpec.lanes?: readonly string[]` for partial-lane `region` bands, and scoped `wires` / `dims` / `notes` / `marks` on `plate` and container nodes.
- Ordered `ContainerNodeSpec.items?: readonly SequenceItemSpec[]` and `SequenceFrameSpec.branches?: readonly SequenceBranchSpec[]` for chronological `sequence` layouts and `alt ... else ...` fragments.

## DSL Frontend (`lineform/dsl`)

::param-field{name="lexLineform(source, sourceName?)" type="LexResult"}
Single-pass `charCodeAt` lexer producing `{ tokens, diagnostics }`.
::

::param-field{name="parseLineform(source, sourceName?)" type="ParseResult"}
Error-recovering recursive-descent parser returning `{ spec: LineformSpec, diagnostics }`.
::

::param-field{name="formatLineform(spec)" type="string"}
Canonical idempotent formatter turning any `LineformSpec` into idiomatic Lineform v0.2 DSL source.
::

## Semantic Analysis & Diagnostics (`lineform/analyze` & `lineform/ir`)

::param-field{name="analyzeLineform(spec, initialDiagnostics?, customThemeNames?)" type="AnalyzedLineform"}
Resolves `@style` presets, scoped/short IDs, `.` ports/fields vs. `::` geometric sides, `@layer` refs, relative-anchor cycles, wire endpoints, and emits `LineformAnalysis` hints + `LF2xxx`/`LF3xxx` diagnostics.
::

::param-field{name="formatDiagnostic(diagnostic, source?)" type="string"}
Formats a `Diagnostic` with 1-based `line:col`, caret underline snippet, `hint`, `fix` preview, and related declaration spans.
::

::param-field{name="applyFix(source, fix)" type="string"}
Applies a diagnostic's `FixSuggestion` byte-range edits cleanly to DSL source text.
::

::param-field{name="hasErrors(diagnostics)" type="boolean"}
Returns `true` if any diagnostic has `severity === 'error'`.
::

## Layout, Routing & SVG (`lineform/layout`, `lineform/route`, `lineform/svg`)

::param-field{name="layoutLineform(analyzed)" type="LineformScene"}
Computes recursive container geometry, routes all wires cleanly around obstacles and group chrome, aligns corridor pills, and emits a render-ready `LineformScene`.
::

::param-field{name="renderSvg(scene, options?)" type="string"}
Serializes a `LineformScene` into accessible SVG markup with minimal `<defs>`, glyph-tight `.lf-halo` styles, and optional embedded `<style>` (`inlineStyles: true`).
::

::param-field{name="LINEFORM_CSS / BUILTIN_THEMES_CSS" type="string"}
Base stylesheet and all 8 built-in dual-scheme theme definitions ready to inject into a `<style>` tag or bundler.
::

::param-field{name="createTheme(name, base, overrides)" type="LineformTheme"}
Derives a custom dual-scheme theme from any built-in theme (`cosmofi`, `nord`, `catppuccin`, etc.). Render its CSS with `renderThemeCss(theme)`.
::

::param-field{name="createVariant(name, base, overrides)" type="StyleVariantConfig"}
Derives a custom rendering variant from `draft`, `sketch`, `technical`, or `minimal`.
::

## Interaction State Machine (`lineform/interact`)

Pure, immutable state transitions powering hover previews, path tracing, walkthroughs, layer filtering, inspector data (`InspectorInfo.sub`), and pan/zoom viewports:

```ts
import {
  clearHover,
  clearPin,
  clearStep,
  createInteractionState,
  fitToBox,
  getInspectorInfo,
  getInteractionSnapshot,
  goToStep,
  hoverPart,
  hoverWire,
  nextStep,
  panBy,
  pinPart,
  prevStep,
  resetLayers,
  resetViewport,
  setLayerVisible,
  setTraceMode,
  setViewport,
  toggleLayer,
  togglePinPart,
  viewportTransform,
  zoomAt,
  zoomIn,
  zoomOut,
} from 'lineform/interact'
```
