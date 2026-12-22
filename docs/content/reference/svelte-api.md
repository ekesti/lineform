+++
title = "Svelte 5 API"
description = "Complete component, prop, i18n label, and CSS token reference for @lineform/svelte."
+++

# Svelte 5 API (`@lineform/svelte`)

`@lineform/svelte` provides SSR-complete Svelte 5 components built on top of `lineform` with zero SVG re-serialization on interaction.

## Exports

- `@lineform/svelte` — `Lineform`, `Shot`, `VERSION`, plus TypeScript prop & IR types (`LineformProps`, `LineformLabels`, `ShotProps`, `ShotNote`, `AssetResolver`, `SvgAsset`, `SymbolDef`, `GridSpec`, `Spec`, `Scene`, `Options`, `Result`, `Diagnostic`, `Theme`, `Variant`, `VariantConfig`, etc.).
- `@lineform/svelte/lineform` — direct `<Lineform>` Svelte component entrypoint.
- `@lineform/svelte/shot` — direct `<Shot>` Svelte component entrypoint.

## `<Lineform>` Props

Provide diagram content via `source` (Lineform DSL), `spec` (structured `Spec`), or inline top-level spec props (`nodes`, `wires`, `styles`, `steps`, `layers`, `dims`, `notes`, `marks`).

::param-field{name="source" type="string"}
Lineform DSL source string to compile and render.
::

::param-field{name="spec" type="Spec"}
Structured TypeScript `Spec` alternative to `source`.
::

::param-field{name="title / caption" type="string"}
Optional accessible title and diagram caption (mirrors `@title` / `@caption`).
::

::param-field{name="variant" type="Variant | VariantConfig"}
Overrides the diagram's style variant (`'draft' | 'sketch' | 'technical' | 'minimal'` or custom config).
::

::param-field{name="theme" type="string"}
Overrides the diagram's dual-scheme ANSI color theme (defaults to `'cosmofi'`). Register custom themes via `themes`.
::

::param-field{name="accent" type="Color"}
Overrides the diagram's `--lf-accent` color (ANSI name or safe CSS color literal).
::

::param-field{name="themes" type="Readonly<Record<string, Theme>>"}
Optional map of custom themes created with `theme(...)`, keyed by theme name.
::

::param-field{name="icons / art" type="AssetResolver"}
Zero-bundle SVG asset resolvers (static map or `(name) => SvgAsset | undefined` callback) forwarded to SSR rendering, fullscreen pan/zoom, and WYSIWYG SVG copy. Resolves `icon="..."` and `art="..."` attributes before falling back to pure-DSL `@symbol` definitions.
::

::param-field{name="projection / grid / symbols / canvas / origin / seed / styles" type="Projection | GridSpec | Record<string, SymbolDef> | Point | number | StylePresetSpec[]"}
Inline spec overrides when composing a diagram via props instead of `source` or `spec`.
::

::param-field{name="interactive" type="boolean" default="true"}
Enables pointer hover tracing, click-to-pin, keyboard walkthrough navigation, and fullscreen inspection.
::

::param-field{name="controls" type="boolean" default="true"}
Displays interactive toolbar controls (fullscreen expand button, layer chips, and walkthrough stepper bar).
::

::param-field{name="inspector" type="boolean" default="false"}
Enables the integrated Trace & Part Inspector card (showing `sub`, `detail`, `ports`, `fields` with badges, and `href`) when a part is pinned or keyboard-focused.
::

::param-field{name="step" type="number"}
Zero-based index of the active walkthrough step on mount (when `@step` directives are declared).
::

::param-field{name="labels" type="LineformLabels"}
Optional i18n overrides for accessible dialog titles, toolbar buttons, trace mode names, and copy confirmations.
::

::param-field{name="onselect / onstep" type="(value: string | number | undefined) => void"}
Optional callbacks fired when the pinned part ID or active walkthrough step index changes.
::

