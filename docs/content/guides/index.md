+++
title = "Getting Started"
description = "Install lineform and @lineform/svelte, author your first schematic, and explore interactive features."
+++

# Getting Started

Lineform splits cleanly into two packages so you only pay for what you need:

- **`lineform`** :badge[v{{version}}]{tone="accent"} — Zero-dependency TypeScript compiler pipeline (lexer, parser, formatter, analyzer, recursive layout engine, obstacle-aware router, 4-variant SVG renderer, 8 dual-scheme themes, and pure interaction state machine). Works in Node, Bun, Deno, Vite, and browsers.
- **`@lineform/svelte`** — SSR-complete Svelte 5 `<Lineform>` and `<Shot>` components with 60fps DOM class syncing, path tracing, walkthrough steppers, layer filters, opt-in part inspector, and fullscreen pan/zoom.

## Installation

:::tabs{default="npm"}

::tab{label="npm" value="npm"}

```sh
npm install lineform
# optional Svelte 5 viewer
npm install @lineform/svelte
```

::

::tab{label="pnpm" value="pnpm"}

```sh
pnpm add lineform
# optional Svelte 5 viewer
pnpm add @lineform/svelte
```

::

::tab{label="bun" value="bun"}

```sh
bun add lineform
# optional Svelte 5 viewer
bun add @lineform/svelte
```

::

::tab{label="Prophecy Docs" value="prophecy"}
Prophecy `0.2+` bundles `lineform` and `@lineform/svelte` out of the box. Write fenced ` ```lineform ` (or ` ```lf `) blocks directly in any Markdown page — no extra setup required.
::

:::

## Your First Diagram

:::steps

::step{title="Author a schematic in the Lineform DSL"}
Compose containers (`row`, `col`, `group`, `auto`) with typed shapes (`box`, `store`, `chip`, `record`) and connect them with arrows (`->`):

```lineform [pipeline.lf]
@title "Ingestion Pipeline"

row gap=2 align=center {
  edge: box "Edge Collector" color=blue detail="Terminates TLS and batches events"
  proc: group "Processing" badge="ASYNC" {
    col gap=1 {
      norm: box "Normalizer" accent
      enrich: box "Enricher" color=cyan
      norm -> enrich
    }
  }
  wh: store "Warehouse" fill=hatch color=green detail="Columnar cold storage"
}

edge -> proc.norm "HTTPS"
proc.enrich -> wh "Parquet"
```

::

::step{title="Compile to standalone SVG in TypeScript or Node"}
Call `compile` for one-shot compilation, or `render(result.scene, { inline: true })` when embedding the SVG in an HTML email, static page, or image pipeline:

```ts [render.ts]
import { compile, render } from 'lineform'

const result = compile(source, {
  variant: 'draft',
  theme: 'cosmofi',
})

if (!result.ok) {
  for (const diag of result.diagnostics) {
    console.error(diag.code, diag.message)
  }
}

const standalone = render(result.scene, {
  prefix: 'ingest',
  inline: true,
})
```

::

::step{title="Mount interactively in Svelte 5"}
Pass the same DSL string (or a typed `Spec`) to `<Lineform>` from `@lineform/svelte`. SSR outputs the full SVG immediately with zero layout shift; client hydration attaches hover tracing, click-to-pin, steppers, layer filters, and fullscreen pan/zoom:

```svelte [IngestionDiagram.svelte]
<script lang="ts">
  import { Lineform } from '@lineform/svelte'

  import source from './pipeline.lf?raw'
</script>

<Lineform {source} variant="draft" inspector />
```

::

:::

Here is that exact diagram rendered live — hover any node to trace connected edges, click a node to pin and inspect its metadata, or click the corner expand button to open the fullscreen zoom stage:

```lineform inspector
@title "Ingestion Pipeline"

row gap=2 align=center {
  edge: box "Edge Collector" color=blue detail="Terminates TLS and batches events"
  proc: group "Processing" badge="ASYNC" {
    col gap=1 {
      norm: box "Normalizer" accent
      enrich: box "Enricher" color=cyan
      norm -> enrich
    }
  }
  wh: store "Warehouse" fill=hatch color=green detail="Columnar cold storage"
}

edge -> proc.norm "HTTPS"
proc.enrich -> wh "Parquet"
```

## Using Lineform Inside Prophecy

In any Prophecy `0.2+` documentation site, fenced ` ```lineform ` (or shorthand ` ```lf `) code blocks compile directly to interactive `<Lineform>` figures and are statically checked by `prophecy check --strict`:

````md
```lineform sketch theme=nord accent="#88C0D0" inspector
row gap=2 {
  a: box "Client"
  b: store "Database" fill=hatch
}
a -> b "SQL"
```
````

::callout
+++
type = "tip"
title = "Live visual development in a monorepo"
+++
This documentation site itself runs on `@ekesti/prophecy` with root workspace overrides (`"lineform": "workspace:*"` and `"@lineform/svelte": "workspace:*"`). Running `tsdown --watch` alongside `prophecy dev` hot-reloads every diagram immediately after any engine edit.
::

## Package Entrypoints

`lineform` exposes two clean, tree-shakable entrypoints:

| Entrypoint          | Purpose                                                                                                                         |
| :------------------ | :------------------------------------------------------------------------------------------------------------------------------ |
| `lineform`          | Core pipeline (`compile`, `render`, `parse`, `format`, `analyze`, `layout`, `lex`), diagnostics (`report`, `fix`), themes & CSS |
| `lineform/interact` | Headless interaction & viewport state machine (`createState`, `snapshot`, `inspect`, `hoverPart`, `pin`, `goStep`, `zoom`)      |

## FAQ

:::accordion
::accordion-item{title="Does lineform require a DOM or headless browser?" open=true}
No. Text metrics, container layout, obstacle routing, isometric projection, and SVG serialization are 100% pure TypeScript with zero DOM or native dependencies. It runs identically in Node, Bun, Deno, Cloudflare Workers, and browsers.
::

::accordion-item{title="Can I construct diagrams programmatically without the DSL?"}
Yes. Every `compile` call and `<Lineform spec={...} />` prop accepts a structured `Spec` object directly — and `format(spec)` converts any typed `Spec` back into canonical, round-trippable DSL source.
::

::accordion-item{title="How do I keep diagrams legible in both light and dark mode?"}
Stick to Lineform's semantic ANSI color names (`red`, `green`, `yellow`, `blue`, `magenta`, `cyan`, `accent`, `muted`) instead of hardcoded hex codes. All 8 built-in themes automatically swap light and dark palettes with tuned contrast ratios.
::
:::
