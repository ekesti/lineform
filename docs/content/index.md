+++
layout = "landing"
title = "Lineform"
description = "A schematic engine and DSL for composable 2D and isometric technical diagrams."
+++

::hero
+++
title = "Technical schematics,\ncomposed in plain text."
lead = "Compile a concise drafting DSL or typed TypeScript spec into SSR-complete, interactive SVGs — with recursive layouts, obstacle-aware routing, 2.5D isometric stacks, and zero core runtime dependencies."
install = "npm install lineform"
actions = [
{ label = "Get Started", to = "/guides" },
{ label = "Visual Showcase", to = "/showcase" },
]
+++

```lineform
@title "Lineform Pipeline"

col gap=2.4 align=center {
  row gap=1.8 align=stretch {
    dsl: record "DSL / Spec" color=blue badge="INPUT" detail="Human- and agent-friendly plain-text grammar or typed IR input" {
      syntax: "drafting DSL" color=blue
      spec: "LineformSpec"
      theme: "8 dual palettes"
      variant: "4 styles"
    }
    ir: record "Semantic IR" color=cyan badge="ANALYZE" detail="Error-recovering lexer/parser with caret diagnostics and auto-fix patches" {
      scope: "nested IDs" color=cyan
      fixes: "FixSuggestion" badge="AUTO"
      hints: "complexity"
      layout: "8 engines"
    }
  }
  out: group "Rendered Output" badge="ZERO DEPS" {
    row gap=1.2 align=center {
      svg: box "Standalone SVG" accent detail="Deterministic SSR markup with glyph-tight halos and corridor routing"
      svelte: box "@lineform/svelte" color=green detail="60fps hover, path trace, steppers, layers, inspector, and pan/zoom"
      tokens: store "CSS Tokens" fill=hatch color=yellow detail="Pure --lf-* custom properties with light/dark parity"
    }
  }
}

dsl::s -> out.svg::n "compile"
ir::s -> out.svelte::n "interact"
ir::s -> out.tokens::n "theme"
```

::

::chapter
+++
title = "One deterministic compiler from text to interactive SVG"
lead = "Every stage produces inspectable IR, actionable diagnostics, and byte-reproducible vector geometry."
+++

```lineform inspector
@title "Compiler Architecture"
@variant draft

row gap=2 align=center {
  front: group "Frontend" badge="PARSE" {
    col gap=1 align=stretch {
      lex: box "Lexer" color=blue detail="charCodeAt single-pass scanner with O(log N) line spans"
      parse: box "Parser" color=cyan detail="Error-recovering recursive descent into canonical LineformSpec"
      analyze: box "Analyzer" color=magenta detail="Scoped IDs, cycle detection, Levenshtein fixes, and IR hints"
      lex -> parse -> analyze
    }
  }
  geom: group "Geometry" badge="SOLVE" {
    auto dir=tb gap=1 {
      layout: box "Recursive Layout" accent detail="row, col, grid, group, auto, lanes, sequence, stack, manual"
      route: box "Multi-Pass Router" color=yellow detail="A* obstacle avoidance, corridor alignment, and smooth curves"
      layout -> route
    }
  }
  emit: group "Render & View" badge="SSR" {
    col gap=1 align=stretch {
      svg: store "SVG Emitter" fill=hatch color=green detail="4 variants, 8 dual-scheme ANSI themes, unified 2.5D iso"
      view: box "Svelte 5 Viewer" color=blue detail="Zero-reserialization DOM class sync, trace, and fullscreen zoom"
      diag: box "Diagnostics" color=red detail="Caret-underlined errors and machine-applicable applyFix patches"
    }
  }
}

front.analyze -> geom.layout "IR"
geom.route -> emit.svg "scene"
geom.route -> emit.view "graph"
front.analyze --> emit.diag "fixes"

@step "1. Parse & Analyze" focus=[front.lex, front.parse, front.analyze] wires=[front.lex->front.parse, front.parse->front.analyze] caption="Single-pass lexer and error-recovering parser resolve scoped IDs, anchor dependencies, and fix suggestions"
@step "2. Layout & Route" focus=[geom.layout, geom.route] wires=[front.analyze->geom.layout, geom.layout->geom.route] caption="Recursive containers measure bottom-up while the multi-pass router avoids obstacles and aligns wire pills"
@step "3. Render & Explore" focus=[emit.svg, emit.view, emit.diag] wires=[geom.route->emit.svg, geom.route->emit.view, front.analyze->emit.diag] caption="Emit self-contained SSR SVG with optional Svelte 5 path tracing, steppers, layers, and fullscreen zoom"
```

::

