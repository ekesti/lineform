# Blueprint

Technical schematic compiler, recursive composable layout engine, and
interactive Svelte 5 viewer.

Blueprint turns a concise drafting DSL (or typed TypeScript spec) into
crisp, SSR-complete, accessible SVGs with zero runtime layout shifts,
obstacle-aware orthogonal routing, and publication-grade interactive
exploration.

## Packages

| Package                    | Description                                                                                                                                                                                                                                                |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@ekesti/blueprint-core`   | Zero-dependency compiler pipeline: lexer/parser/formatter, semantic analyzer with Rust/Oxc-style diagnostics & auto-fixes, recursive composable layout engine, obstacle-aware A\* wire router, 4-variant SVG renderer, and pure interaction state machine. |
| `@ekesti/blueprint-svelte` | SSR-complete Svelte 5 `<Blueprint>` and `<Shot>` components with 60fps DOM class syncing, click-to-pin path tracing, walkthrough steppers, layer filters, part inspector, and fullscreen pan/zoom modal.                                                   |

## DSL Quickstart

```blueprint
title "Request Lifecycle"
variant draft

layer obs "Observability" visible=false

row gap=2 align=center {
  client: box "Client" href="https://example.com"
  group edge "Edge Layer" badge="TLS" {
    auto dir=tb gap=1 {
      waf: box "WAF"
      auth: box "Auth"
      waf -> auth
    }
  }
  col gap=1.5 align=center {
    api: box "API" ports=[in, db] detail="REST gateway"
    db: store "Postgres" fill=hatch
    metrics: chip "Metrics" layer=obs
  }
}

client -> edge.waf "HTTPS"
edge.auth -> api.in "JWT"
api.db -> db "SQL"
api -> metrics layer=obs

dim client.w .. api.e "request path"
note api side=n "Primary handler" n=1

step "Ingress" focus=[client, edge.waf] wires=[client->edge.waf] caption="TLS termination at edge"
step "Persistence" focus=[api, db] wires=[api.db->db] caption="Query execution"
```

## Nestable Layouts

Every container measures its children recursively and can be nested
arbitrarily (`auto` inside `group` inside `row`, `row` inside isometric
`plate`, `auto` inside `manual`, etc.):

- **`row`** — Horizontal flex flow (`gap`, `align`, `justify`, `wrap`).
- **`col`** — Vertical flex flow (`gap`, `align`, `justify`, `wrap`).
- **`grid`** — CSS-Grid-style tracks (`cols`, `gap`, child `colSpan` / `rowSpan`).
- **`group`** — Framed region with title, optional `badge`, `border` (`dashed` | `solid` | `none`), and scoped IDs (`edge.waf`).
- **`auto`** — Layered Sugiyama DAG layout (`dir=lr|tb|rl|bt`, cycle breaking, barycenter crossing reduction).
- **`lanes`** — Swimlane timelines with calibrated axis ticks and auto-stacked `bar` spans (`from`, `to`).
- **`stack`** — Exploded isometric elevation stacks (`projection iso`, `dz`, nested 2D layouts projected onto `plate` surfaces, vertical risers).
- **`manual`** — Explicit grid coordinates (`at=[x, y]`), relative anchors (`right_of`, `left_of`, `above`, `below`, `between`), and `nudge`.

### Shapes

`box` · `plate` · `store` · `bus` · `chip` · `circle` · `bar` · `label`

## Style Variants & Tokens

Pass `variant` in the DSL, compiler options, or component props:

- **`draft`** (default) — Clean technical drafting lines on fading graph paper.
- **`sketch`** — Deterministic, seed-reproducible hand-drawn ink strokes & hatching.
- **`technical`** — Monospace CAD aesthetic with perimeter ruler ticks and sharp corners.
- **`minimal`** — Paperless editorial diagramming with quiet line weights.

Override theme tokens anywhere in CSS:

```css
:root {
  --bp-ink: #1e1e1e;
  --bp-paper: #ffffff;
  --bp-accent: #2563eb;
  --bp-border: color-mix(in oklab, var(--bp-ink) 22%, transparent);
  --bp-muted: color-mix(in oklab, var(--bp-ink) 58%, var(--bp-paper));
}
```

## Usage

### TypeScript / Headless SVG (`@ekesti/blueprint-core`)

```ts
import { compileBlueprint, renderSvg } from '@ekesti/blueprint-core'

const result = compileBlueprint(`
  row gap=2 {
    a: box "Ingest"
    b: store "Warehouse" fill=hatch
  }
  a -> b "stream"
`)

if (result.ok) {
  const standaloneSvg = renderSvg(result.scene, {
    idPrefix: 'arch',
    inlineStyles: true,
  })
}
```

### Svelte 5 (`@ekesti/blueprint-svelte`)

```svelte
<script lang="ts">
  import { Blueprint, Shot } from '@ekesti/blueprint-svelte'

  const diagram = `
    row gap=2 {
      web: box "Web" detail="SvelteKit SSR"
      db: store "Postgres" fill=hatch
    }
    web -> db "SQL"
  `
</script>

<Blueprint source={diagram} variant="draft" />

<Shot
  src="/captures/overview.png"
  label="Drafting workspace"
  notes={[{ at: [25, 40], n: 1, text: 'Stage' }]}
/>
```

### Interactive Features

- **Hover & Click-to-Pin Path Tracing** — Hover previews adjacent paths at
  60fps via direct DOM class syncing (no SVG re-serialization). Click a part
  to pin focus and switch between `Direct`, `Upstream`, `Downstream`, and
  `All` trace modes (`Esc` clears).
- **Walkthrough Steppers** — Declaring `step` blocks renders an accessible
  stepper with `←`/`→` keyboard support and `aria-live="polite"` captions.
- **Layer Filtering** — Declaring `layer` blocks adds live visibility toggle
  chips.
- **Part Inspector** — Pinned or keyboard-focused parts with metadata show
  their shape, detail copy, port chips, clickable incoming/outgoing jumps,
  and external `href` links.
- **Fullscreen Pan & Zoom Modal** — Accessible dialog with focus trapping,
  drag-to-pan, `+`/`−`/`Fit` and `Ctrl/Meta + Wheel` zoom, mobile portrait
  90° auto-rotation, and one-click standalone SVG copy.
- **Actionable Diagnostics** — Invalid DSL renders caret-underlined error
  snippets, hints, and fix suggestions while preserving any recovered partial
  SVG.

## Development

```sh
nix develop -c bun run fmt:check
nix develop -c bun run lint
nix develop -c bun run check
nix develop -c bun run test
```
