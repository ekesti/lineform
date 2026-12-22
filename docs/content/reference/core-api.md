+++
title = "Core TypeScript API"
description = "Complete API reference for the zero-dependency lineform package, unified Options, canonical IR types, and headless lineform/interact."
+++

# Core TypeScript API (`lineform`)

The main `lineform` package has **zero runtime dependencies** and ships two clean ESM `.js` + `.d.ts` entrypoints: `lineform` (core pipeline, diagnostics, themes, and variants) and `lineform/interact` (headless interaction & viewport controller).

## Compilation & Rendering

::param-field{name="compile(input, options?)" type="Result"}
Runs the full pipeline: `parse` (when `input` is a DSL string) → `analyze` → `layout` → `render`. Always returns `{ ok, spec, analyzed, scene, svg, diagnostics }` — even on syntax errors, `svg` contains the best-effort recovered diagram.
::

::param-field{name="render(input, options?)" type="string"}
Renders a laid-out `Scene`, structured `Spec`, or Lineform DSL string directly into accessible `<svg>...</svg>` markup with minimal `<defs>` and optional embedded `<style>` (`inline: true`).
::

### `Options`

Shared by both `compile` and `render`:

```ts
export interface Options {
  readonly prefix?: string
  readonly variant?: Variant | VariantConfig
  readonly theme?: string
  readonly accent?: Color
  readonly themes?: Readonly<Record<string, Theme>>
  readonly icons?: AssetResolver
  readonly art?: AssetResolver
  readonly inline?: boolean
  readonly state?: InteractionSnapshot
  readonly class?: string
  readonly armed?: boolean
  readonly live?: boolean
}
```

## Zero-Bundle Pluggable Assets (`icons` & `art`)

`lineform` intentionally bundles **zero** third-party icon packs or UI mockup chrome. Instead, pass an `AssetResolver` to `compile()` or `render()` via `options.icons` (compact glyphs for `icon="..."`) and `options.art` (interior SVG artwork for `art="..."` — the right extension point for window frames, editor mockups, or custom product illustrations):

```ts
export type SvgAsset =
  | string
  | { readonly viewBox?: string; readonly body: string }

export type AssetResolver =
  | Readonly<Record<string, SvgAsset>>
  | ((name: string) => SvgAsset | undefined)

export interface SymbolDef {
  readonly name: string
  readonly path: string
  readonly viewBox?: string
  readonly span?: Span
}
```

Resolution order for every node:

1. Host-injected `icons` / `art` resolver (`art` falls back to `icons` when not found in `art`).
2. Pure-DSL `@symbol <name> path="..." [view_box="..."]` definitions declared in the diagram.
3. Graceful no-op fallback if unresolved (never throws; label/frame renders normally).

All injected icons and artwork are wrapped inside `wrapIsoPlane(...)`, so they automatically inherit `currentColor` and project cleanly onto 2D, isometric `xy`, and upright `xz`/`yz` planes.

:::code-group

```ts [Static Map]
import { compile } from 'lineform'

const { svg } = compile(source, {
  icons: {
    clock:
      '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>',
    edge: {
      viewBox: '0 0 24 24',
      body: '<path d="M12 2L2 7l10 5 10-5-10-5Z" />',
    },
  },
  art: {
    mockup: {
      viewBox: '0 0 120 64',
      body: '<rect x="6" y="6" width="108" height="52" rx="4" />',
    },
  },
})
```

```ts [Dynamic Adapter (Lucide / Simple Icons)]
import { compile } from 'lineform'
import type { AssetResolver } from 'lineform'
import * as simpleIcons from 'simple-icons'

const icons: AssetResolver = (name) => {
  if (name.startsWith('si:')) {
    const key = `si${name.slice(3, 4).toUpperCase()}${name.slice(4)}`
    const icon = (
      simpleIcons as Record<string, { path: string } | undefined>
    )[key]
    if (icon)
      return {
        viewBox: '0 0 24 24',
        body: `<path d="${icon.path}" fill="currentColor" />`,
      }
  }
  return undefined
}

const { svg } = compile(source, { icons })
```

:::

Validation helpers `isSafeSvgPath(path)` and `isSafeViewBox(viewBox)` are also exported from `lineform` for validating user-supplied `@symbol` paths before building a programmatic `Spec`.

## Canonical IR Types

Programmatic callers can construct a typed `Spec` directly and pass it to `compile`, `render`, or `<Lineform spec={...} />`, or serialize it back to canonical DSL with `format(spec)`:

