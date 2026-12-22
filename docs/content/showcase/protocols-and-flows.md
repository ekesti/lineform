+++
title = "Sequences, States & Packets"
description = "Live protocol sequence diagrams, smooth-curve state machines, bit-calibrated binary packet layouts, and swimlane timelines."
+++

# Sequences, States & Packets

Lineform ships first-class layout and shape primitives for protocol specs, state machines, binary headers, database schemas, and performance timelines — no awkward box workarounds required.

## Protocol Sequence Diagram (`sequence`)

Vertical participant lifelines, straight horizontal messages, self-calls, and nested `alt` / `else` / `loop` frames:

```lineform inspector
@title "Distributed Lock & Lease Renewal"

sequence gap=2.5 {
  worker: box "Worker" color=blue detail="Stateless job runner"
  coord: box "Coordinator" accent detail="Raft-backed lease manager"
  store: store "Object Store" fill=hatch color=green detail="Durable checkpoint storage"

  worker -> coord "Acquire(job_id)"
  alt "lease granted" {
    coord -> worker "Lease(ttl=30s)" color=green
    loop "every 10s" {
      worker -> worker "process batch"
      worker -> coord "Renew(token)" color=cyan
    }
    worker -> store "PutCheckpoint" color=green
    worker -> coord "Release(token)"
  } else "already held" {
    coord --> worker "ErrLocked" color=red
  }
}
```

## Smooth-Curve State Machine (`start` / `end` + `curve=smooth`)

Initial (`start`) and terminal (`end`) markers, decision branches, self-loops, and smooth Bézier transitions:

```lineform inspector
@title "Connection State Machine"

auto dir=lr gap=2.2 {
  init: start
  idle: box "Idle" color=blue detail="Awaiting dial or incoming SYN"
  hand: box "Handshake" color=yellow detail="TLS 1.3 key exchange"
  open: box "Connected" accent detail="Multiplexed bidirectional streams"
  drain: box "Draining" color=cyan detail="In-flight requests completing"
  closed: end color=red
}

init -> idle
idle -> hand "connect"
hand -> open "verified" color=green
hand --> closed "auth fail" color=red
open -> open "ping / pong" curve=smooth color=cyan
open -> drain "shutdown" color=yellow
drain -> closed "drained" color=red
```

## Binary Wire Protocol & Schema Records (`packet` + `record`)

Bit-calibrated protocol frame headers paired with structured `record` tables and per-field colors, badges, and `::` side attachments:

```lineform inspector
@title "Binary Frame & Schema Binding"

row gap=2.6 align=center {
  hdr: packet "RPC Frame Header" color=cyan detail="Network-byte-order 32-bit envelope header" {
    magic: 8 color=blue
    version: 4
    flags: 4 color=yellow
    payload_len: 16 badge="BE" color=green
  }

  col gap=1.4 {
    req: record "Request" color=blue badge="BODY" detail="Decoded request metadata" {
      trace_id: "u128" badge="ID" color=yellow
      method: "string" color=blue
      deadline: "u64"
    }
    res: record "Response" color=green badge="BODY" detail="Encoded response payload" {
      status: "u16" badge="CODE" color=green
      checksum: "u32" color=cyan
      bytes: "blob"
    }
  }
}

hdr::e -> req::w "decode" color=blue
hdr::e -> res::w "encode" color=green
```

## Multi-Lane Frame Timeline (`lanes` + `bar` + `region`)

Calibrated numeric domain with parallel tracks, `phase` interval brackets, partial-lane `region` spans (`lanes=[...]`), and cross-lane causal wires:

```lineform inspector
@title "Render Pipeline Frame Trace (0–16ms)"

lanes {
  phase "CPU Work" from=0 to=10.5 color=blue
  phase "GPU Pass" from=10.5 to=16 accent
  handoff: region "Sync Window" from=9.5 to=12 lanes=[worker, gpu] color=yellow

  main: lane "Main Thread" {
    poll: bar "Poll IO" from=0 to=2 color=blue
    diff: bar "Tree Diff" from=2 to=5.5 color=cyan
    layout: bar "Layout" from=5.5 to=9 accent
  }
  worker: lane "Worker Pool" {
    shape: bar "Text Shaping" from=3 to=7.5 color=magenta
    route: bar "Wire Router" from=6.5 to=10.5 color=yellow
  }
  gpu: lane "GPU Queue" {
    upload: bar "Buffer Upload" from=9.5 to=12 color=green
    draw: bar "Render Pass" from=12 to=15 color=green
    present: region "Present" from=15 to=16 accent
  }
}

main.diff -> worker.shape
[worker.route, main.layout] -> gpu.upload
```
