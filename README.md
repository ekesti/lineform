### Lineform

A schematic engine and DSL for composable 2D and isometric technical
diagrams.

Lineform compiles a concise drafting DSL (or typed TypeScript spec) into
crisp, SSR-complete, accessible SVGs with zero runtime layout shifts,
obstacle-aware orthogonal routing, ANSI + custom theme palettes, and
interactive exploration.

#### Packages

- [`packages/lineform`](packages/lineform) (`lineform`): zero-dependency
  TypeScript compiler pipeline — lexer, parser, formatter, semantic
  analyzer with actionable diagnostics and auto-fixes, recursive composable
  layout engine, multi-pass obstacle-aware wire router, 4-variant SVG
  renderer, 8 dual-scheme ANSI themes, and pure interaction state machine.
- [`packages/svelte`](packages/svelte) (`@lineform/svelte`): SSR-complete
  Svelte 5 `<Lineform>` and `<Shot>` components with 60fps DOM class
  syncing, click-to-pin path tracing, walkthrough steppers, layer filters,
  opt-in part inspector, and frameless translucent fullscreen pan/zoom.

#### DSL Quickstart

```lineform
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

#### Layouts & Shapes

Every container measures its children recursively and nests arbitrarily
(`auto` inside `group` inside `row`, `row` inside isometric `plate`, `auto`
inside `manual`, etc.):

- **`row` / `col`** — horizontal and vertical flex flows (`gap`, `align`,
  `justify`, `wrap`).
- **`grid`** — CSS-Grid-style tracks (`cols`, `gap`, `colSpan`, `rowSpan`).
- **`group`** — framed region with title, `badge`, `border`
  (`dashed` | `solid` | `none`), and scoped IDs (`edge.waf`).
- **`auto`** — layered Sugiyama DAG layout (`dir=lr|tb|rl|bt`, cycle
  breaking, barycenter crossing reduction).
- **`lanes`** — swimlane timelines with calibrated axis ticks and stacked
  `bar` / `region` spans (`from`, `to`).
- **`sequence`** — message sequence diagrams with lifelines, self-calls,
  and `alt` / `opt` / `loop` frames.
- **`stack`** — exploded 2.5D isometric stacks (`projection iso`, `dz`,
  nested 2D layouts projected onto `plate` surfaces, vertical risers).
- **`manual`** — explicit grid coordinates (`at=[x, y]`), relative anchors
  (`right_of`, `left_of`, `above`, `below`, `between`), and `nudge`.

Shapes: `box` · `plate` · `store` · `bus` · `chip` · `circle` · `diamond` ·
`cards` · `record` · `packet` · `state` · `bar` · `region` · `label`.

#### Variants & Themes

Pass `variant`, `theme`, and `accent` in the DSL, compiler options, or
component props:

- **Variants**: `draft` (default) · `sketch` (seed-reproducible hand-drawn)
  · `technical` (CAD ruler ticks) · `minimal` (paperless editorial).
- **Color model**: ANSI names (`red`, `green`, `yellow`, `blue`, `magenta`,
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

#### Usage

Headless TypeScript / Node / browser (`lineform`):

```ts
import { compileLineform, renderSvg } from 'lineform'

const result = compileLineform(`
  row gap=2 {
    a: box "Ingest"
    b: store "Warehouse" fill=hatch
  }
  a -> b "stream"
`)

if (result.ok) {
  const svg = renderSvg(result.scene, {
    idPrefix: 'arch',
    inlineStyles: true,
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

#### Develop

Enter the dev shell with `direnv allow` (or `nix develop`), then:

```sh
bun install
bun run build
bun run fmt:check
bun run lint
bun run check
bun run test
```

#### Release

Configure npm trusted publishers for both `lineform` and `@lineform/svelte`
with GitHub owner `ekesti`, repository `lineform`, workflow `release.yml`,
no environment, and permission to publish. No npm token is needed.

Update the version in `packages/lineform/package.json` and
`packages/svelte/package.json`, run `bun install`, and commit the manifests
and lockfile. Push a matching `v<version>` tag to run CI, pack and smoke-test
both tarballs outside the workspace, publish `lineform` and
`@lineform/svelte` with provenance, and create a GitHub release.
Prereleases use `next` instead of `latest`.

#### License

[MIT](LICENSE)
