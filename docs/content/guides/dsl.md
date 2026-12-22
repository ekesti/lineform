+++
title = "DSL & Authoring"
description = "Complete syntax guide for the Lineform v0.2 drafting language: @ directives, @style presets, unified declarations, :: side attachments, structured records/packets, wire chains, scoped annotations, steps, and layers."
+++

# DSL & Authoring

The Lineform DSL is designed to stay concise for humans, unambiguous for parsers, and easy for coding agents to generate and self-heal. Every statement is line-oriented (no semicolons required), comments start with `//` or `#`, attributes use bare space-separated `snake_case` `key=value` pairs (and bare boolean flags like `accent`, `wrap`, `visible`, `port_labels`), and any `LineformSpec` round-trips idempotently through `formatLineform`.

## Top-Level `@` Directives

Every document-level directive and meta-declaration starts with `@`:

```lineform
@title "Document Directives"
@variant technical
@theme cosmofi
@accent cyan
@seed 42
@port_labels

row gap=2 {
  src: box "Source" ports=[out]
  dst: box "Sink" ports=[in]
}

src.out -> dst.in "events"
```

| Directive        | Values                                                                                                       | Default       | Notes                                                     |
| :--------------- | :----------------------------------------------------------------------------------------------------------- | :------------ | :-------------------------------------------------------- |
| `@title "..."`   | string                                                                                                       | —             | Accessible `<title>` and fullscreen dialog heading        |
| `@caption "..."` | string                                                                                                       | —             | Optional caption label below the diagram                  |
| `@variant`       | `draft` \| `sketch` \| `technical` \| `minimal`                                                              | `draft`       | Visual rendering preset                                   |
| `@theme`         | `cosmofi` \| `catppuccin` \| `tokyo-night` \| `nord` \| `gruvbox` \| `rose-pine` \| `dracula` \| `solarized` | `cosmofi`     | Dual-scheme ANSI color theme                              |
| `@accent`        | ANSI name or CSS color                                                                                       | theme default | Overrides the diagram's `accent` token                    |
| `@projection`    | `plan` \| `iso`                                                                                              | `plan`        | Switches between 2D orthographic and 2.5D isometric       |
| `@canvas`        | `[cols, rows]`                                                                                               | auto-fit      | Minimum canvas floor in grid units                        |
| `@origin`        | `[x, y]`                                                                                                     | `[0, 0]`      | Manual coordinate origin offset                           |
| `@seed`          | integer                                                                                                      | `1`           | Deterministic PRNG seed for `sketch` jitter               |
| `@port_labels`   | bare flag or `true` \| `false`                                                                               | `false`       | Show port pin labels globally                             |
| `@layer`         | `<id> ["Label"] [visible=true\|false]`                                                                       | —             | Declares a toggleable visibility layer                    |
| `@step`          | `[id] "<title>" focus=[...] wires=[...] layers=[...] caption="..."`                                          | —             | Declares a walkthrough presentation slide                 |
| `@style`         | `<name> { key=value ... }`                                                                                   | —             | Declares a reusable style preset applied via `use=<name>` |

## Reusable `@style` Presets

Define shared styling once with `@style <name> { ... }` and apply one or more presets to any node, container, wire, `dim`, `mark`, or `phase` with `use=<name>` or `use=[a, b]`. Presets merge in order, and explicit attributes on an element always override preset values:

```lineform
@title "Reusable @style Presets"

@style svc { color=blue }
@style durable { color=green fill=hatch }
@style async { color=yellow style=dashed }

row gap=2.2 align=center {
  gw: box "Gateway" sub="HTTP/3" use=svc
  auth: box "Auth" use=svc
  db: store "Postgres" use=durable
  audit: store "Audit Log" use=durable color=cyan
}

gw -> auth "verify"
auth -> db "write"
auth -> audit "emit" use=async
```

## Unified Declarations & Scoped IDs

Every shape and container uses the **same** declaration syntax:

