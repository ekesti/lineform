+++
title = "2.5D Isometric Diagrams"
description = "Build exploded architecture stacks and 2.5D scenes with @projection iso, @grid iso dashed, upright plane=xz|yz screens, custom depth and wall finishes, shadows, and vertical risers."
+++

# 2.5D Isometric Diagrams

Setting `@projection iso` switches Lineform's renderer into a unified **2.5D isometric projection** with 3-face extruded slabs and cubes (`depth`, `wall=solid|dots|layered`), upright vertical screens (`plane=xz|yz`), isometric diamond floor grids (`@grid iso dashed`), elevation drop shadows (`shadow=dots|soft`), interior fill textures, z-ordered vertical risers, and right-aligned callout rails.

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

## Isometric Floor Grids (`@grid`), Upright Walls (`plane=xz|yz`), Depth & Shadows

Beyond horizontal stacks, Lineform's 2.5D primitives let you compose full isometric scenes:

| Feature / Attribute                                  | Values                                   | Effect                                                                                   |
| :--------------------------------------------------- | :--------------------------------------- | :--------------------------------------------------------------------------------------- |
| `@grid`                                              | `plan` \| `iso` \| `none` + `[dashed]`   | `@grid iso dashed` draws a 30° isometric diamond floor grid with radial fade             |
| `plane` (`plate`, `box`)                             | `xy` (default) \| `xz` \| `yz`           | `xz` stands upright front-left; `yz` stands upright front-right (both read L→R)          |
| `depth` (`plate`, `box`)                             | positive `number` (grid units)           | Extrudes floor slabs into deep 3D cubes/pedestals, or adds back-thickness to `xz`/`yz`   |
| `wall` (`plate`, `box`)                              | `solid` (default) \| `dots` \| `layered` | Left/right shaded side-wall finish: crisp solid, stippled dot pedestal, or ribbed strata |
| `shadow` (`plate`, `box`, `store`, `cards`, `group`) | `none` \| `dots` \| `soft`               | Casts a stippled dot footprint or blurred soft drop shadow underneath elevated parts     |

Icons (`icon=`) and custom SVG artwork (`art=`) inside isometric `xy`, `xz`, or `yz` nodes project cleanly through the same plane transform:

```lineform
@title "Upright Screens, Extruded Pedestals & Wall Finishes"
@projection iso
@grid iso dashed
@symbol cpu path="M9 3v2m6-2v2M9 19v2m6-2v2M3 9h2m-2 6h2m14-6h2m-2 6h2M7 7h10v10H7Z" view_box="0 0 24 24"

manual {
  editor: plate "Editor (xz)" plane=xz at=[0, 0] size=[5.4, 3.6] z=0 depth=0.35 chrome=window fill=lines color=blue
  preview: plate "Preview (yz)" plane=yz at=[12.6, 0] size=[5.4, 3.6] z=0 depth=0.35 chrome=window fill=lines color=cyan

  solid_cube: box "wall=solid" at=[0.4, 6.4] size=[3.8, 3] z=0 depth=2 wall=solid shadow=dots color=blue
  dots_ped: box "wall=dots" at=[6.4, 6.4] size=[3.8, 3] z=0 depth=1.8 wall=dots icon="cpu" shadow=dots accent
  layered_box: box "wall=layered" at=[12.4, 6.4] size=[4, 3] z=0 depth=2.2 wall=layered shadow=dots color=green

  editor --> solid_cube mid=dot color=blue
  solid_cube -> dots_ped mid=chevron accent
  dots_ped -> layered_box mid=chevron color=green
  preview --> layered_box mid=dot color=cyan
}
```
