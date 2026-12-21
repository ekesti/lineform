+++
title = "Core TypeScript API"
description = "Complete API reference for the zero-dependency lineform package and all 7 subpath exports."
+++

# Core TypeScript API (`lineform`)

The main `lineform` package has **zero runtime dependencies** and ships ESM `.js` + `.d.ts` bundles for `.` and every compiler stage subpath.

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
  readonly sourceName?: string
  readonly variant?: 'draft' | 'sketch' | 'technical' | 'minimal'
  readonly theme?: BuiltinThemeName | LineformTheme
  readonly accent?: string
  readonly idPrefix?: string
  readonly inlineStyles?: boolean
  readonly seed?: number
}
```

## DSL Frontend (`lineform/dsl`)

::param-field{name="lexLineform(source, sourceName?)" type="LexResult"}
Single-pass `charCodeAt` lexer producing `{ tokens, diagnostics }`.
::

::param-field{name="parseLineform(source, sourceName?)" type="ParseResult"}
Error-recovering recursive-descent parser returning `{ spec: LineformSpec, diagnostics }`.
::

::param-field{name="formatLineform(spec)" type="string"}
Canonical idempotent formatter turning any `LineformSpec` into idiomatic Lineform DSL source.
::

## Semantic Analysis & Diagnostics (`lineform/analyze` & `lineform/ir`)

::param-field{name="analyzeLineform(spec, sourceName?)" type="AnalyzedLineform"}
Resolves scoped/short IDs, ports, layers, relative-anchor cycles, wire endpoints, and emits `LineformAnalysis` hints + `LF2xxx`/`LF3xxx` diagnostics.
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

Pure, immutable state transitions powering hover previews, path tracing, walkthroughs, layer filtering, inspector data, and pan/zoom viewports:

```ts
import {
  clearHover,
  clearPin,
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
  toggleLayer,
  togglePinPart,
  viewportTransform,
  zoomAt,
} from 'lineform/interact'
```