- **Named**: `<id>: <kind> ["Label"] [attrs...] [{ body }]` — e.g. `api: box "API" color=blue`, `primary: group "Primary" badge="US" { ... }`, `cpu: lane "CPU" { ... }`, `compute: plate "Compute" { ... }`.
- **Anonymous**: `<kind> ["Label"] [attrs...] [{ body }]` — e.g. `row gap=2 { ... }`, `label "Note"`, `bar "Work" from=0 to=4`.
- **Subtitles**: Use `sub="..."` for a secondary subtitle line inside a shape (`note` is reserved exclusively for callout annotations).
- **Casing**: Attribute keys are strictly `snake_case` (`col_span`, `row_span`, `col_gap`, `row_gap`, `port_labels`, `right_of`, `left_of`, `anchor_align`, `anchor_gap`). Writing camelCase emits :hl[`LF1013`] with an automatic `snake_case` fix.

Inside a named `group` or `plate`, children automatically receive dot-scoped IDs (`primary.db`, `compute.web`):

- Reference a child from anywhere using its scoped ID (`primary.db -> replica.db`).
- If a child's short ID is unique across the whole diagram, you can reference it directly.
- If two groups both declare a `db` node, referencing bare `db` emits diagnostic :hl[`LF2002`] with an automatic scoped fix suggestion (`primary.db` or `replica.db`).

## `.` Hierarchy vs. `::` Geometric Sides

Lineform cleanly separates **semantic lookup** (`.`) from **geometric attachment** (`::`):

- **`.`** resolves nested container members, named ports, and `record` fields (`primary.db`, `api.sql`, `users.id`).
- **`::`** attaches to a cardinal side (`n`, `e`, `s`, `w`) and optional fractional position `0..1` (`api::e`, `api::e:0.25`, `primary.db::n`, `users.id::e`, `users.id::w`).

```lineform
@title "Scoped IDs, Explicit Ports & :: Sides"
@port_labels

row gap=2.5 align=center {
  primary: group "Primary Region" badge="US-EAST" {
    col gap=1.2 {
      api: box "API" color=blue ports=[in, sql]
      db: store "Postgres" fill=hatch color=green
    }
    api.sql -> db
  }
  replica: group "Failover Region" badge="EU-WEST" {
    col gap=1.2 {
      api: box "API" color=blue ports=[in, sql]
      db: store "Postgres" fill=dots color=cyan
    }
    api.sql -> db
  }
}

primary.db::e --> replica.db::w "WAL stream" color=yellow
```

### Explicit Ports

Declare ports on any shape using either shorthand names (`ports=[in, out, err]`) or object syntax with `=` to pin a port to a specific side (`n`, `s`, `e`, `w`), optional fractional `along`, and display label:

```lineform
@title "Structured Port Pins"
@port_labels

row gap=2.5 align=center {
  client: box "Client" color=blue
  api: box "Gateway" accent ports=[
    { id="http", side=w, label="443" },
    { id="rpc", side=e, label="gRPC" },
    { id="db", side=s, label="5432" }
  ]
  svc: box "Backend" color=cyan
}

client -> api.http "TLS"
api.rpc -> svc "protobuf"
```

## Structured `record` & `packet` Blocks

Both `record` and `packet` declare fields inside structured `{ ... }` blocks with optional per-field `color`, `badge`, and `detail` attributes:

- **`record`**: `<name> [: "<type>"] [color=...] [badge="..."] [detail="..."]` — each field exposes `.field` and side-pinned `.field::e` / `.field::w` wire attachments.
- **`packet`**: `<name>: <bits> [color=...] [badge="..."] [detail="..."]` — bit-calibrated protocol fields.

```lineform
@title "Structured Record & Packet Blocks"

row gap=2.6 align=center {
  users: record "users" color=blue badge="TABLE" {
    id: "uuid" badge="PK" color=yellow
    email: "text" badge="UQ"
    role: "enum" color=cyan
  }
  hdr: packet "Auth Frame" color=cyan {
    ver: 4
    flags: 4 color=yellow
    user_id: 16 badge="KEY" color=blue
    len: 8
  }
}

users.id::e -> hdr::w "bind" color=yellow
```

