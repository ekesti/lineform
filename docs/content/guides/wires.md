+++
title = "Wires, Ports & Anchors"
description = "Deep dive into . hierarchy vs # geometric side and axis tick attachments, explicit port pins, solid/dashed/dotted strokes, mid and endpoint markers, per-hop chains, fan-out/fan-in, routing curves, and waypoints."
+++

# Wires, Ports & Anchors

Wires connect any two nodes, named ports, record fields, or geometric side anchors. Lineform's orthogonal A\* router automatically routes around node bodies, group headers, badges, and peer labels while collapsing sibling fan-outs onto clean shared trunks.

## `.` Semantic Lookup vs. `#` Geometric Attachment

Lineform enforces a strict separation between **what** you are addressing (`.`) and **where** on its boundary the wire attaches (`#`):

| Operator  | Role                                | Examples                                                    |
| :-------- | :---------------------------------- | :---------------------------------------------------------- |
| `.`       | Hierarchy, named port, or field     | `primary.db` (child), `api.sql` (port), `users.id` (field)  |
| `#`       | Cardinal side (`n`, `e`, `s`, `w`)  | `api#e`, `primary.db#n`, `users.id#e`, `users.id#w`         |
| `#side:t` | Fractional offset `t` in `0..1`     | `api#e:0.25` (upper quarter of east edge), `bus#s:0.75`     |
| `#key`    | Calibrated `axis` tick or stop slug | `utc#08`, `utc#17.5` (interpolated), `scale#dsl`, `scale#0` |

Writing legacy `node.e` where `e` is not a child, port, or field emits :hl[`LF2004`] with a one-click fix rewriting `node.e` → `node#e`.

```lineform
@title "Fractional #side:t Anchors & Field-Pinned Attachments"

row gap=3 align=center {
  router: box "Ingress Router" size=[4, 4] accent
  col gap=1.2 {
    fast: box "Fast Path" color=green
    slow: box "Batch Queue" color=yellow
  }
}

router#e:0.28 -> fast#w "p99 < 5ms" color=green
router#e:0.72 --> slow#w "async spill" color=yellow
```

## Explicit Named Ports

Declare attachment pins on any shape with `ports=[...]`:

- **Shorthand names**: `ports=[in, out, err]` — auto-distributed cleanly along edges based on connection direction.
- **Structured objects**: `{ id="http", side=w, label="443", along=0.5 }` — pins a port to an exact side (`n`, `e`, `s`, `w`), optional fractional `along` (`0..1`), and optional display label. Always use `=` inside port objects.
- Toggle pin labels globally with `@port_labels` / `@port_labels false`, or per-node with `port_labels=true|false`.

```lineform
@title "Explicit Structured Port Pins"
@port_labels

row gap=2.8 align=center {
  client: box "Client" color=blue
  gw: box "API Gateway" size=[4.5, 3.6] accent ports=[
    { id="https", side=w, label="443" },
    { id="grpc", side=e, label="gRPC", along=0.3 },
    { id="events", side=e, label="NATS", along=0.72 },
    { id="metrics", side=s, label="9090" }
  ]
  col gap=1.2 {
    svc: box "Core Service" color=green
    bus: bus "Event Bus" color=magenta
  }
}

client -> gw.https "TLS 1.3"
gw.grpc -> svc "RPC" color=green
gw.events --> bus "publish" color=magenta
```

## Arrow Operators

Lineform supports **7 arrow operators** covering solid, dashed, directional, bidirectional, and undirected connections:

| Operator | Direction (`arrow`) | Stroke (`style`) | Equivalent Explicit Attrs  |
| :------- | :------------------ | :--------------- | :------------------------- |
| `->`     | `end`               | `line`           | default                    |
| `<-`     | `start`             | `line`           | `arrow=start`              |
| `<->`    | `both`              | `line`           | `arrow=both`               |
| `--`     | `none`              | `line`           | `arrow=none`               |
| `-->`    | `end`               | `dashed`         | `style=dashed`             |
| `<--`    | `start`             | `dashed`         | `arrow=start style=dashed` |
| `<-->`   | `both`              | `dashed`         | `arrow=both style=dashed`  |

## Chains, Fan-Out & Fan-In

- **Per-hop labeled chains**: Attach an inline label directly after each target hop (`a -> b "req" -> c "sql" color=cyan`). Any trailing attributes (`color`, `style`, `curve`, `layer`, `use`, `accent`) apply to every link in the chain.
- **Fan-out**: `a -> [b, c, d] "broadcast"` expands cleanly to individual edges sharing the label and attributes, routed along a clean shared trunk.
- **Fan-in**: `[a, b] -> c "merge"` supports single-line or multi-line endpoint lists with optional trailing commas.

```lineform
@title "Per-Hop Chains, Fan-Out & Fan-In"

row gap=2.4 align=center {
  client: box "Client" color=blue
  gw: box "Gateway" accent
  col gap=1 {
    auth: box "Auth" color=cyan
    rate: box "Rate Limit" color=yellow
  }
  api: box "Upstream" color=green
  db: store "Primary" fill=hatch color=green
}

client -> gw "HTTPS"
gw -> [auth, rate] color=cyan
[
  auth,
  rate,
] -> api color=green
api -> db "SQL"
```

## Wire Styles, Markers, Curves, Waypoints & Risers

| Attribute       | Values / Type                              | Description                                                                   |
| :-------------- | :----------------------------------------- | :---------------------------------------------------------------------------- |
| `style`         | `line` \| `dashed` \| `dotted` \| `signal` | `dotted` draws a fine dot stem; `signal` animates a traveling pulse           |
| `mid`           | `dot` \| `chevron`                         | Decorative midpoint marker placed at arc-length midpoint (avoids label pills) |
| `start` / `end` | `none` \| `arrow` \| `dot`                 | Per-end marker override (`end=dot` / `start=dot` for axis & junction pins)    |
| `curve`         | `ortho` \| `smooth`                        | `ortho` (default obstacle A\*) or `smooth` cubic Bézier curve                 |
| `arrow`         | `end` \| `start` \| `both` \| `none`       | Overrides arrowhead placement derived from the operator                       |
| `color`         | ANSI name, `accent`, or CSS                | Colors the stroke, arrowhead/dot markers, and pill border                     |
| `accent`        | bare flag or `true` \| `false`             | Shorthand for `color=accent`                                                  |
| `id`            | identifier or string                       | Explicit wire ID for `@step wires=[...]` references                           |
| `via`           | `[[x1, y1], [x2, y2], ...]`                | Explicit intermediate grid waypoints for orthogonal/smooth paths              |
| `at`            | `[x, y]`                                   | Isometric only: plate-local drop point for vertical risers                    |
| `layer`         | `<layer-id>`                               | Assigns wire to a toggleable `@layer`                                         |
| `use`           | `<style>` or `[s1, s2]`                    | Applies one or more `@style` presets                                          |

```lineform
@title "Dotted Stems, Mid Markers (dot / chevron), Endpoint Dots & Signals"

row gap=3.2 align=center {
  pub: box "Publisher" color=blue
  broker: bus "Broker" accent
  col gap=1.3 {
    fast: box "Fast Path" color=green
    audit: box "Audit Tap" color=cyan
    dlq: chip "DLQ" color=red
  }
}

pub -> broker "events" style=signal color=cyan id=ingest
broker -> fast "direct" mid=chevron color=green
broker --> audit "sample" style=dotted start=dot end=dot arrow=none color=cyan
broker --> dlq "poison pill" mid=dot curve=smooth color=red
```
