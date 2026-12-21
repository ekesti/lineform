+++
title = "Svelte 5 API"
description = "Complete component, prop, i18n label, CSS token, and helper reference for @lineform/svelte."
+++

# Svelte 5 API (`@lineform/svelte`)

`@lineform/svelte` provides SSR-complete Svelte 5 components built on top of `lineform` with zero SVG re-serialization on interaction.

## Exports

- `@lineform/svelte` — `Lineform`, `Shot`, `LINEFORM_SVELTE_VERSION`, DOM/hover/motion/scrollFade helpers, plus re-exported core helpers (`compileLineform`, `renderSvg`, `LINEFORM_CSS`, etc.).
- `@lineform/svelte/lineform` — direct `<Lineform>` Svelte component entrypoint.
- `@lineform/svelte/shot` — direct `<Shot>` Svelte component entrypoint.

## `<Lineform>` Props

::param-field{name="source" type="string"}
Lineform DSL source string to compile and render.
::

::param-field{name="spec" type="LineformSpec"}
Structured TypeScript `LineformSpec` alternative to `source`.
::

::param-field{name="variant" type="'draft' | 'sketch' | 'technical' | 'minimal'"}
Overrides the diagram's style variant.
::

::param-field{name="theme" type="BuiltinThemeName | LineformTheme"}
Overrides the diagram's dual-scheme ANSI color theme (defaults to `'cosmofi'`).
::

::param-field{name="accent" type="string"}
Overrides the diagram's `--lf-accent` color (ANSI name or CSS color).
::

::param-field{name="showInspector" type="boolean" default="false"}
Enables the integrated Trace & Part Inspector card when a part is pinned or keyboard-focused.
::

::param-field{name="initialStep" type="number" default="0"}
Zero-based index of the active walkthrough step on mount (when `step` blocks are declared).
::

::param-field{name="expandable" type="boolean" default="true"}
Shows the corner expand trigger for the frameless translucent fullscreen pan/zoom modal.
::

::param-field{name="labels" type="LineformLabels"}
Optional i18n overrides for accessible dialog titles, toolbar buttons, trace mode names, and copy confirmations.
::

## `<Shot>` Props

::param-field{name="src" type="string"}
Image URL to render inside the drafting frame. When omitted, renders a calibrated hatched placeholder.
::

::param-field{name="alt" type="string"}
Accessible image alt text (defaults to `label`).
::

::param-field{name="label" type="string"}
Caption text rendered below the frame.
::

::param-field{name="notes" type="ShotNote[]"}
Array of `{ at: [xPercent, yPercent], n?: number, text: string }` callout pins positioned cleanly over the image.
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
