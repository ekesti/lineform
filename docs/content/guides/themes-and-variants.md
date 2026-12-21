+++
title = "Variants, Colors & Themes"
description = "Style variants (draft, sketch, technical, minimal), the ANSI + custom color model, 8 built-in dual-scheme themes, and --lf-* CSS custom properties."
+++

# Variants, Colors & Themes

Lineform separates **visual style** (`variant`), **color palette** (`theme` + `accent`), and **element color** (`color=...`) so every diagram adapts cleanly across dark and light color schemes without rewriting source text.

## Four Style Variants

Set `variant` via top-level DSL directive (`variant sketch`), compiler options, `<Lineform variant="technical" />`, or fenced block meta (` ```lineform sketch `):

:::tabs{default="draft"}

::tab{label="Draft (default)" value="draft"}
Clean technical drafting strokes over subtle fading graph paper. Balanced line weights and rounded corners for engineering documentation.

```lineform draft
title "Draft Variant"

row gap=2 align=center {
  client: box "Client" color=blue
  api: box "Gateway" accent
  db: store "Postgres" fill=hatch color=green
}

client -> api "HTTPS"
api -> db "SQL"
```

::

::tab{label="Sketch" value="sketch"}
Deterministic, seed-reproducible hand-drawn ink strokes and organic hatching (`seed 42`). Byte-identical across SSR and client hydration.

```lineform sketch
title "Sketch Variant"
seed 42

row gap=2 align=center {
  client: box "Client" color=blue
  api: box "Gateway" accent
  db: store "Postgres" fill=hatch color=green
}

client -> api "HTTPS"
api -> db "SQL"
```

::

::tab{label="Technical" value="technical"}
Monospace CAD aesthetic with perimeter ruler frames, tick marks, and sharp architectural corners.

```lineform technical
title "Technical Variant"

row gap=2 align=center {
  client: box "Client" color=blue
  api: box "Gateway" accent
  db: store "Postgres" fill=hatch color=green
}

client -> api "HTTPS"
api -> db "SQL"
```

::

::tab{label="Minimal" value="minimal"}
Paperless editorial styling with quiet line weights — blends directly into long-form prose and print layouts.

```lineform minimal
title "Minimal Variant"

row gap=2 align=center {
  client: box "Client" color=blue
  api: box "Gateway" accent
  db: store "Postgres" fill=hatch color=green
}

client -> api "HTTPS"
api -> db "SQL"
```

::

:::

## ANSI + Custom Color Model

Lineform intentionally models color by **ANSI color names** rather than rigid `ok`/`warn`/`error` status buckets. Every node, group, wire, and lane can use any ANSI name, `accent`, `muted`, or any safe CSS color literal (`#6A7038`, `oklch(...)`, `hsl(...)`, `rgb(...)`, `var(...)`):

| Color Name        | Role                                   | Dark (Cosmofi)        | Light (Cosmofi)       |
| :---------------- | :------------------------------------- | :-------------------- | :-------------------- |
| `red`             | Errors, critical paths, rejections     | `#DC8789`             | `#9A5255`             |
| `green`           | Storage, success, persistence          | `#A0A77B`             | `#6A7038`             |
| `yellow`          | Queues, caches, warnings, retry        | `#BD9976`             | `#8D6135`             |
| `blue`            | Ingress, clients, control planes       | `#A19EC2`             | `#696685`             |
| `magenta`         | Default accent, transforms, highlights | `#C88DA5`             | `#975172`             |
| `cyan`            | Streaming, workers, telemetry          | `#7DAD96`             | `#4C7663`             |
| `white` / `black` | Neutral structural tones               | `#C1BFB3` / `#92918B` | `#535248` / `#6E6D68` |
| `accent`          | Active theme or host accent            | `var(--lf-accent)`    | `var(--lf-accent)`    |

```lineform
title "Cosmofi ANSI Palette"

grid cols=4 gap=1.2 {
  c1: box "blue" color=blue
  c2: box "cyan" color=cyan
  c3: box "green" color=green
  c4: box "yellow" color=yellow
  c5: box "red" color=red
  c6: box "magenta" color=magenta
  c7: box "accent" accent
  c8: box "custom #8A6BBE" color="#8A6BBE"
}
```

::callout
+++
type = "tip"
title = "Hover preserves element colors"
+++
When hovering or tracing paths, Lineform strengthens the element's own color and stroke weight rather than flattening colored nodes into a single monochrome accent — keeping color semantics legible during exploration.
::

## Eight Built-In Dual-Scheme Themes

All 8 themes ship built into `lineform` with zero external theme packages and full light/dark parity. Switch themes with `theme <name>` or fenced block meta (`theme=nord`):

:::tabs{default="cosmofi"}

::tab{label="Cosmofi" value="cosmofi"}
Default warm editorial palette (_Starfield_ dark / _Daybreak_ light).

```lineform theme=cosmofi
row gap=1.8 align=center {
  a: box "Ingress" color=blue
  b: box "Engine" accent
  c: store "Ledger" fill=hatch color=green
  d: chip "Alerts" color=red
}
a -> b "events" color=cyan
b -> c "commit" color=green
b -> d "fault" style=dashed color=yellow
```

::

::tab{label="Catppuccin" value="catppuccin"}

```lineform theme=catppuccin
row gap=1.8 align=center {
  a: box "Ingress" color=blue
  b: box "Engine" accent
  c: store "Ledger" fill=hatch color=green
  d: chip "Alerts" color=red
}
a -> b "events" color=cyan
b -> c "commit" color=green
b -> d "fault" style=dashed color=yellow
```

::

::tab{label="Tokyo Night" value="tokyo-night"}

```lineform theme=tokyo-night
row gap=1.8 align=center {
  a: box "Ingress" color=blue
  b: box "Engine" accent
  c: store "Ledger" fill=hatch color=green
  d: chip "Alerts" color=red
}
a -> b "events" color=cyan
b -> c "commit" color=green
b -> d "fault" style=dashed color=yellow
```

::

::tab{label="Nord" value="nord"}

```lineform theme=nord
row gap=1.8 align=center {
  a: box "Ingress" color=blue
  b: box "Engine" accent
  c: store "Ledger" fill=hatch color=green
  d: chip "Alerts" color=red
}
a -> b "events" color=cyan
b -> c "commit" color=green
b -> d "fault" style=dashed color=yellow
```

::

::tab{label="Gruvbox" value="gruvbox"}

```lineform theme=gruvbox
row gap=1.8 align=center {
  a: box "Ingress" color=blue
  b: box "Engine" accent
  c: store "Ledger" fill=hatch color=green
  d: chip "Alerts" color=red
}
a -> b "events" color=cyan
b -> c "commit" color=green
b -> d "fault" style=dashed color=yellow
```

::

::tab{label="Rosé Pine" value="rose-pine"}

```lineform theme=rose-pine
row gap=1.8 align=center {
  a: box "Ingress" color=blue
  b: box "Engine" accent
  c: store "Ledger" fill=hatch color=green
  d: chip "Alerts" color=red
}
a -> b "events" color=cyan
b -> c "commit" color=green
b -> d "fault" style=dashed color=yellow
```

::

::tab{label="Dracula" value="dracula"}

```lineform theme=dracula
row gap=1.8 align=center {
  a: box "Ingress" color=blue
  b: box "Engine" accent
  c: store "Ledger" fill=hatch color=green
  d: chip "Alerts" color=red
}
a -> b "events" color=cyan
b -> c "commit" color=green
b -> d "fault" style=dashed color=yellow
```

::

::tab{label="Solarized" value="solarized"}

```lineform theme=solarized
row gap=1.8 align=center {
  a: box "Ingress" color=blue
  b: box "Engine" accent
  c: store "Ledger" fill=hatch color=green
  d: chip "Alerts" color=red
}
a -> b "events" color=cyan
b -> c "commit" color=green
b -> d "fault" style=dashed color=yellow
```

::

:::

## Custom Themes & CSS Tokens

Extend any built-in theme using `createTheme` and `renderThemeCss`, or override `--lf-*` CSS custom properties directly in your host stylesheet:

```ts [custom-theme.ts]
import { createTheme, renderThemeCss } from 'lineform/svg'

export const harbor = createTheme('harbor', 'cosmofi', {
  accent: 'cyan',
  dark: { cyan: '#79C4B4', blue: '#8CA8E8' },
  light: { cyan: '#2F6F63', blue: '#3D5A99' },
})

export const harborCss = renderThemeCss(harbor)
```

```css [theme-override.css]
:root {
  --lf-ink: #1e1e1e;
  --lf-paper: #faf9f6;
  --lf-accent: #4c7663;
  --lf-border: color-mix(in oklab, var(--lf-ink) 22%, transparent);
  --lf-muted: color-mix(in oklab, var(--lf-ink) 58%, var(--lf-paper));
  --lf-font: 'Inter', system-ui, sans-serif;
  --lf-mono: 'JetBrains Mono', monospace;
}
```
