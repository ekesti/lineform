+++
title = "Shapes & Attributes"
description = "Complete visual and attribute reference for all Lineform shapes, start/end state markers, fills, wires, ports, @style presets, and container options."
+++

# Shapes & Attributes

Lineform provides **13 built-in shapes** plus canonical `start` and `end` state-machine markers covering systems architecture, data schemas, binary packets, state machines, and timelines. Every shape respects `color`, `accent`, `fill`, `badge`, `sub`, `detail`, `href`, `layer`, `use`, and explicit `ports`.

## Core Architecture Shapes

```lineform inspector
@title "Core Architecture Shapes"

grid cols=4 gap=1.4 {
  b: box "box" sub="rectangular" color=blue detail="Standard rectangular node"
  s: store "store" fill=hatch color=green detail="Cylinder database or bucket"
  c: chip "chip" color=cyan detail="Compact tag, metric, or sidecar"
  ci: circle "circle" color=magenta detail="Junction, hub, or actor"
  d: diamond "diamond" color=yellow detail="Decision branch or router"
  ca: cards "cards" color=blue detail="Stacked replicated instances"
  bu: bus "bus" accent detail="Shared event bus or rail"
  lb: label "label" detail="Borderless caption or title"
}
```

## Schema, Protocol, State & Timeline Shapes

```lineform inspector
@title "Specialized Technical Shapes"

row gap=2.2 align=center {
  rec: record "users" color=blue badge="TABLE" detail="Field-level east/west ports align automatically to row centers" {
    id: "uuid" badge="PK" color=yellow
    email: "text" badge="UQ"
    role: "enum" color=cyan
    created: "timestamptz"
  }

  pkt: packet "Frame Header" color=cyan detail="Bit-calibrated protocol header layout" {
    ver: 4
    flags: 4 color=yellow
    stream_id: 8 color=blue
    length: 16
  }

  col gap=1 align=center {
    s0: start
    s1: box "Active" accent
    s2: end color=green
    s0 -> s1 -> s2
  }
}

rec.id::e -> pkt::w "encode" color=cyan
pkt::e -> s1::w "dispatch" color=blue
```

## Fill Textures

Every enclosed shape accepts `fill=none|hatch|dots|grid|solid|accent`:

```lineform
@title "Fill Textures"

row gap=1.5 align=center {
  f0: box "none" fill=none color=blue
  f1: box "hatch" fill=hatch color=cyan
  f2: box "dots" fill=dots color=green
  f3: box "grid" fill=grid color=yellow
  f4: box "solid" fill=solid accent
}
```

## Common Node Attributes

All attribute keys use `snake_case`, are space-separated without `[...]` wrappers, and boolean flags (`accent`, `wrap`, `visible`, `port_labels`) can be written bare.

::param-field{name="label" type="string"}
Primary display text inside the shape. Quoted right after the shape keyword (`api: box "Gateway"`). Disallowed on `start` / `end` state markers (use `chip` for a labeled terminator).
::

::param-field{name="sub" type="string"}
Optional secondary subtitle line rendered below the primary label (`api: box "Gateway" sub="HTTP/3 · TLS 1.3"`).
::

::param-field{name="use" type="string | string[]"}
Applies one or more top-level `@style <name> { ... }` presets in order (`use=svc` or `use=[svc, durable]`). Explicit attributes on the element always override preset values.
::

::param-field{name="color" type="AnsiColor | string"}
ANSI color name (`red`, `green`, `yellow`, `blue`, `magenta`, `cyan`, `white`, `black`, `accent`, `muted`) or any safe CSS color literal (`#6A7038`, `oklch(...)`).
::

::param-field{name="accent" type="boolean" default="false"}
Bare boolean shorthand flag applying the active theme or host accent color.
::

::param-field{name="fill" type="'none' | 'hatch' | 'dots' | 'grid' | 'solid' | 'accent'" default="'none'"}
Interior pattern texture. Patterns are emitted into `<defs>` only when referenced.
::

::param-field{name="badge" type="string"}
Corner tag pill displayed on the top-right border of a node or `group` (`badge="TLS 1.3"`).
::

::param-field{name="detail" type="string"}
Longer explanatory copy shown in the opt-in Part Inspector when a user pins or focuses the part.
::

::param-field{name="href" type="string"}
Safe external or internal URL (`https://`, `/...`). Wraps the shape in an accessible SVG `<a>` link with an external cue indicator.
::

::param-field{name="ports" type="(string | PortObjectSpec)[]"}
Named attachment pins (`ports=[in, out]` or `ports=[{ id="sql", side=s, label="5432", along=0.5 }]`). Toggle visible port pin labels per node with `port_labels` or globally with `@port_labels`.
::

::param-field{name="layer" type="string"}
Assigns the node, group, or wire to a declared `@layer <id> "<label>"` for interactive visibility toggling.
::

::param-field{name="col_span / row_span / row / col" type="number"}
Track spans (`col_span`, `row_span`) and explicit 1-based cell pinning (`row`, `col`) for children inside a `grid` container.
::

::param-field{name="lanes" type="string[]"}
Optional subset of sibling `lane` IDs for a direct `region` child inside a `lanes` timeline container (`lanes=[layout, gpu]`).
::

::param-field{name="at / right_of / left_of / above / below / between / anchor_align / anchor_gap / nudge" type="Point | string | number"}
Explicit coordinates and relative anchor positioning for children inside a `manual` container.
::
