+++
title = "Isometric Scenes & Calibrated Axes"
description = "Six flagship Lineform schematics exercising isometric floor grids, upright xz/yz screens, 3D extruded cubes and pedestals, @symbol vector icons, window chrome, dotted/chevron wire markers, and calibrated 1D axis rulers."
+++

# Isometric Scenes & Calibrated Axes

Every schematic below is authored in plain, self-contained Lineform DSL — exercising `@grid iso dashed`, upright `plane=xz` window screens, custom `depth` and `wall=solid|dots|layered` 3D extrusions, `@symbol` icons, `shadow=dots|soft`, `chrome=window`, `fill=lines`, `mono`, `radius=pill`, `divider`, wire `style=dotted`/`mid=dot|chevron`/`end=dot`, and calibrated 1D `axis` rulers with exact `#tick`/`#stop` anchors.

## 1. Isometric Runtime Topology

Full 2.5D runtime map combining `@grid iso dashed`, upright `plane=xz` window screens (`chrome=window`, `fill=lines`), a central 3D cube raised on a `wall=solid` pedestal with a `@symbol` CPU glyph, a flat workflow plate paired with an elevated live-policy card connected via dashed vertical drops, a raised `store` cylinder, and floor traces with `mid=dot` markers:

```lineform inspector
@title "Isometric Runtime Topology"
@projection iso
@grid iso dashed
@symbol cpu path="M9 3v2m6-2v2M9 19v2m6-2v2M3 9h2m-2 6h2m14-6h2m-2 6h2M7 7h10v10H7Z" view_box="0 0 24 24"

manual {
  editor: plate "Editor Surface" plane=xz at=[0, 0] size=[5.6, 3.8] z=0 depth=0.35 chrome=window fill=lines color=blue detail="Upright xz authoring viewport projecting live edits onto the runtime plane"
  preview: plate "Live Preview" plane=xz at=[8, 0] size=[5.6, 3.8] z=0 depth=0.35 chrome=window fill=lines color=cyan detail="Real-time deterministic SVG output synchronized with every AST change"

  core_stack: stack at=[0.6, 6.2] dz=3.2 {
    pedestal: plate "Runtime Pedestal" size=[5.2, 4.2] depth=0.7 wall=solid shadow=dots color=blue detail="Isolated worker runtime substrate"
    kernel: box "Kernel Core" size=[3.4, 2.8] depth=2.2 wall=solid icon="cpu" accent detail="Extruded 3D scheduler and IR execution core"
  }

  flow_stack: stack at=[8.6, 6] dz=4.4 {
    flow: plate "Workflow Engine" depth=0.5 shadow=dots color=cyan detail="DAG execution surface hosting nested 2D operators" {
      row gap=1.2 align=center {
        ingest: box "Ingest" color=blue
        route: box "Dispatch" accent
      }
      ingest -> route
    }
    overlay: plate "Live Policy" size=[5.2, 2.4] depth=0.35 shadow=dots color=magenta detail="Elevated rate-limit and quota overlay applied at dispatch" {
      rule: chip "Quota Guard" color=magenta
    }
  }

  vault_plate: plate "Storage" at=[21.5, 6.6] z=0.8 depth=0.6 wall=solid shadow=dots color=green detail="Elevated durable persistence plane" {
    vault: store "State Vault" fill=hatch color=green detail="Append-only checkpoint and snapshot cylinder"
  }

  editor --> core_stack.kernel mid=dot color=blue
  preview --> flow_stack.flow mid=dot color=cyan
  core_stack.kernel -> flow_stack.flow mid=dot accent
  core_stack.pedestal --> core_stack.kernel style=dashed color=blue
  flow_stack.overlay.rule --> flow_stack.flow.route style=dashed color=magenta
  flow_stack.flow -> vault_plate.vault mid=dot color=green
}
```

## 2. Code-to-Graph Exploded Stack

Stacked isometric `plate` layers over `@grid iso dashed` with `shadow=dots` elevation footprints: an upper `chrome=window` + `fill=lines` source layer dropping dashed vertical risers straight onto the compiled 2D workflow graph underneath:

