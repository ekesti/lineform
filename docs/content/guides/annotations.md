+++
title = "Annotations, Steps & Layers"
description = "Drafting dimensions (dim), compass callout notes (note), geometric construction marks (mark), interactive @step walkthroughs, and @layer visibility toggles."
+++

# Annotations, Steps & Layers

Beyond nodes and wires, Lineform provides engineering drafting annotations (`dim`, `note`, `mark`) that work both at the top level and lexically scoped inside containers, plus interactive `@step` walkthroughs and `@layer` visibility toggles.

## Scoped vs. Top-Level Annotations

`dim`, `note`, and `mark` can be written at the top level **or directly inside any container or `plate` block**. Inside a named scope, targets automatically resolve relative to that scope first — no need to repeat `core.` on every callout.

```lineform
@title "Scoped Drafting Annotations"

row gap=2.5 align=center {
  pipeline: group "Hot Path" badge="P99" {
    row gap=2.2 align=center {
      ingress: box "Ingress" color=blue
      worker: box "Worker" accent
      ledger: store "Ledger" fill=hatch color=green
    }
    ingress -> worker "dispatch" -> ledger "commit"

    // Scoped directly inside 'pipeline'
    dim ingress#w .. ledger#e "end-to-end SLA (< 25ms)" offset=-1.6
    note worker "Idempotent retry handler" side=n n=1
  }
}
```

## Engineering Dimensions: `dim`

```text
dim <from> .. <to> ["<label>"] [offset=<n>] [color=<c>] [accent] [layer=<id>] [use=<style>]
```

- `<from>` and `<to>` accept any node, scoped ID, `#side` attachment (`ingress#w .. ledger#e`), record field (`users.id#e`), or literal grid coordinate (`[0, 0] .. [10, 0]`).
- `offset` shifts the dimension rail outward in grid units (negative moves above/left; positive moves below/right; `offset=0` places the bar directly along the segment).

## Leader-Line Callouts: `note`

```text
note <target> "<text>" [side=n|ne|e|se|s|sw|w|nw] [dist=<n>] [at=[x, y]] [n=<num-or-str>] [layer=<id>]
```

- Supports all **8 compass directions** (`n`, `ne`, `e`, `se`, `s`, `sw`, `w`, `nw`). When `side` is omitted, Lineform picks the clearest side automatically.
- `dist` adjusts leader-line length in grid units; `at=[x, y]` pins the text anchor to an exact grid point.
- `n=1` (or `n="A"`) prepends a numbered circular badge to the callout, matching technical drafting callout tables.
- Inside a `sequence` container, `note <participant> "..."` places an inline chronological note aligned to that lifeline.

```lineform
@title "Numbered Compass Callouts"

row gap=3 align=center {
  client: box "Client" color=blue
  cache: store "Redis" fill=dots color=cyan
  db: store "Postgres" fill=hatch color=green
}

client -> cache "GET"
cache --> db "miss" color=yellow

note client "Retries with jittered backoff" side=sw n=1
note cache "60s TTL, LRU eviction" side=n n=2
note db "Read-committed isolation" side=se n=3
```

## Geometric Construction Marks: `mark`

```text
mark <orbit|target|cross|axis> <target-or-point> [r=<n>] [to=<target-or-point>] [ticks=<n>] [labels=[...]] [color=<c>] [accent] [layer=<id>] [use=<style>]
```

| Kind     | Purpose                                          | Key Attributes                |
| :------- | :----------------------------------------------- | :---------------------------- |
| `orbit`  | Concentric dashed orbit ring centered at target  | `r` (radius in grid units)    |
| `target` | Crosshair reticle pinned to a node or coordinate | `r`, `color`, `accent`        |
| `cross`  | Precision registration mark (`+`)                | `r`, `color`                  |
| `axis`   | Calibrated tick ruler between `at` and `to`      | `to`, `ticks`, `labels=[...]` |

```lineform
@title "Construction Marks"

manual {
  core: circle "Hub" at=[5, 3] accent
  sat: chip "Replica" at=[9, 3] color=cyan
}

core -> sat "sync"
mark orbit core r=3.2 color=blue
mark target sat r=0.8 color=yellow
mark axis [1, 6.4] to=[10, 6.4] ticks=4 labels=["0ms", "5ms", "10ms", "15ms"]
```

## Interactive Walkthroughs: `@step`

```text
@step [id] "<title>" focus=[n1, n2] wires=[w1, a->b] layers=[l1] caption="..."
```

- Adds an accessible stepper toolbar below the diagram with :kbd[←] / :kbd[→] keyboard navigation and an `aria-live="polite"` caption readout.
- Unfocused nodes and wires dim smoothly while `focus` nodes and `wires` illuminate.
- Wire references inside `wires=[...]` match either an explicit wire `id=` (`wires=[ingest]`) or an endpoint pair (`wires=[client->gw]`).
- Optional `layers=[...]` temporarily ensures those layers are active while the step is selected.

## Toggleable Visibility Layers: `@layer`

```text
@layer <id> ["Label"] [visible=true | false]
```

Tag any shape, container, wire, `dim`, `note`, `mark`, or `phase` with `layer=<id>` (or attach `layer=<id>` through a `@style` preset). Layers default to `visible=true`; pass `visible=false` to keep cross-cutting details like observability or failover paths hidden until toggled.

```lineform
@title "Interactive Steps & Optional Layers"

@layer obs "Observability" visible=false
@layer failover "Failover" visible=true

row gap=2.4 align=center {
  client: box "Client" color=blue
  api: box "API" accent
  col gap=1.2 {
    primary: store "Primary" fill=hatch color=green
    replica: store "Replica" fill=dots color=cyan layer=failover
  }
  otel: chip "OTel Collector" color=magenta layer=obs
}

client -> api "HTTPS"
api -> primary "SQL"
primary --> replica "WAL" color=yellow layer=failover
api --> otel "traces" curve=smooth color=magenta layer=obs

@step "1. Ingress" focus=[client, api] wires=[client->api] caption="Client authenticates over TLS 1.3."
@step "2. Commit" focus=[api, primary] wires=[api->primary] caption="API writes synchronously to the primary ledger."
@step "3. Replication" focus=[primary, replica] wires=[primary->replica] layers=[failover] caption="Primary streams WAL records to the warm standby."
```
