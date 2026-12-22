+++
title = "Sequences & Swimlane Timelines"
description = "Author protocol sequence diagrams with alt/else/opt/loop fragments and chronological notes, plus multi-lane timelines with phase headers and partial-lane regions."
+++

# Sequences & Swimlane Timelines

Lineform treats temporal diagrams — message sequences and parallel execution timelines — as first-class layout containers that compose with the same shapes, ANSI colors, `@style` presets, `@step` walkthroughs, and `@layer` toggles as every other diagram.

## Message Sequences: `sequence`

Inside a `sequence` container, declare participants using standard shapes (`box`, `store`, `chip`, `cards`, `circle`) and write chronological message arrows directly in the body:

- **Lifelines**: Every participant shape declared inside `sequence` projects a dashed vertical lifeline downward.
- **Chronological order**: Messages, control frames, and inline `note` callouts render in exact top-to-bottom declaration order (preserved structurally in the IR, independent of source spans).
- **Self-calls**: Point a participant to itself (`api -> api "verify JWT"`) to emit a clean right-hand loop arrow.
- **Control fragments**: Wrap conditional or repeated exchanges in `alt "..." { ... } else "..." { ... }`, `opt "..." { ... }`, and `loop "..." { ... }` — arbitrarily nestable, with multi-branch `else` clauses attached directly to their parent `alt`.
- **Inline sequence notes**: Write `note <participant> "<text>"` directly inside `sequence` or inside any control fragment to pin an annotation at that exact point in time.

```lineform
@title "OAuth2 Token Exchange & API Call"

sequence gap=2.8 {
  client: box "Client" color=blue
  auth: box "Auth Server" color=cyan
  api: box "Resource API" color=green

  client -> auth "POST /token"
  alt "valid grant" {
    auth -> client "200 JWT" color=green
    client -> api "GET /v1/orders"
    api -> api "verify signature"
    opt "cache miss" {
      api --> auth "fetch JWKS" color=yellow
    }
    api -> client "200 OK" color=green
  } else "expired refresh" {
    auth --> client "401 invalid_grant" color=red
  } else "rate limited" {
    auth --> client "429 Retry-After" color=yellow
  }
}
```

### Nested `loop` & `opt` Fragments

Combine `loop` and `opt` for retry loops, consensus heartbeats, and streaming protocols:

```lineform
@title "Streaming Heartbeat & Retry Loop"

sequence gap=2.8 {
  leader: box "Leader" accent
  follower: box "Follower" color=blue
  wal: store "WAL" fill=hatch color=green

  loop "every 150ms" {
    leader -> follower "AppendEntries"
    opt "new entries" {
      follower -> wal "fsync" color=green
    }
    follower --> leader "ack" color=cyan
  }
}
```

## Swimlane Timelines: `lanes` & `lane`

`lanes` aligns parallel horizontal tracks (`<id>: lane "<label>"`) to a shared numeric time/offset domain (`from`..`to`):

- **`bar`**: Timed execution span (`ev: bar "Events" from=0 to=2.5 color=blue`). Overlapping bars inside the same `lane` automatically stack onto sub-tracks without colliding.
- **`region` (inside a `lane`)**: Dashed background window within a single lane (`vsync: region "VSync" from=15 to=16 color=magenta`).
- **`region` (direct child of `lanes`)**: Cross-lane vertical band spanning **all** lanes by default, or **only selected lanes** when given `lanes=[id1, id2]` (unknown lane IDs emit :hl[`LF2012`] with a per-item fix).
- **`phase`**: Top interval header bracket (`phase "CPU Prepare" from=0 to=12 color=blue`) with subtle vertical boundary guides across the timeline.
- **Axis ruler (`ticks`)**: Automatically generated from the domain bounds, customized via `ticks=["0ms", "4ms", "8ms", "12ms", "16ms"]`, or omitted with `ticks=[]`.
- **Cross-lane dependencies**: Connect bars across lanes with standard wires (`input.reconcile -> layout.measure`).

```lineform
@title "16.6ms Frame Pipeline with Phases & Partial-Lane Region"

lanes {
  phase "CPU Prepare" from=0 to=12 color=blue
  phase "GPU Present" from=12 to=16 accent
  overlap: region "Overlap" from=9.5 to=12.5 lanes=[layout, gpu] color=yellow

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

### Overlapping Bars & Custom Tick Rulers

When two `bar` spans overlap within a single `lane`, Lineform automatically expands that lane height to stack them cleanly:

```lineform
@title "Concurrent Worker Pool with Overlapping Spans"

lanes ticks=["0ms", "2ms", "4ms", "6ms", "8ms", "10ms"] {
  main: lane "Main Thread" {
    poll: bar "Poll IO" from=0 to=1.6 color=blue
    diff: bar "Tree Diff" from=1.6 to=4.2 accent
    lay: bar "Layout" from=4.2 to=6.8 color=cyan
  }
  pool: lane "Worker Pool" {
    shape: bar "Text Shaping" from=2.0 to=5.5 color=magenta
    route: bar "Wire Router" from=4.0 to=7.4 color=yellow
  }
  gpu: lane "GPU Queue" {
    up: bar "Upload" from=6.8 to=8.2 color=green
    draw: bar "Render Pass" from=8.2 to=9.5 color=green
    pres: region "Present" from=9.5 to=10 color=cyan
  }
}

main.diff -> pool.shape
pool.route -> gpu.up
main.lay -> gpu.up
```