```lineform inspector
@title "Code-to-Graph Exploded Stack"
@projection iso
@grid iso dashed

stack dz=4.8 {
  graph: plate "Compiled Execution Graph" fill=dots shadow=dots color=cyan detail="Lower 2D operator graph generated deterministically from typed IR" {
    row gap=1.6 align=center {
      trigger: box "Trigger" color=blue detail="Event source and webhook ingress"
      planner: box "Planner" accent detail="Topological step scheduler"
      sink: store "Sink" fill=hatch color=green detail="Durable execution log"
    }
    trigger -> planner -> sink
  }
  source: plate "workflow.ts" chrome=window fill=lines shadow=dots color=blue detail="Upper authoring window showing source AST and typed IR stages" {
    row gap=1.6 align=center {
      ast: box "DSL AST" mono color=blue detail="Lossless syntax tree with source spans"
      ir: box "Typed IR" mono accent detail="Validated intermediate representation"
      out: box "Target" mono color=green detail="Target runtime binding"
    }
    ast -> ir -> out
  }
}

source.ast --> graph.trigger style=dashed color=blue
source.ir --> graph.planner style=dashed accent
source.out --> graph.sink style=dashed color=green
```

## 3. Real vs. Virtual Clock Compression

Compares a slow multi-hop real-time waiting chain (`style=dashed`) against an instant deterministic test shortcut (`mid=chevron`) routed through a central `wall=layered` 3D virtual-clock cube stamped with a `@symbol` clock icon:

```lineform inspector
@title "Real vs. Virtual Clock Compression"
@projection iso
@grid iso dashed
@symbol clock path="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 4v6l4 2" view_box="0 0 24 24"

manual {
  t0: box "t = 0s" mono at=[0, 4.2] size=[3.4, 2.4] z=0 depth=0.6 wall=solid shadow=dots color=blue detail="Initial scheduled workflow start"
  step1: box "Wait 6h" at=[4.5, 0.4] size=[3.4, 2.2] z=0 depth=0.5 shadow=dots color=yellow detail="Wall-clock sleep window #1"
  step2: box "Wait 18h" at=[10.5, 0.4] size=[3.6, 2.2] z=0 depth=0.5 shadow=dots color=yellow detail="Wall-clock sleep window #2"
  vclock: box "Virtual Clock" at=[7.4, 3.8] size=[3.8, 3.2] z=0.6 depth=2.6 wall=layered icon="clock" accent shadow=dots detail="Deterministic time-skipping test clock compressing 24h into 12ms"
  t24: box "t = 24h" mono at=[15.2, 4.2] size=[3.6, 2.4] z=0 depth=0.6 wall=solid shadow=dots color=green detail="Final asserted state at t = 24h"

  t0 --> step1 style=dashed color=yellow
  step1 --> step2 style=dashed color=yellow
  step2 --> t24 style=dashed color=yellow
  t0 -> vclock "real time" mid=chevron accent
  vclock -> t24 "12ms test" mid=chevron color=green
}
```

## 4. Multi-Target Deployment Fan-Out

An elevated workflow bundle plate fanning out via `style=dotted` + `mid=dot` traces onto three isometric `wall=dots` target pedestals (**Edge Workers**, **Serverless**, and **Self-Hosted**) with projected `@symbol` icons, connected downstream to a hatched `store` cylinder and a `wall=solid` 3D cluster cube:

```lineform inspector
@title "Multi-Target Deployment Fan-Out"
@projection iso
@grid iso dashed
@symbol edge path="M12 2L2 7l10 5 10-5-10-5ZM2 17l10 5 10-5M2 12l10 5 10-5" view_box="0 0 24 24"
@symbol bolt path="M13 2L3 14h9l-1 8 10-12h-9l1-8Z" view_box="0 0 24 24"
@symbol server path="M4 4h16v6H4ZM4 14h16v6H4Z" view_box="0 0 24 24"

manual {
  bundle: plate "Portable Workflow Bundle" at=[5.2, 0.2] z=4.4 depth=0.5 shadow=dots accent detail="Single compiled artifact deployed identically across heterogeneous runtimes" {
    row gap=1.2 align=center {
      def: box "Definition" mono color=blue
      ir: box "IR Artifact" mono accent
    }
    def -> ir
  }

  edge_ped: box "Edge Workers" at=[0, 7.6] size=[4.4, 3.2] z=0 depth=1.6 wall=dots icon="edge" shadow=dots color=cyan detail="Low-latency V8 isolate execution at global edge PoPs"
  fn_ped: box "Serverless" at=[7.2, 7.6] size=[4.4, 3.2] z=0 depth=1.6 wall=dots icon="bolt" shadow=dots color=blue detail="Elastic event-driven function workers"
  self_ped: box "Self-Hosted" at=[14.4, 7.6] size=[4.6, 3.2] z=0 depth=1.6 wall=dots icon="server" shadow=dots color=green detail="Dedicated VPC container runtime with full network isolation"

  state_db: store "State Store" at=[7.6, 13.4] size=[3.6, 2.8] shadow=dots fill=hatch color=yellow detail="Durable workflow checkpoint and journal store"
  runner_cube: box "Cluster Pod" at=[15, 13.2] size=[3.6, 3] z=0 depth=2.2 wall=solid shadow=dots color=magenta detail="Stateful Kubernetes worker pod"

  bundle --> edge_ped style=dotted mid=dot color=cyan
  bundle --> fn_ped style=dotted mid=dot color=blue
  bundle --> self_ped style=dotted mid=dot color=green
  fn_ped -> state_db color=yellow
  self_ped -> runner_cube color=magenta
}
```

