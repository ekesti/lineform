+++
title = "Shapes, Records & Packets"
description = "Complete authoring guide for all 14 Lineform shapes, start/end state pseudostates, fill textures, mono pills, corner radii, dividers, pluggable icons/art with @symbol, and structured record/packet blocks."
+++

# Shapes, Records & Packets

Lineform ships **14 visual shapes** plus canonical `start` and `end` UML state markers. Every shape shares the same `id: kind "Label"` syntax, ANSI/CSS `color`, `accent`, `fill` textures, `sub` subtitle, `mono` label option, `badge` corner pill, `detail` inspector text, `href` clickable link, and `ports` pins.

## Core Architecture & Flow Shapes

Click any shape in the diagram below (rendered with `inspector`) to inspect its role and metadata:

```lineform inspector
@title "Core Architecture Shapes"

grid cols=4 gap=1.5 {
  b: box "box" sub="service" color=blue detail="General rectangular node; supports z= in iso projection"
  s: store "store" sub="database" fill=hatch color=green detail="Cylinder for SQL databases, object buckets, and logs"
  c: chip "chip" color=cyan detail="Compact pill for tags, metrics, queues, or labeled terminators"
  ci: circle "circle" color=magenta detail="Circular hub, junction, or actor"
  d: diamond "diamond" color=yellow detail="Decision branch, router, or conditional gate"
  ca: cards "cards" sub="replicated" color=blue detail="Layered deck representing replicated workers or pools"
  bu: bus "bus" accent detail="Shared event bus, message rail, or interconnect"
  lb: label "label" detail="Borderless annotation text or section caption"
}
```

### When to Pick Which Shape

| Shape     | Typical Use                                         | Special Attributes / Body                                                                |
| :-------- | :-------------------------------------------------- | :--------------------------------------------------------------------------------------- |
| `box`     | Services, modules, components, lifelines, iso slabs | `z` (elevation in `@projection iso`)                                                     |
| `store`   | Databases, caches, WALs, object storage             | Cylinder silhouette; pairs well with `fill=hatch` or `dots`                              |
| `chip`    | Labeled terminators, sidecars, metrics, flags       | Compact pill proportions                                                                 |
| `circle`  | Junctions, hubs, routers, state markers             | `state=initial \| terminal`                                                              |
| `diamond` | Branching decisions, load switches, gates           | 4 cardinal vertices (`#n`, `#e`, `#s`, `#w`)                                             |
| `cards`   | Replicated pods, worker pools, sharded partitions   | Stacked multi-card deck                                                                  |
| `bus`     | Shared event buses, PCIe/memory rails, backplanes   | Wide rail with vertical hash bars                                                        |
| `label`   | Borderless callout titles, zone headers             | No frame; excluded from disconnected lint                                                |
| `record`  | Database tables, structs, typed API payloads        | `{ name [: "type"] [color] [badge] [detail] }`                                           |
| `packet`  | Binary frames, wire headers, bitfields              | `{ name: <bits> [color] [badge] [detail] }`                                              |
| `bar`     | Timed execution spans inside a `lane`               | `from`, `to` numeric coordinates                                                         |
| `region`  | Background windows inside `lane` or across `lanes`  | `from`, `to`, optional `lanes=[...]`                                                     |
| `plate`   | Isometric architectural planes & upright screens    | `z`, `plane=xy\|xz\|yz`, `depth`, `wall`, `radius`, `divider`, `icon`, `art` + `{ ... }` |
| `axis`    | Calibrated 1D numeric rulers & discrete spectrums   | `from`, `to`, `step`, `ticks`, `labels`, `stops`, `unit`, `dir`, `arrow`, `length`       |

## Subtitles, Badges, Details & Links

Every shape exposes four distinct, non-overlapping text/metadata slots:

- **Primary label** (`"API Gateway"`): Main centered text. Supports `\n` for explicit line breaks.
- **Subtitle** (`sub="gRPC · 443"`): Secondary smaller line rendered directly beneath the label inside the shape.
- **Corner badge** (`badge="TLS 1.3"`): Crisp monospace tag pinned to the top-right border (also works on `group`).
- **Inspector detail & link** (`detail="..."`, `href="https://..."`): Shown in the opt-in Part Inspector and rendered as a safe clickable SVG `<a>` link with an external cue.