::chapter
+++
title = "Built for architecture docs, specs, and agents"
lead = "Fine-grained layout control without fighting raw coordinates or opaque auto-generators."
+++

::directory
+++
cols = 3
items = [
{ title = "Zero-Dependency Core", tag = "CORE", icon = "cpu", to = "/reference/core-api", text = "Pure TypeScript compiled to ESM .js + .d.ts. Runs in Node, Bun, Deno, Vite, and browsers in milliseconds." },
{ title = "8 Composable Layouts", tag = "LAYOUT", icon = "layout", to = "/guides/layouts", text = "Arbitrarily nest row, col, grid, group, Sugiyama auto, lanes, sequence, stack, and manual anchors." },
{ title = "Multi-Pass Wire Router", tag = "ROUTE", icon = "git-branch", to = "/showcase", text = "Obstacle-aware A* routing, horizontal & vertical corridor alignment, port pins, self-loops, and smooth curves." },
{ title = "2.5D Isometric Stacks", tag = "ISO", icon = "layers", to = "/showcase", text = "Unified isometric projection for stacked planes, nested 2D layouts, rounded slab walls, and z-ordered risers." },
{ title = "4 Variants & 8 Themes", tag = "STYLE", icon = "palette", to = "/guides/themes-and-variants", text = "Switch between draft, sketch, technical, and minimal styles with Cosmofi and 7 curated dual-scheme ANSI themes." },
{ title = "Self-Healing Diagnostics", tag = "AGENT", icon = "wrench", to = "/guides/diagnostics", text = "Rust/Oxc-style LF1xxx–LF3xxx diagnostics with caret snippets, hints, and machine-applicable applyFix patches." },
]
+++
::

::

::chapter
+++
title = "Author once, render everywhere"
lead = "Write readable plain-text schematics in Markdown, TypeScript, or Svelte 5 — including exploded isometric stacks."
columns = 2
+++

:::code-group

```lineform [stack.lf]
@title "Compute & Storage Stack"
@projection iso

stack {
  storage: plate "Storage Plane" color=blue {
    row gap=1.8 {
      pg: store "Postgres" fill=hatch color=yellow
      obj: store "Object Store" color=green
    }
  }
  compute: plate "Compute Plane" accent {
    row gap=1.5 {
      web: box "Web SSR" accent
      jobs: box "Workers" color=cyan
    }
    web -> jobs
  }
}

compute.web -> storage.pg
compute.jobs -> storage.obj
```

```ts [headless.ts]
import { compileLineform, renderSvg } from 'lineform'

const result = compileLineform(source, {
  variant: 'draft',
  theme: 'cosmofi',
})

if (result.ok) {
  const standalone = renderSvg(result.scene, {
    idPrefix: 'arch',
    inlineStyles: true,
  })
}
```

```svelte [diagram.svelte]
<script lang="ts">
  import { Lineform } from '@lineform/svelte'
  import source from './stack.lf?raw'
</script>

<Lineform {source} variant="draft" showInspector />
```

:::

```lineform
@title "Compute & Storage Stack"
@projection iso

stack {
  storage: plate "Storage Plane" color=blue {
    row gap=1.8 {
      pg: store "Postgres" fill=hatch color=yellow
      obj: store "Object Store" color=green
    }
  }
  compute: plate "Compute Plane" accent {
    row gap=1.5 {
      web: box "Web SSR" accent
      jobs: box "Workers" color=cyan
    }
    web -> jobs
  }
}

compute.web -> storage.pg
compute.jobs -> storage.obj
```

::

::chapter
+++
title = "Sequences, state machines, packets, and timelines"
lead = "Dedicated layout primitives replace fragile ad-hoc boxes for protocols, lifecycles, and frame budgets."
columns = 2
+++

```lineform
@title "Job Lifecycle"

auto dir=lr gap=2 {
  s: start
  queued: box "Queued" color=blue
  running: box "Running" accent
  done: end color=green
  failed: box "Failed" color=red
}

s -> queued
queued -> running "claim"
running -> running "heartbeat" curve=smooth
running -> done "ok" color=green
running -> failed "timeout" color=red
failed --> queued "retry" curve=smooth color=yellow
```

```lineform
@title "Token Exchange"

sequence gap=2.5 {
  client: box "Client" color=blue
  auth: box "Auth" accent
  api: box "API" color=green

  client -> auth "POST /token"
  alt "valid grant" {
    auth -> client "JWT" color=green
    client -> api "GET /v1"
    api -> api "verify"
    api -> client "200 OK" color=green
  } else "expired" {
    auth --> client "401" color=red
  }
}
```

::