## 5. 2D Authoring Spectrum Axis

A calibrated discrete 1D `axis` (`arrow=both`, `stops=["Visual", "DSL", "Code"]`) dropping `style=dotted` stems (`start=dot`, `end=dot`) onto three `chrome=window` cards (`fill=lines`, a nested mini-graph inside a `group`, and `shadow=dots`) anchored directly to `spectrum#visual`, `spectrum#dsl`, and `spectrum#code`, with `label` + `sub` captions aligned underneath:

```lineform inspector
@title "2D Authoring Spectrum Axis"

manual {
  spectrum: axis stops=["Visual", "DSL", "Code"] arrow=both length=24 accent

  visual_card: box "Canvas Editor" chrome=window fill=lines shadow=dots size=[5.6, 4.2] below=spectrum#visual gap=2.4 color=blue detail="Interactive visual drafting with instant snapping and inspection"
  dsl_card: group "Lineform DSL" chrome=window shadow=dots below=spectrum#dsl gap=2.4 accent detail="Concise plain-text syntax with canonical idempotent formatting" {
    row gap=1 align=center {
      a: chip "In" color=blue
      b: chip "Out" accent
    }
    a -> b
  }
  code_card: box "TypeScript SDK" chrome=window fill=lines shadow=dots size=[5.6, 4.2] below=spectrum#code gap=2.4 color=green detail="Programmatic Spec construction with full static type checking"

  visual_cap: label "Direct Manipulation" sub="Drag, pan & inspect" below=visual_card gap=0.9
  dsl_cap: label "Declarative Text" sub="Diffable & deterministic" below=dsl_card gap=0.9
  code_cap: label "Typed IR API" sub="Compile-time verified" below=code_card gap=0.9

  spectrum#visual --> visual_card style=dotted start=dot end=dot arrow=none color=blue
  spectrum#dsl --> dsl_card style=dotted start=dot end=dot arrow=none accent
  spectrum#code --> code_card style=dotted start=dot end=dot arrow=none color=green
}
```

## 6. 2D Timezone Delivery Ruler

A top `mono` + `radius=pill` schedule capsule (`.timeWindow(9, 0)`) fanning out via `style=dotted` connectors to three `divider` + `@symbol` clock cards (`09:00` local time with regional greetings), dropping cleanly with `end=dot` pins onto calibrated `utc#00`, `utc#08`, and interpolated `utc#17` coordinates along a 24-hour `UTC` `axis`:

```lineform inspector
@title "2D Timezone Delivery Ruler"
@symbol clock path="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 4v6l4 2" view_box="0 0 24 24"

manual {
  utc: axis from=0 to=24 step=4 unit="UTC" arrow=end length=28

  tokyo: box "09:00" sub="Tokyo · Ohayo" divider icon="clock" shadow=dots above=utc#00 gap=2.4 color=blue detail="Dispatches at 00:00 UTC (09:00 JST)"
  london: box "09:00" sub="London · Morning" divider icon="clock" shadow=dots above=utc#08 gap=2.4 accent detail="Dispatches at 08:00 UTC (09:00 BST)"
  sf: box "09:00" sub="SF · Good morning" divider icon="clock" shadow=dots above=utc#17 gap=2.4 color=green detail="Dispatches at 17:00 UTC (09:00 PDT)"

  rule: box ".timeWindow(9, 0)" mono radius=pill shadow=soft above=london gap=2.8 color=magenta detail="Single declarative schedule rule evaluated per recipient timezone"

  rule --> tokyo style=dotted color=blue
  rule --> london style=dotted accent
  rule --> sf style=dotted color=green

  tokyo --> utc#00 style=dotted end=dot arrow=none color=blue
  london --> utc#08 style=dotted end=dot arrow=none accent
  sf --> utc#17 style=dotted end=dot arrow=none color=green
}
```