::param-field{name="class" type="string"}
Additional CSS class names applied to the outer `<figure>` wrapper.
::

## Injecting Icons & Artwork in Svelte 5

Pass any static map or dynamic icon-library adapter (such as Lucide or Simple Icons) straight into `<Lineform>` without inflating the core `lineform` bundle:

:::code-group

```svelte [Static Icon & Art Map]
<script lang="ts">
  import { Lineform } from '@lineform/svelte'
  import type { AssetResolver } from '@lineform/svelte'

  const icons: AssetResolver = {
    clock:
      '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>',
    bolt: {
      viewBox: '0 0 24 24',
      body: '<path d="M13 2L3 14h9l-1 8 10-12h-9l1-8Z" />',
    },
  }

  const diagram = `
    row gap=2 align=center {
      sched: box "09:00" sub="UTC" icon="clock" divider mono
      fn: box "Worker" icon="bolt" accent
    }
    sched -> fn style=dotted mid=dot
  `
</script>

<Lineform source={diagram} {icons} />
```

```svelte [Dynamic Library Adapter]
<script lang="ts">
  import { Lineform } from '@lineform/svelte'
  import type { AssetResolver } from '@lineform/svelte'
  import * as simpleIcons from 'simple-icons'

  const icons: AssetResolver = (name) => {
    if (!name.startsWith('si:')) return undefined
    const key = `si${name.slice(3, 4).toUpperCase()}${name.slice(4)}`
    const entry = (
      simpleIcons as Record<string, { path: string } | undefined>
    )[key]
    return entry
      ? {
          viewBox: '0 0 24 24',
          body: `<path d="${entry.path}" fill="currentColor" />`,
        }
      : undefined
  }
</script>

<Lineform source={diagram} {icons} />
```

:::

## `<Shot>` Props

::param-field{name="src" type="string"}
Image URL to render inside the drafting frame. When omitted (and `art` is not set), renders a calibrated hatched placeholder.
::

::param-field{name="art" type="SvgAsset"}
Optional inline SVG artwork (`string` or `{ viewBox?, body }`) rendered directly inside the `<Shot>` frame instead of an external raster `src`.
::

::param-field{name="alt / defaultAlt" type="string"}
Accessible image alt text (`alt` falls back to `label` or `defaultAlt`).
::

::param-field{name="label" type="string"}
Caption text rendered below the frame.
::

::param-field{name="ratio" type="string"}
Optional CSS aspect-ratio override for the shot frame.
::

::param-field{name="notes" type="ShotNote[]"}
Array of `{ at: [xPercent, yPercent], n?: number | string, text: string }` callout pins positioned cleanly over the image.
::

::param-field{name="class" type="string"}
Additional CSS class names applied to the `<figure>` wrapper.
::

## CSS Custom Properties (`--lf-*`)

All components style themselves exclusively through `--lf-*` tokens so host sites can integrate them seamlessly without specificity overrides:

| Token                    | Purpose                                                                                              |
| :----------------------- | :--------------------------------------------------------------------------------------------------- |
| `--lf-ink`               | Primary foreground stroke and text color                                                             |
| `--lf-paper`             | Background canvas and text halo color                                                                |
| `--lf-surface`           | Elevated control bar, card, and chip surface                                                         |
| `--lf-accent`            | Active accent stroke and highlight color                                                             |
| `--lf-border`            | Hairline border for controls, groups, and frames                                                     |
| `--lf-muted`             | Secondary captions, wire labels, and notes                                                           |
| `--lf-font`              | UI and diagram label sans-serif stack                                                                |
| `--lf-mono`              | Code, port, badge, and technical ruler monospace stack                                               |
| `--lf-radius`            | Control button and panel corner radius                                                               |
| `--lf-dur` / `--lf-ease` | Base transition duration and easing curve                                                            |
| `--lf-ansi-*`            | Active theme's 8 ANSI colors (`red`, `green`, `yellow`, `blue`, `magenta`, `cyan`, `white`, `black`) |
