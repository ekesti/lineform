+++
title = "Composable Layouts"
description = "Nest row, col, grid, group, Sugiyama auto DAG, swimlane timelines, sequence diagrams, 2.5D isometric stacks, and manual anchors freely."
+++

# Composable Layouts

Lineform's layout engine is **bottom-up recursive**: every container measures its children first, reserves padding for badges, group captions, and labeled wire corridors, and then positions children cleanly. Because every container implements the same measurement contract, you can nest any layout inside any other (`auto` inside `group` inside `row`, `row` inside an isometric `plate`, `manual` inside `group`, and so on).

## Linear Flows: `row` and `col`

`row` lays children left-to-right and `col` lays them top-to-bottom. Both accept `gap`, `align` (`start` | `center` | `end` | `stretch`), `justify` (`start` | `center` | `end` | `between`), and the `wrap` boolean flag.

```lineform
@title "Nested row + col Composition"

row gap=2.2 align=center {
  client: box "Browser" color=blue
  col gap=1.1 align=stretch {
    cdn: box "Edge CDN" color=cyan
    waf: box "WAF Rules" color=yellow
  }
  origin: store "Origin S3" fill=hatch color=green
}

client -> cdn "GET" -> waf "miss" -> origin "fetch"
```

## Track Grids: `grid`

Use `grid cols=<n> gap=<g>` (or independent `col_gap` and `row_gap`) for structured matrices, dashboards, and sparse aligned trees. Individual children can span multiple tracks with `col_span` and `row_span`, pin exact 1-based cells with `row` and `col` (leaving intentional empty corridors), and override alignment per cell with `align`. Adjacent column and row gutters expand automatically for labeled wires:

```lineform
@title "Layered Runtime Matrix"

grid cols=3 gap=1.2 {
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

## Framed Regions: `group`

`<id>: group "<label>"` wraps any nested layout in a titled boundary with an optional top-right `badge` and `border` (`dashed` default, `solid`, or `none`). Group headers automatically widen the frame and center inner children symmetrically while keeping corridor wire pills clear of the border label:

```lineform
@title "Grouped Trust Boundaries"

row gap=2.4 align=center {
  dmz: group "Public Edge" badge="TLS 1.3" border=dashed {
    col gap=1 {
      lb: box "Load Balancer" color=blue
      auth: box "Token Gate" color=cyan
      lb -> auth
    }
  }
  vpc: group "Private VPC" badge="mTLS" border=solid {
    row gap=1.4 {
      svc: box "Core Service" accent
      db: store "Primary DB" fill=hatch color=green
      svc -> db "SQL"
    }
  }
}

dmz.auth -> vpc.svc "verified"
```

## Automatic DAGs: `auto`

`auto dir=lr|tb|rl|bt` runs a layered **Sugiyama DAG solver** — breaking feedback cycles cleanly, assigning topological ranks, reducing crossings via barycenter ordering, aligning straight peer chains, and reserving skip-edge channels:

```lineform
@title "Build Graph (Sugiyama Auto DAG)"

auto dir=lr gap=2 {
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

## Swimlane Timelines: `lanes` & `lane`

`lanes` aligns parallel horizontal tracks (`<id>: lane "<label>"`) to a shared numeric domain (`from`..`to`), auto-stacking overlapping `bar` and `region` spans and projecting wires straight onto wide spanning bars. Declare `phase "<label>" from=.. to=.. [accent]` for top interval dimension brackets and vertical boundary guides, place a direct `region` child inside `lanes` to span all tracks (or pass `lanes=[id1, id2]` to span only a subset of lanes), or pass `ticks=[]` to omit the bottom ruler:

```lineform
@title "16.6ms Frame Budget"

lanes {
  phase "CPU Prepare" from=0 to=12 color=blue
  phase "GPU Present" from=12 to=16 accent
  overlap: region "Pipeline Overlap" from=9.5 to=12.5 lanes=[layout, gpu] color=yellow

  input: lane "Input & State" {
    ev: bar "Events" from=0 to=2.5 color=blue
    reconcile: bar "Arena Diff" from=2.5 to=6 color=cyan
  }
  layout: lane "Layout & Paint" {
    measure: bar "Flex / Grid" from=5 to=9.5 accent
    encode: bar "Draw List" from=9.5 to=12.5 color=yellow
  }
  gpu: lane "GPU Present" {
    submit: bar "Command Buffer" from=11.5 to=15 color=green
    vsync: region "VSync" from=15 to=16 color=magenta
  }
}

input.reconcile -> layout.measure
layout.encode -> gpu.submit
```

## Message Sequences: `sequence`

`sequence` lays participants across the top with vertical lifelines, straight horizontal message arrows, self-call loops, and structured `alt ... else ...` / `opt` / `loop` control frames:

```lineform
@title "Cache-Aside Read Flow"

sequence gap=2.6 {
  app: box "App" color=blue
  cache: box "Redis" accent
  db: store "Postgres" fill=hatch color=green

  app -> cache "GET key"
  alt "cache hit" {
    cache -> app "200 payload" color=green
  } else "cache miss" {
    cache --> app "nil" color=yellow
    app -> db "SELECT *"
    db -> app "rows" color=cyan
    app -> cache "SETEX 60s"
  }
}
```

## Exploded Isometric Stacks: `stack`

Enable `@projection iso` with a `stack` container to project stacked `<id>: plate "<label>"` layers (and any nested 2D `row`/`col`/`grid` inside each plate!) through Lineform's unified 2.5D isometric transform, complete with rounded slab extrusions and z-ordered vertical risers. Plates stack **bottom-to-top** (`z = 0, dz, 2·dz, …`), and omitting `dz` automatically computes non-overlapping clearance for nested children:

```lineform
@title "Exploded Engine Stack"
@projection iso

stack {
  gfx: plate "GPU Backend" color=green {
    row gap=1.2 {
      scene: store "Scene Graph" fill=hatch color=green
      rdg: box "Render DAG" color=yellow
    }
  }
  runtime: plate "Layout & Motion" color=blue {
    row gap=1.2 {
      solver: box "Solver" color=blue
      springs: box "Springs" color=magenta
    }
  }
  app: plate "Application" accent {
    row gap=1.2 {
      views: box "Views" accent
      state: box "State" color=cyan
    }
    views -> state
  }
}

app.views -> runtime.solver
app.state -> runtime.springs
runtime.solver -> gfx.scene
runtime.springs -> gfx.rdg
```

## Manual Coordinates & Relative Anchors: `manual`

When you want exact drafting placement, use `manual` with explicit grid coordinates (`at=[x, y]`), relative anchor constraints (`right_of`, `left_of`, `above`, `below`, `between`), and fine `nudge=[dx, dy]`. Relative anchors resolve topologically in any declaration order and detect cycles (:hl[`LF2006`]) and sibling overlaps (:hl[`LF3004`]):

```lineform
@title "Relative Anchors in Manual Layout"

manual {
  core: box "Kernel" at=[4, 2] accent
  ingress: box "Ingress" left_of=core gap=2.5 color=blue
  egress: box "Egress" right_of=core gap=2.5 color=green
  audit: chip "Audit Log" below=core gap=1.8 color=yellow
  cache: store "L1 Cache" above=core gap=1.8 fill=dots color=cyan
}

ingress -> core "req" -> egress "res"
core <-> cache "lookup"
core --> audit color=yellow
```
