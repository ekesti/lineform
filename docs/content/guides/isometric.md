+++
title = "2.5D Isometric Diagrams"
description = "Build exploded architecture stacks with @projection iso, stacked plate containers, manual z= elevation slabs, vertical signal risers, and aligned right-hand callout rails."
+++

# 2.5D Isometric Diagrams

Setting `@projection iso` switches Lineform's renderer into a unified **2.5D isometric projection** with rounded slab extrusions, interior fill textures (`hatch`, `dots`, `grid`, `solid`), z-ordered vertical risers, and right-aligned callout rails.

## Two Ways to Build Isometric Stacks

1. **Composable `stack` + `plate` (recommended for rich layers)**: Each `<id>: plate "<label>"` can host **any nested 2D layout** (`row`, `col`, `grid`, `group`, wires, and scoped annotations). Plates stack bottom-to-top automatically, and omitting `dz` computes non-overlapping vertical clearance automatically.
2. **Manual `z=` elevation slabs**: Place `box` slabs at `at=[0, 0]` with explicit `size=[w, h]` and `z=<elevation>` inside `manual` for ultra-clean architectural layer diagrams with vertical `at=[x, y]` signal risers and aligned right-hand `note` rails.

## Nested 2D Layouts Inside `stack` Plates

Every `plate` projects its inner 2D children onto its elevated isometric surface, and wires between nodes on different plates route cleanly as z-ordered vertical transitions:

```lineform
@title "Exploded Engine Stack with Nested 2D Plates"
@projection iso

stack {
  gfx: plate "L0 · GPU Backend" color=green {
    row gap=1.2 {
      scene: store "Scene Graph" fill=hatch color=green
      rdg: box "Render DAG" color=yellow
    }
  }
  runtime: plate "L1 · Layout & Motion" color=blue {
    row gap=1.2 {
      solver: box "Solver" color=blue
      springs: box "Springs" color=magenta
    }
  }
  app: plate "L2 · Application" accent {
    row gap=1.2 {
      views: box "Views" accent
      state: box "State" color=cyan
    }
    views -> state
  }
}

app.views -> runtime.solver
app.state -> runtime.springs
runtime.solver -> gfx.scene
runtime.springs -> gfx.rdg
```

## Precision Elevation Slabs, Signal Risers & Callout Rails

For clean, high-density layered architecture diagrams:

- **`stack dz=3.2`**: Stacks `box` slabs vertically at exact elevation steps (`z=0`, `z=3.2`, `z=6.4`, …) with zero manual coordinate overlap warnings.
- **`@origin [x, y]`**: Shifts the isometric anchor point in grid units so tall stacks center neatly.
- **Vertical risers (`at=[x, y]`)**: On any wire between two slabs, `at=[x, y]` drops a vertical riser straight through that plate-local coordinate, properly occluded by upper slabs. Pair with `style=signal` for animated pulse drops.
- **Right callout rail (`note <slab> "..." side=e`)**: Automatically aligns callouts into a crisp vertical column connected to each slab's east corner.
- **Vertical dimension bar (`dim <bottom>#w .. <top>#w "..." offset=0`)**: Draws a calibrated dependency-direction bar along the left edge.

```lineform
@title "6-Tier Layered Architecture Stack"
@projection iso
@origin [11, 17]

stack dz=3.2 {
  os: box "OS · sys/* · native/*" size=[9, 7] fill=solid
  l0: box "L0 · gfx/* · gpu/*" size=[9, 7] fill=hatch color=green
  l1: box "L1 · motion · runtime" size=[9, 7] accent
  l2: box "L2 · ui · ui/uitest" size=[9, 7] fill=grid color=cyan
  l3: box "L3 · kit/*" size=[9, 7] fill=dots color=blue
  app: box "Application" size=[9, 7]
}

app -> l3 at=[3.2, 6.2] style=signal
l3 -> l2 at=[6.4, 1.4] style=signal
l2 -> l1 at=[6.4, 3.2] style=signal
l1 -> l0 at=[6.4, 5.0] style=signal
l0 -> os at=[8.2, 5.8] style=signal

note app "Composes any public layer" side=e
note l3 "Public imports only — zero internal/*" side=e
note l2 "Retained arena, scopes, layout, segments" side=e
note l1 "ChannelBank, HitIndex, DirtyGrid, Pacer" side=e
note l0 "GPUScene, RDGCompiler, Metal / VK / D3D12 / SW" side=e
note os "OS host, windowing, native platform" side=e

dim os#w .. app#w "imports only point down" offset=0
```

## Controlling Stack Spacing (`dz`)

When using `stack`, you can override automatic plate clearance with an explicit `dz=<grid-units>` value:

```lineform
@title "Compact Isometric Stack (dz=3.4)"
@projection iso

stack dz=3.4 {
  hw: plate "Hardware" fill=hatch color=yellow {
    nic: box "NIC" color=yellow
  }
  kernel: plate "Kernel" fill=grid color=cyan {
    ebpf: box "eBPF" color=cyan
  }
  user: plate "Userspace" fill=dots accent {
    proxy: box "Proxy" accent
  }
}

user.proxy -> kernel.ebpf -> hw.nic
```