## Wires, Dashed Arrows, Fan-Out & Chains

Lineform supports solid and dashed arrow operators, fan-out/fan-in lists, and per-hop chain labels:

| Syntax                               | Meaning                                               |
| :----------------------------------- | :---------------------------------------------------- |
| `a -> b "label"`                     | Solid directed wire with arrowhead at `b`             |
| `a <-> b "sync"`                     | Solid bidirectional wire with arrowheads at both ends |
| `a <- b` / `a -- b`                  | Reverse directed / undirected solid connection        |
| `a --> b` / `a <-- b` / `a <--> b`   | Dashed arrow shorthands (`style=dashed`)              |
| `a -> [b, c]` / `[a, b] -> c`        | Fan-out and fan-in list endpoints                     |
| `a -> b "req" -> c "sql"`            | Per-hop labeled wire chain (trailing attrs apply all) |
| `style=line` \| `dashed` \| `signal` | Wire stroke style (`signal` animates a running pulse) |
| `curve=smooth`                       | Cubic Bézier curve instead of orthogonal routing      |
| `color=green` \| `accent`            | ANSI name or custom CSS color                         |
| `use=async` / `layer=obs`            | Apply `@style` preset or assign to a `@layer`         |

```lineform
@title "Wire Operators, Chains & Fan-Out"

row gap=2.5 align=center {
  a: box "Producer" color=blue
  b: box "Broker" accent
  col gap=1.2 {
    c: box "Consumer" color=green
    d: chip "DLQ" color=red
  }
  s: store "Checkpoint" fill=hatch color=cyan
}

a -> b "publish" -> c "deliver"
c <--> s "commit / ack" color=cyan
b --> d "dead letter" curve=smooth color=red
```

## Scoped Dimensions, Notes & Marks

Attach drafting annotations at the top level **or directly inside any container or `plate` block** so they automatically inherit lexical scope:

- **`dim <from> .. <to> "<label>"`** — Engineering dimension span with extension ticks (`offset`, `accent`, `color`, `layer`, `use`).
- **`note <target> side=n|ne|e|se|s|sw|w|nw "<text>" [n=1]`** — Leader-line callout anchored to a part, side, or record field, optionally numbered.
- **`mark axis <target> ...`** — Calibrated tick axis for `lanes` timelines.
- **`mark orbit` / `mark target` / `mark cross`** — Ambient optical and registration markers.

```lineform
@title "Drafting Annotations"

row gap=2.5 align=center {
  ingress: box "Ingress" color=blue
  worker: box "Worker" accent
  ledger: store "Ledger" fill=hatch color=green

  dim ingress::w .. ledger::e "end-to-end SLA (< 25ms)" offset=-1.5
  note worker side=n "Idempotent retry handler" n=1
}

ingress -> worker "dispatch" -> ledger "commit"
```

## Walkthrough Steps & Layers

- **`@step [id] "<title>" focus=[...] wires=[...] layers=[...] caption="..."`** — Adds an accessible step bar below the diagram (:kbd[←]/:kbd[→] keyboard navigation). Unfocused parts dim smoothly while focused parts and wires illuminate.
- **`@layer <id> "<label>" [visible=true|false]`** — Declares a toggleable layer chip. Tag any node, group, or wire with `layer=<id>` (or via `@style`) to hide or reveal cross-cutting concerns on demand.

::callout
+++
type = "note"
title = "Canonical formatting"
+++
Call `formatLineform(parseLineform(src).spec)` to normalize indentation, `@` directive ordering, canonical `id: kind` declarations, and bare `snake_case` attributes. The formatter is guaranteed idempotent: `formatLineform(parseLineform(out).spec) === out`.
::