```ts
export interface Spec {
  readonly title?: string
  readonly caption?: string
  readonly variant?: Variant
  readonly theme?: string
  readonly accent?: Color
  readonly projection?: Projection
  readonly grid?: GridSpec
  readonly canvas?: Point
  readonly origin?: Point
  readonly seed?: number
  readonly portLabels?: boolean
  readonly symbols?: Readonly<Record<string, SymbolDef>>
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
  readonly color?: Color
  readonly accent?: boolean
  readonly fill?: Fill
  readonly border?: GroupBorder
  readonly badge?: string
  readonly style?: WireStyle
  readonly curve?: WireCurve
  readonly arrow?: ArrowKind
  readonly mid?: WireMidMarker
  readonly start?: WireEndMarker
  readonly end?: WireEndMarker
  readonly align?: Align
  readonly justify?: Justify
  readonly gap?: number
  readonly colGap?: number
  readonly rowGap?: number
  readonly padding?: number
  readonly layer?: string
  readonly portLabels?: boolean
  readonly depth?: number
  readonly wall?: WallStyle
  readonly mono?: boolean
  readonly radius?: RadiusStyle
  readonly divider?: boolean
}

export interface FieldEntry {
  readonly name: string
  readonly type?: string
  readonly bits?: number
  readonly color?: Color
  readonly badge?: string
  readonly detail?: string
}
```

Key IR highlights:

- `Spec.caption`, `Spec.canvas`, `Spec.grid` (`@grid`), and `Spec.symbols` (`@symbol`).
- `NodeCommonSpec.sub`, `radius`, `icon`, `art`, and `use?: readonly string[]` on nodes, containers, wires, dims, marks, and lane phases.
- `ShapeNodeSpec` isometric & typographic fields (`plane?: IsoPlane`, `depth?: number`, `wall?: WallStyle`, `mono?: boolean`, `divider?: boolean`), calibrated 1D `axis` fields (`from`, `to`, `step`, `ticks`, `labels`, `stops`, `unit`, `dir`, `arrow`, `length`), `fields?: readonly FieldEntry[]` for `record` / `packet`, `lanes?: readonly string[]` for partial-lane `region` bands, and scoped `wires` / `dims` / `notes` / `marks` on `plate` and container nodes.
- `WireSpec` markers (`style: 'line' | 'dashed' | 'dotted' | 'signal'`, `mid?: 'dot' | 'chevron'`, `start?: 'none' | 'arrow' | 'dot'`, `end?: 'none' | 'arrow' | 'dot'`).
- Ordered `ContainerNodeSpec.items?: readonly SequenceItemSpec[]` and `SequenceFrameSpec.branches?: readonly SequenceBranchSpec[]` for chronological `sequence` layouts and `alt ... else ...` fragments.

## Individual Pipeline Stages

::param-field{name="lex(source, name?)" type="LexResult"}
Single-pass `charCodeAt` lexer producing `{ tokens, diagnostics }`.
::

::param-field{name="parse(source, name?)" type="ParseResult"}
Error-recovering recursive-descent parser returning `{ spec: Spec, diagnostics }`.
::

::param-field{name="format(spec)" type="string"}
Canonical idempotent formatter turning any `Spec` into idiomatic Lineform DSL source.
::

::param-field{name="analyze(spec, diagnostics?, themes?)" type="Analyzed"}
Resolves `@style` presets, scoped/short IDs, `.` ports/fields vs. `#` geometric sides, `@layer` refs, relative-anchor cycles, wire endpoints, and emits `Analysis` hints + `LF2xxx`/`LF3xxx` diagnostics.
::

::param-field{name="layout(analyzed)" type="Scene"}
Computes recursive container geometry, routes all wires cleanly around obstacles and group borders, aligns corridor pills, and emits a render-ready `Scene`.
::

## Diagnostics

::param-field{name="report(diagnostic, source?)" type="string"}
Formats a `Diagnostic` with 1-based `line:col`, caret underline snippet, `hint`, `fix` preview, and related declaration spans.
::

::param-field{name="fix(source, suggestion)" type="string"}
Applies a diagnostic's `Fix` byte-range edit cleanly to DSL source text.
::

## Themes, Variants & Styles

::param-field{name="CSS / THEMES_CSS" type="string"}
Base stylesheet and all 8 built-in dual-scheme theme definitions ready to inject into a `<style>` tag or bundler.
::

::param-field{name="THEMES / VARIANTS" type="Record"}
Built-in theme palettes (`cosmofi`, `catppuccin`, `tokyo-night`, `nord`, `gruvbox`, `rose-pine`, `dracula`, `solarized`) and rendering variants (`draft`, `sketch`, `technical`, `minimal`).
::

::param-field{name="theme(name, base, overrides)" type="Theme"}
Derives a custom dual-scheme theme from any built-in theme. Render its CSS with `themeCss(custom)` and resolve by name via `resolveTheme(name, themes)`.
::

::param-field{name="variant(name, base, overrides)" type="VariantConfig"}
Derives a custom rendering variant from `draft`, `sketch`, `technical`, or `minimal`. Resolve via `resolveVariant(v)`.
::

## Interaction State Machine (`lineform/interact`)

Pure, immutable state transitions powering hover previews, path tracing, walkthroughs, layer filtering, inspector data (`InspectorInfo.sub`), and pan/zoom viewports:

```ts
import {
  clearHover,
  clearPin,
  clearStep,
  createState,
  createViewport,
  fit,
  goStep,
  hoverPart,
  hoverWire,
  inspect,
  nextStep,
  pan,
  pin,
  prevStep,
  resetLayers,
  resetViewport,
  setLayer,
  setViewport,
  snapshot,
  toggleLayer,
  togglePin,
  trace,
  transform,
  zoom,
  zoomIn,
  zoomOut,
} from 'lineform/interact'
```
