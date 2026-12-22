+++
title = "Shapes, Records & Packets"
description = "Complete authoring guide for all 13 Lineform shapes, start/end state pseudostates, fill textures, subtitles, metadata, and structured record and packet blocks."
+++

# Shapes, Records & Packets

Lineform ships **13 visual shapes** plus canonical `start` and `end` UML state markers. Every shape shares the same `id: kind "Label"` syntax, ANSI/CSS `color`, `accent`, `fill` textures, `sub` subtitle, `badge` corner pill, `detail` inspector text, `href` clickable link, and `ports` pins.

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

| Shape     | Typical Use                                           | Special Attributes / Body                                   |
| :-------- | :---------------------------------------------------- | :---------------------------------------------------------- |
| `box`     | Services, modules, components, lifelines, iso slabs   | `z` (elevation in `@projection iso`)                        |
| `store`   | Databases, caches, WALs, object storage               | Cylinder silhouette; pairs well with `fill=hatch` or `dots` |
| `chip`    | Labeled terminators, sidecars, metrics, flags         | Compact pill proportions                                    |
| `circle`  | Junctions, hubs, routers, state markers               | `state=initial \| terminal`                                 |
| `diamond` | Branching decisions, load switches, gates             | 4 cardinal vertices (`#n`, `#e`, `#s`, `#w`)                |
| `cards`   | Replicated pods, worker pools, sharded partitions     | Stacked multi-card chrome                                   |
| `bus`     | Shared event buses, PCIe/memory rails, backplanes     | Wide rail with vertical hash bars                           |
| `label`   | Borderless callout titles, zone headers               | No frame; excluded from disconnected lint                   |
| `record`  | Database tables, structs, typed API payloads          | `{ name [: "type"] [color] [badge] [detail] }`              |
| `packet`  | Binary frames, wire headers, bitfields                | `{ name: <bits> [color] [badge] [detail] }`                 |
| `bar`     | Timed execution spans inside a `lane`                 | `from`, `to` numeric coordinates                            |
| `region`  | Background windows inside `lane` or across `lanes`    | `from`, `to`, optional `lanes=[...]`                        |
| `plate`   | Isometric architectural planes with nested 2D layouts | `z` elevation + `{ ... }` nested children                   |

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

## Fill Textures

Enclosed shapes and groups accept `fill=none | hatch | dots | grid | solid | accent`. SVG `<pattern>` definitions are automatically pruned and emitted only when referenced:

```lineform
@title "Interior Fill Textures"

row gap=1.4 align=center {
  f0: box "none" fill=none color=blue
  f1: box "hatch" fill=hatch color=cyan
  f2: box "dots" fill=dots color=green
  f3: box "grid" fill=grid color=yellow
  f4: box "solid" fill=solid accent
  f5: box "accent" fill=accent
}
```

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