```lineform inspector
@title "Text & Metadata Slots"

row gap=2.4 align=center {
  gw: box "API Gateway" sub="HTTP/3 · 443" badge="EDGE" color=blue detail="Terminates TLS 1.3 and enforces per-tenant token buckets." href="https://github.com/ekesti/lineform"
  db: store "Ledger" sub="Postgres 17" badge="PRIMARY" fill=hatch color=green detail="Append-only double-entry ledger with synchronous WAL."
}

gw -> db "write" color=cyan
```

## Fill Textures, Capsules & Dividers

Enclosed shapes and groups accept `fill=none | hatch | dots | grid | solid | accent | lines` (where `lines` renders clean abstract skeleton text bars). SVG `<pattern>` definitions are automatically pruned and emitted only when referenced:

```lineform
@title "Interior Fill Textures"

row gap=1.3 align=center {
  f0: box "none" fill=none color=blue
  f1: box "hatch" fill=hatch color=cyan
  f2: box "dots" fill=dots color=green
  f3: box "grid" fill=grid color=yellow
  f4: box "solid" fill=solid accent
  f5: box "accent" fill=accent
  f6: box "lines" fill=lines size=[3.2, 2.8] color=magenta
}
```

### Skeleton Lines, Monospace Pills, Corner Radii & Dividers

Combine declarative card typography and geometry attributes on `box`, `plate`, `group`, `chip`, and `cards`:

- **`fill=lines`** (enclosed shapes & groups): Draws abstract horizontal skeleton text bars inside the frame for document, code, or payload previews.
- **`mono`** (all shapes): Sets the primary label in `--lf-mono` for code symbols, timestamps, and API calls.
- **`radius=default | sharp | pill | <px>`** (`box`, `plate`, `group`, `chip`): Switches corner geometry to crisp CAD corners (`sharp`), full capsules (`pill`), or explicit pixel radii.
- **`divider`** (`box`, `plate`, `cards`): Draws a hairline divider between `label` and `sub`.

::callout
+++
type = "info"
title = "Window frames & custom UI mockups belong in art="
+++
Lineform intentionally keeps window titlebars, browser frames, and custom UI mockups out of the core drafting DSL. When a diagram calls for rich app or editor mockups, supply them via host-injected `art="..."` SVG artwork (see below) so the core grammar stays lean and domain-neutral.
::

```lineform
@title "Skeleton Lines, Mono Pills & Dividers"

row gap=2.4 align=center {
  doc: box "editor.ts" fill=lines mono size=[4.8, 3.6] color=blue
  pill: box ".timeWindow(9, 0)" mono radius=pill color=magenta
  card: box "09:00" sub="Tokyo · UTC+9" divider mono color=green
}

pill --> doc style=dotted color=blue
pill --> card style=dotted color=green
```

## Zero-Bundle Icons & Artwork (`icon=`, `art=`, and `@symbol`)

Lineform ships **zero bundled icon packs** so the core library stays tiny and dependency-free. Attach `icon="<key>"` (compact glyph beside the label) or `art="<key>"` (full padded interior SVG artwork — ideal for window chrome, editor mockups, or custom product illustrations) to `box`, `plate`, `group`, `chip`, `circle`, `store`, `cards`, `bar`, or `region`, and supply vectors in either of two ways:

1. **Pure-DSL `@symbol` directive (zero host setup)**: Declare safe SVG `<path d="...">` glyphs right at the top of your diagram. Paths are strictly validated against `[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\s]` (unsafe markup emits :hl[`LF1016`]):

