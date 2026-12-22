+++
title = "Architecture & Systems"
description = "Live production-scale systems architecture diagrams: microservices, multi-tier isometric stacks, and event pipelines."
+++

# Architecture & Systems

Every diagram on this page renders live from plain Lineform DSL. Use them as authoring templates or as a visual workbench for inspecting alignment, corridor pills, glyph halos, 2.5D isometric slabs, and hover/trace fidelity. Also explore [Isometric Scenes & Calibrated Axes](/showcase/isometric-and-axes) for upright `xz`/`yz` screens, 3D pedestals, `@symbol` icons, and 1D `axis` rulers.

## Multi-Tier Edge & Data Platform

Full showcase of nested `row` + `group` + `auto` + `col`, `@style` presets, explicit `ports`, `@layer` filtering, `dim` spans, numbered `note` callouts, walkthrough `@step` slides, and opt-in `inspector` metadata:

```lineform inspector
@title "Production Request Lifecycle"
@port_labels

@layer obs "Observability" visible=false
@layer dr "Failover" visible=true
@style telemetry { color=yellow layer=obs }

row gap=2.4 align=center {
  client: box "Client" color=blue detail="Web & native apps over HTTP/3"
  edge: group "Edge Layer" badge="TLS 1.3" {
    auto dir=tb gap=1 {
      waf: box "WAF" color=yellow detail="Rate limits & bot mitigation"
      auth: box "Auth" color=cyan detail="JWT & session verification"
      waf -> auth
    }
  }
  core: group "Core Services" badge="VPC" {
    col gap=1.2 align=stretch {
      api: box "API Gateway" accent ports=[in, sql, bus] detail="Stateless REST & RPC handlers"
      events: bus "Event Bus" color=magenta detail="Partitioned async event stream"
      worker: cards "Workers" color=cyan detail="Autoscaled background consumers"
    }
  }
  data: group "Persistence" badge="DURABLE" {
    col gap=1.2 align=stretch {
      pg: store "Postgres" fill=hatch color=green detail="Transactional primary cluster"
      replica: store "Read Replica" fill=dots color=blue layer=dr detail="Warm standby in secondary zone"
      otel: chip "OTel Collector" use=telemetry detail="Spans, metrics, and audit logs"
    }
  }
}

client -> edge.waf "HTTPS"
edge.auth -> core.api.in "JWT"
core.api.sql -> data.pg "SQL" color=green
core.api.bus -> core.events "emit" color=magenta
core.events -> core.worker "consume"
core.worker -> data.pg "upsert" color=green
data.pg --> data.replica "WAL" color=blue layer=dr
core.api --> data.otel "traces" use=telemetry

dim client#w .. core.api#e "synchronous critical path" offset=-1.5
note core.api side=n "Stateless & horizontally scaled" n=1

@step "1. Edge & Auth" focus=[client, edge.waf, edge.auth] wires=[client->edge.waf, edge.waf->edge.auth] caption="Terminate TLS 1.3, filter abuse, and validate credentials at the edge"
@step "2. Synchronous Write" focus=[core.api, data.pg] wires=[edge.auth->core.api.in, core.api.sql->data.pg] caption="Execute core domain logic and commit synchronously to Postgres"
@step "3. Async Fanout" focus=[core.api, core.events, core.worker, data.pg] wires=[core.api.bus->core.events, core.events->core.worker, core.worker->data.pg] caption="Dispatch background jobs across the event bus to replicated workers"
```

## Exploded 2.5D Isometric Architecture Stack

Demonstrates Lineform's unified 2.5D isometric projection across 5 stacked planes (`@projection iso`), rounded slab extrusions, interior fill textures (`dots`, `grid`, `hatch`), right-aligned callout notes, and z-ordered vertical risers:

```lineform inspector
@title "Layered Graphics & UI Architecture"
@projection iso

stack dz=3.2 {
  gpu: plate "L0 · gfx/* · gpu/*" size=[9, 7] fill=hatch color=green detail="GPUScene, RDGCompiler, Metal/VK/D3D12/SW"
  motion: plate "L1 · motion · runtime" size=[9, 7] accent detail="ChannelBank, HitIndex, DirtyGrid, Pacer"
  ui: plate "L2 · ui · ui/uitest" size=[9, 7] fill=grid color=cyan detail="Retained arena, scopes, layout, segments"
  kit: plate "L3 · kit/*" size=[9, 7] fill=dots color=blue detail="Public imports only — zero internal/*"
  app: plate "Application" size=[9, 7] fill=none detail="Composes any public layer"
}

app -> kit style=signal
kit -> ui
kit -> [motion, gpu] style=signal
ui -> motion -> gpu

note app "Composes any public layer" side=e
note kit "Public imports only — zero internal/*" side=e
note ui "Retained arena, scopes, layout, segments" side=e
note motion "ChannelBank, HitIndex, DirtyGrid, Pacer" side=e
note gpu "GPUScene, RDGCompiler, Metal/VK/D3D12/SW" side=e
```

## Nested 2D Layouts Inside Isometric Plates

Combines `@projection iso` with nested `row` layouts and `store` cylinders projected seamlessly onto elevated `plate` surfaces with automatic vertical clearance:

```lineform inspector
@title "Exploded Compute & Storage Topology"
@projection iso

stack {
  storage: plate "Storage Plane" color=blue {
    row gap=1.8 {
      pg: store "Postgres" fill=hatch color=yellow detail="Primary relational database"
      obj: store "Object Store" color=green detail="Immutable media & artifact buckets"
    }
  }
  compute: plate "Compute Plane" accent {
    row gap=1.6 {
      web: box "Web SSR" accent detail="Edge-rendered SvelteKit application"
      jobs: box "Background Jobs" color=cyan detail="Scheduled & event-driven workers"
    }
    web -> jobs
  }
}

compute.web -> storage.pg
compute.jobs -> storage.obj
```
