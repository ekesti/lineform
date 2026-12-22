+++
title = "Composable 2D Layouts"
description = "Nest row, col, grid, group, Sugiyama auto DAGs, calibrated 1D axis rulers, and manual relative anchors freely with bottom-up recursive sizing."
+++

# Composable 2D Layouts

Lineform's layout engine is **bottom-up recursive**: every container measures its children first, reserves clearance for badges, group headers, and labeled wire corridors, and then positions children cleanly. Because every container shares the same measurement contract, you can nest any layout inside any other (`auto` inside `group` inside `row`, `grid` inside `group`, `manual` inside `row`, and so on).

For specialized temporal and 2.5D layouts, see [Sequences & Swimlane Timelines](/guides/sequences-and-timelines) and [2.5D Isometric Diagrams](/guides/isometric).

## Linear Flows: `row` and `col`

`row` lays children left-to-right; `col` lays them top-to-bottom.

| Attribute | Values                                    | Default | Purpose                                     |
| :-------- | :---------------------------------------- | :------ | :------------------------------------------ |
| `gap`     | number (grid units)                       | `1.5`   | Spacing between adjacent children           |
| `align`   | `start` \| `center` \| `end` \| `stretch` | `start` | Cross-axis alignment                        |
| `justify` | `start` \| `center` \| `end` \| `between` | `start` | Main-axis distribution                      |
| `wrap`    | bare flag or `true` \| `false`            | `false` | Wraps overflowing items onto the next track |
| `padding` | number (grid units)                       | `0`     | Inner padding around the container          |

```lineform
@title "Nested row + col Composition"

row gap=2.4 align=center {
  client: box "Browser" color=blue
  col gap=1.1 align=stretch {
    cdn: box "Edge CDN" color=cyan
    waf: box "WAF Rules" color=yellow
  }
  origin: store "Origin S3" fill=hatch color=green
}

client -> cdn "GET" -> waf "miss" -> origin "fetch"
```

## Track Grids & Sparse Placement: `grid`

`grid` aligns children onto uniform rows and columns using `cols=<n>`, `gap`, or independent `col_gap` and `row_gap`.

- **Track spanning**: Any child can span multiple tracks with `col_span=<n>` and `row_span=<n>`.
- **Sparse placement**: Pin children to exact 1-based cells with `row=<r>` and `col=<c>` to leave intentional open corridors or build crisp aligned trees.
- **Auto-widening gutters**: Adjacent column and row gutters expand automatically when labeled wires cross between cells.

```lineform
@title "Spanning Matrix & Sparse Grid Cells"

grid cols=3 col_gap=1.6 row_gap=1.2 {
  shell: box "Application Shell" accent col_span=3
  ui: box "Retained UI" color=blue
  motion: box "Spring Motion" color=cyan
  hit: box "Hit Testing" color=magenta
  gpu: box "GPU Render Graph (Metal / Vulkan / D3D12)" color=green col_span=2
  sw: box "Software Raster" fill=hatch color=yellow
}

shell -> [ui, motion, hit]
ui -> gpu
hit -> sw
```

## Framed Trust Boundaries: `group`

`<id>: group "<label>"` wraps any nested layout in a titled boundary frame with an optional top-right `badge` and `border` (`dashed` default, `solid`, or `none`). Group headers automatically widen the frame and center inner children symmetrically while keeping corridor wire pills clear of the border label.

```lineform
@title "Grouped Trust Boundaries"

row gap=2.6 align=center {
  dmz: group "Public Edge" badge="TLS 1.3" border=dashed {
    col gap=1 {
      lb: box "Load Balancer" color=blue
      auth: box "Token Gate" color=cyan
      lb -> auth
    }
  }
  vpc: group "Private VPC" badge="mTLS" border=solid {
    row gap=1.6 {
      svc: box "Core Service" accent
      db: store "Primary DB" fill=hatch color=green
      svc -> db "SQL"
    }
  }
}

dmz.auth -> vpc.svc "verified"
```

## Automatic DAGs: `auto`

`auto dir=lr|tb|rl|bt` runs a layered **Sugiyama DAG solver** — breaking feedback cycles cleanly, assigning topological ranks, reducing edge crossings via barycenter ordering, aligning straight peer chains, and reserving skip-edge channels. Accepts `dir`, `gap`, `col_gap`, `row_gap`, `padding`, and `align`.