```lineform
@title "Pure-DSL @symbol Icons"
@symbol clock path="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 4v6l4 2" view_box="0 0 24 24"
@symbol bolt path="M13 2L3 14h9l-1 8 10-12h-9l1-8Z" view_box="0 0 24 24"
@symbol shield path="M12 2l7 4v6c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-4Z" view_box="0 0 24 24"

row gap=2 align=center {
  sched: box "Scheduler" sub="09:00 UTC" divider icon="clock" color=blue
  worker: box "Worker" sub="Serverless" divider icon="bolt" accent
  guard: box "Policy" sub="mTLS" divider icon="shield" color=green
}

sched -> worker style=dotted mid=dot
worker -> guard mid=chevron color=green
```

2. **Host-injected `AssetResolver` (`icons` & `art` options)**: Pass a static map or dynamic callback (e.g. Lucide or Simple Icons adapter) via `compile(src, { icons, art })` or `<Lineform {source} {icons} {art} />`. Host resolvers take priority over `@symbol` and project seamlessly onto 2D, isometric `xy`, and upright `xz`/`yz` planes. See [Core TypeScript API](/reference/core-api) and [Svelte 5 API](/reference/svelte-api).

## Structured `record` Blocks

Declare schema tables, structs, or IR objects inside a `record` `{ ... }` block. Each field line has the form:

```text
<name> [: "<type>"] [color=<color>] [badge="<tag>"] [detail="<text>"]
```

Every field automatically exposes a named port (`<record>.<field>`) **and** pixel-exact east/west row-center attachments (`<record>.<field>#e` and `<record>.<field>#w`) so foreign-key wires align dead-center to the exact field row:

```lineform inspector
@title "Relational Schema with Field-Level Wires"

row gap=3.2 align=center {
  users: record "users" color=blue badge="TABLE" {
    id: "uuid" badge="PK" color=yellow detail="Primary key (UUIDv7)"
    email: "text" badge="UQ"
    role: "enum" color=cyan
    created_at: "timestamptz"
  }
  sessions: record "sessions" color=green badge="TABLE" {
    token: "bytea" badge="PK" color=yellow
    user_id: "uuid" badge="FK" color=blue detail="References users.id"
    expires_at: "timestamptz" color=magenta
  }
}

users.id#e -> sessions.user_id#w "1 : N" color=yellow
```

## Structured `packet` Blocks

Declare bit-calibrated binary headers and wire formats inside a `packet` `{ ... }` block. Each field requires a positive integer bit width:

```text
<name>: <bits> [color=<color>] [badge="<tag>"] [detail="<text>"]
```

Lineform automatically lays out bit ticks along the top ruler and proportions cells to their exact bit width, with optional per-field colors and badges:

```lineform inspector
@title "Binary Protocol Frame Header"

row gap=2.6 align=center {
  hdr: packet "Telemetry Frame (32-bit)" color=cyan badge="WIRE" {
    ver: 4 color=blue detail="Protocol major version"
    flags: 4 color=yellow badge="F" detail="Bitmask: compressed | encrypted"
    stream_id: 8 color=magenta
    length: 16 color=green detail="Payload byte length (big-endian)"
  }
  parser: box "Frame Decoder" sub="zero-copy" accent
}

hdr#e -> parser#w "dispatch" color=cyan
```

## State Pseudostates: `start` and `end`

Use `start` (filled UML initial dot) and `end` (double-ring UML terminal marker) for state machines and lifecycle flows. Both round-trip canonically through `format()` and remain compact `[1, 1]` geometry.

::callout
+++
type = "warning"
title = "Labels on start / end"
+++
`start` and `end` are unlabeled UML markers — passing a `"Label"` or `sub="..."` emits a diagnostic (:hl[`LF1013`] in DSL, :hl[`LF2011`] in TS IR). When you want a **labeled** terminator pill (such as `"Startup"` or `"Exit"`), use `chip` instead.
::

```lineform
@title "Connection State Machine"

@style transition { color=cyan }
@style fault { color=red style=dashed curve=smooth }

row gap=2.2 align=center {
  s0: start
  connecting: box "Connecting" color=blue
  open: box "Open" accent
  draining: box "Draining" color=yellow
  s1: end color=green
}

s0 -> connecting
connecting -> open "SYN-ACK" use=transition
open -> draining "GOAWAY"
draining -> s1 "closed" color=green
connecting --> s1 "timeout" use=fault
```
