+++
title = "DSL & Authoring"
description = "Complete syntax guide for the Lineform drafting language: directives, nodes, scoped IDs, wire chains, ports, annotations, steps, and layers."
+++

# DSL & Authoring

The Lineform DSL is designed to stay concise for humans, unambiguous for parsers, and easy for coding agents to generate and self-heal. Every statement is line-oriented (no semicolons required), comments start with `//` or `#`, and any `LineformSpec` round-trips cleanly through `formatLineform`.

## Top-Level Directives

Place document-level directives at the top of a diagram to configure presentation, projection, and defaults:

```lineform
title "Document Directives"
variant technical
theme cosmofi
accent cyan
seed 42
port_labels true

row gap=2 {
  src: box "Source" ports=[out]
  dst: box "Sink" ports=[in]
}

src.out -> dst.in "events"
```

| Directive     | Values                                                                                                       | Default       | Notes                                                      |
| :------------ | :----------------------------------------------------------------------------------------------------------- | :------------ | :--------------------------------------------------------- |
| `title "..."` | string                                                                                                       | —             | Accessible `<title>` and fullscreen dialog heading         |
| `label "..."` | string                                                                                                       | —             | Optional caption label below the diagram                   |
| `variant`     | `draft` \| `sketch` \| `technical` \| `minimal`                                                              | `draft`       | Visual rendering preset                                    |
| `theme`       | `cosmofi` \| `catppuccin` \| `tokyo-night` \| `nord` \| `gruvbox` \| `rose-pine` \| `dracula` \| `solarized` | `cosmofi`     | Dual-scheme ANSI color theme                               |
| `accent`      | ANSI name or CSS color                                                                                       | theme default | Overrides the diagram's `accent` token                     |
| `projection`  | `plan` \| `iso`                                                                                              | `plan`        | Switches between 2D orthographic and 2.5D isometric        |
| `grid`        | `[cols, rows]`                                                                                               | auto-fit      | Minimum canvas floor in grid units                         |
| `origin`      | `[x, y]`                                                                                                     | `[0, 0]`      | Manual coordinate origin offset                            |
| `seed`        | integer                                                                                                      | `1`           | Deterministic PRNG seed for `sketch` jitter                |
| `port_labels` | `true` \| `false`                                                                                            | `false`       | Show port pin labels globally (`portLabels` also accepted) |

## Node Declarations & Scoped IDs

Every shape has the form `<id>: <shape> "<label>" [attributes...]`. Inside a named `group` or `plate`, children automatically receive dot-scoped IDs (`edge.waf`, `compute.web`):

- Reference a child from anywhere using its scoped ID (`edge.waf -> api.in`).
- If a child's short ID (`waf`) is unique across the whole diagram, Lineform lets you reference it directly as `waf`.
- If two groups both declare a `db` node, referencing bare `db` emits diagnostic :hl[`LF2002`] with an automatic scoped fix suggestion (`primary.db` or `replica.db`).

```lineform
title "Scoped IDs & Explicit Ports"
port_labels true

row gap=2.5 align=center {
  group primary "Primary Region" badge="US-EAST" {
    col gap=1.2 {
      api: box "API" color=blue ports=[in, sql]
      db: store "Postgres" fill=hatch color=green
    }
    api.sql -> db
  }
  group replica "Failover Region" badge="EU-WEST" {
    col gap=1.2 {
      api: box "API" color=blue ports=[in, sql]
      db: store "Postgres" fill=dots color=cyan
    }
    api.sql -> db
  }
}

primary.db -> replica.db "WAL stream" style=dashed color=yellow
```

### Explicit Ports

Declare ports on any shape using either shorthand names (`ports=[in, out, err]`) or object syntax to pin a port to a specific side (`n`, `s`, `e`, `w`) and optional display label:

```lineform
api: box "Gateway" ports=[
  { id: "http", side: "w", label: "443" },
  { id: "rpc", side: "e", label: "gRPC" },
  { id: "db", side: "s" }
]
```

Connect wires directly to ports (`client -> api.http`, `api.db -> postgres`) or side anchors (`client.e -> api.w`).

## Wires & Wire Chains

Lineform supports chains (`a -> b -> c`), bidirectional arrows (`<->`), undirected links (`--`), reverse arrows (`<-`), dashed/dotted/thick styles, smooth Bézier curves, and inline labels:

| Syntax                               | Meaning                                               |
| :----------------------------------- | :---------------------------------------------------- |
| `a -> b "label"`                     | Directed wire with arrowhead at `b`                   |
| `a <-> b "sync"`                     | Bidirectional wire with arrowheads at both ends       |
| `a -- b`                             | Undirected connection                                 |
| `a -> b -> c`                        | Wire chain (expands to `a -> b` and `b -> c`)         |
| `style=line` \| `dashed` \| `signal` | Wire stroke style (`signal` animates a running pulse) |
| `curve=smooth`                       | Cubic Bézier curve instead of orthogonal routing      |
| `color=green` \| `accent`            | ANSI name or custom CSS color                         |
| `layer=obs`                          | Assign wire to a toggleable layer                     |

```lineform
title "Wire Operators & Styles"

row gap=2.5 align=center {
  a: box "Producer" color=blue
  b: box "Broker" accent
  c: box "Consumer" color=green
  d: chip "DLQ" color=red
}

a -> b "publish"
b <-> c "ack / pull" color=cyan
b -> d "dead letter" style=dashed curve=smooth color=red
```

## Dimensions, Notes & Marks

Attach drafting annotations directly to nodes, sides, or coordinates:

- **`dim <from> .. <to> "<label>"`** — Engineering dimension span with extension ticks (`offset`, `accent`, `color`, `layer`).
- **`note <target> side=n|ne|e|se|s|sw|w|nw "<text>" [n=1]`** — Leader-line callout anchored to a part, optionally numbered.
- **`mark axis <target> ...`** — Calibrated tick axis for `lanes` timelines.
- **`mark orbit` / `mark target` / `mark cross`** — Ambient optical and registration markers.

```lineform
title "Drafting Annotations"

row gap=2.5 align=center {
  ingress: box "Ingress" color=blue
  worker: box "Worker" accent
  store: store "Ledger" fill=hatch color=green
}

ingress -> worker "dispatch"
worker -> store "commit"

dim ingress.w .. store.e "end-to-end SLA (< 25ms)" offset=-1.5
note worker side=n "Idempotent retry handler" n=1
```

## Walkthrough Steps & Layers

- **`step "<title>" focus=[...] wires=[...] caption="..."`** — Adds an accessible step bar below the diagram (`←`/`→` keyboard navigation). Unfocused parts dim smoothly while focused parts and wires illuminate.
- **`layer <id> "<label>" [visible=true|false]`** — Declares a toggleable layer chip. Tag any node, group, or wire with `layer=<id>` to hide or reveal cross-cutting concerns like observability or failure paths on demand.

::callout
+++
type = "note"
title = "Canonical formatting"
+++
Call `formatLineform(parseLineform(src).spec)` to normalize indentation, directive ordering, and attribute quoting. The formatter is guaranteed idempotent: `formatLineform(parseLineform(out).spec) === out`.
::