```lineform
@title "Compiler Pipeline (Sugiyama Auto DAG)"

auto dir=lr col_gap=2.2 row_gap=1.2 {
  lex: box "Lexer" color=blue
  parse: box "Parser" color=blue
  ir: box "IR" color=cyan
  lint: box "Hints" color=yellow
  layout: box "Layout" accent
  route: box "Router" accent
  svg: store "SVG" fill=hatch color=green
}

lex -> parse -> ir
ir -> [lint, layout]
layout -> route -> svg
lint --> svg color=yellow
```

## Manual Coordinates & Relative Anchors: `manual`

When you want exact drafting placement, use `manual` with explicit grid coordinates (`at=[x, y]`), relative anchor constraints, and fine `nudge=[dx, dy]` adjustments:

| Anchor Attribute         | Meaning                                                                |
| :----------------------- | :--------------------------------------------------------------------- |
| `at=[x, y]`              | Explicit top-left grid coordinate                                      |
| `right_of=<id>`          | Places node to the right of `<id>`                                     |
| `left_of=<id>`           | Places node to the left of `<id>`                                      |
| `above=<id>`             | Places node above `<id>`                                               |
| `below=<id>`             | Places node below `<id>`                                               |
| `between=[id1, id2]`     | Centers node halfway between `id1` and `id2`                           |
| `gap` / `anchor_gap`     | Separation distance from anchor target (grid units)                    |
| `align` / `anchor_align` | Cross-axis alignment (`start` \| `center` \| `end`) relative to target |
| `nudge=[dx, dy]`         | Post-layout delta offset in grid units                                 |

Relative anchors resolve topologically in any declaration order, detect circular chains (:hl[`LF2006`]), and warn on sibling overlaps (:hl[`LF3004`]).

```lineform
@title "Relative Anchors & Between Placement"

manual {
  core: box "Kernel" at=[8, 4] accent
  ingress: box "Ingress" left_of=core gap=5.5 color=blue
  egress: box "Egress" right_of=core gap=5.5 color=green
  cache: store "L1 Cache" above=core gap=2.4 fill=dots color=cyan
  audit: chip "Audit Log" below=core gap=2.4 color=yellow
  probe: chip "Tap" between=[ingress, core] nudge=[0, -2.8] color=magenta
}

ingress -> core "req" -> egress "res"
core <-> cache "lookup"
core --> audit color=yellow
ingress --> probe color=magenta
```

## Calibrated 1D Axes (`axis`) & Semantic `#tick` / `#stop` Anchors

The `axis` primitive creates a calibrated horizontal (`dir=lr`, default) or vertical (`dir=tb`) ruler or spectrum that participates in layout and exposes exact addressable anchor points via `#<key>`:

| Attribute              | Values / Type                        | Purpose                                                                                  |
| :--------------------- | :----------------------------------- | :--------------------------------------------------------------------------------------- |
| `from` / `to` / `step` | `number`                             | Numeric domain and tick interval (e.g. `from=0 to=24 step=4`)                            |
| `ticks` / `labels`     | `(number \| string)[]` / `string[]`  | Explicit tick positions and optional display labels (supports wrapped domains)           |
| `stops`                | `string[]`                           | Discrete named stops placed evenly at `(i + 0.5) / n` (e.g. `["Visual", "DSL", "Code"]`) |
| `unit`                 | `string`                             | Unit caption rendered cleanly at the end of the rail (e.g. `"UTC"`, `"ms"`)              |
| `dir`                  | `lr` (default) \| `tb`               | Horizontal left-to-right or vertical top-to-bottom orientation                           |
| `arrow`                | `none` \| `end` \| `start` \| `both` | Arrowheads on the axis rail (automatically insets end ticks from arrowheads)             |
| `length`               | `number` (grid units)                | Explicit rail length (alternative to `size=[w, h]`)                                      |

Attach wires, `note`/`dim` annotations, and `manual` relative anchors (`above=`, `below=`, `left_of=`, `right_of=`, `between=`) directly to exact ticks, interpolated numeric values (`utc#17`), stop slugs (`scale#dsl`), or stop indices (`scale#1`):

```lineform
@title "Calibrated 1D Axis with #tick Interpolation & Relative Anchors"

manual {
  latency: axis from=0 to=100 step=25 unit="ms" arrow=end length=26

  p50: box "p50 · 15ms" mono radius=pill above=latency#15 gap=2.2 color=green
  p95: box "p95 · 55ms" mono radius=pill above=latency#55 gap=2.2 accent
  p99: box "p99 · 92ms" mono radius=pill above=latency#92 gap=2.2 color=yellow

  p50 --> latency#15 style=dotted end=dot arrow=none color=green
  p95 --> latency#55 style=dotted end=dot arrow=none accent
  p99 --> latency#92 style=dotted end=dot arrow=none color=yellow
}
```
