## Lineform

A schematic engine and DSL for composable 2D and isometric technical
diagrams. Lineform compiles a concise drafting language (or typed
TypeScript spec) into crisp, SSR-complete, accessible SVGs with
obstacle-aware orthogonal routing, ANSI and custom theme palettes, and
interactive exploration — with zero runtime dependencies in the core
package.

[Core](packages/lineform) · [Svelte](packages/svelte) · [License](LICENSE)

### Quick Start

```sh
npm install lineform
# optional Svelte 5 interactive viewer
npm install @lineform/svelte
```

Headless TypeScript / Node / browser (`lineform`):

```ts
import { compile, render } from 'lineform'

const result = compile(`
  row gap=2 {
    a: box "Ingest"
    b: store "Warehouse" fill=hatch
  }
  a -> b "stream"
`)

if (result.ok) {
  const svg = render(result.scene, {
    prefix: 'arch',
    inline: true,
  })
}
```

Svelte 5 (`@lineform/svelte`):

```svelte
<script lang="ts">
  import { Lineform, Shot } from '@lineform/svelte'

  const diagram = `
    row gap=2 {
      web: box "Web" detail="SvelteKit SSR"
      db: store "Postgres" fill=hatch
    }
    web -> db "SQL"
  `
</script>

<Lineform source={diagram} variant="draft" />

<Shot
  src="/captures/overview.png"
  label="Drafting workspace"
  notes={[{ at: [25, 40], n: 1, text: 'Stage' }]}
/>
```

### Packages

- **`lineform`** ([packages/lineform](packages/lineform)) — Zero-dependency
  compiler pipeline: lexer, parser, formatter, semantic analyzer with
  actionable diagnostics and auto-fixes, recursive composable layout
  engine, multi-pass obstacle-aware wire router, 4-variant SVG renderer,
  8 dual-scheme ANSI themes, and pure interaction state machine.
- **`@lineform/svelte`** ([packages/svelte](packages/svelte)) —
  SSR-complete Svelte 5 `<Lineform>` and `<Shot>` components with 60fps DOM
  class syncing, click-to-pin path tracing, walkthrough steppers, layer
  filters, opt-in part inspector, and frameless translucent fullscreen
  pan/zoom.

### DSL Overview

```lineform
@title "Request Lifecycle"
@variant draft

@layer obs "Observability" visible=false
@style telemetry { color=magenta layer=obs }

row gap=2 align=center {
  client: box "Client" href="https://example.com"
  edge: group "Edge Layer" badge="TLS" {
    auto dir=tb gap=1 {
      waf: box "WAF"
      auth: box "Auth"
      waf -> auth
    }
  }
  col gap=1.5 align=center {
    api: box "API" sub="REST gateway" ports=[in, db] detail="REST gateway"
    db: store "Postgres" fill=hatch
    metrics: chip "Metrics" use=telemetry
  }
}

client -> edge.waf "HTTPS"
edge.auth -> api.in "JWT"
api.db -> db "SQL"
api --> metrics use=telemetry

dim client#w .. api#e "request path"
note api side=n "Primary handler" n=1

@step "Ingress" focus=[client, edge.waf] wires=[client->edge.waf] caption="TLS termination at edge"
@step "Persistence" focus=[api, db] wires=[api.db->db] caption="Query execution"
```

### Layouts & Shapes

Every container measures its children recursively and nests arbitrarily
(`auto` inside `group` inside `row`, `row` inside isometric `plate`, `auto`
inside `manual`, etc.):

- **`row` / `col`** — Horizontal and vertical flex flows (`gap`, `align`,
  `justify`, `wrap`).
- **`grid`** — CSS-Grid-style tracks (`cols`, `gap`, `col_gap`, `row_gap`,
  `col_span`, `row_span`, `row`, `col`).
- **`group`** — Framed region (`id: group "Title"`) with `badge`, `border`
  (`dashed` | `solid` | `none`), and scoped IDs (`edge.waf`).
- **`auto`** — Layered Sugiyama DAG layout (`dir=lr|tb|rl|bt`, cycle
  breaking, barycenter crossing reduction).
- **`lanes`** — Swimlane timelines with calibrated axis ticks, `phase`
  headers, and stacked `bar` / `region` spans (`from`, `to`, optional
  `lanes=[...]`).
- **`sequence`** — Message sequence diagrams with lifelines, self-calls,
  and structured `alt ... else ...` / `opt` / `loop` frames.
- **`stack`** — Exploded 2.5D isometric stacks and scenes (`@projection iso`,
  `@grid iso dashed`, `dz`, nested 2D layouts projected onto `plate` surfaces,
  upright `plane=xz|yz` walls, custom `depth` & `wall=solid|dots|layered`,
  `shadow=dots|soft`, and vertical risers).
- **`manual`** — Explicit grid coordinates (`at=[x, y]`), relative anchors
  (`right_of`, `left_of`, `above`, `below`, `between`, including `#tick`/`#stop`
  axis targets), and `nudge`.

Shapes: `box` · `plate` · `store` · `bus` · `chip` · `circle` · `start` ·
`end` · `diamond` · `cards` · `record` · `packet` · `bar` · `region` ·
`label` · `axis` — with `chrome=window`, `fill=lines`, `mono`, `radius=pill`,
`divider`, `shadow`, zero-bundle pluggable `icon=` / `art=` resolvers (`AssetResolver`
or pure-DSL `@symbol`), and wire `style=dotted`, `mid=dot|chevron`, and
`start`/`end=dot` markers.

### Variants & Themes

- **Variants**: `draft` (default) · `sketch` (seed-reproducible hand-drawn)
  · `technical` (CAD ruler ticks) · `minimal` (paperless editorial).
- **Colors**: ANSI names (`red`, `green`, `yellow`, `blue`, `magenta`,
  `cyan`, `accent`, `muted`) plus any custom CSS color literal.
- **Built-in dual-scheme themes**: `cosmofi` (default) · `catppuccin` ·
  `tokyo-night` · `nord` · `gruvbox` · `rose-pine` · `dracula` ·
  `solarized`.

Override tokens anywhere in CSS:

```css
:root {
  --lf-ink: #1e1e1e;
  --lf-paper: #ffffff;
  --lf-accent: #2563eb;
  --lf-border: color-mix(in oklab, var(--lf-ink) 22%, transparent);
  --lf-muted: color-mix(in oklab, var(--lf-ink) 58%, var(--lf-paper));
}
```

### Contributing

```sh
direnv allow           # Nix dev shell from flake.nix
bun install
bun run build
bun run fmt:check && bun run lint && bun run check && bun run test
```

### Release

Both `lineform` and `@lineform/svelte` publish via GitHub Actions OIDC
trusted publishing (`release.yml`). Bump versions in both package
manifests, run `bun install`, commit, and push a matching `v<version>` tag.

### License

Copyright © 2026 Yu (Ekesti Labs)

Lineform is licensed under the [MIT License](LICENSE).
