+++
title = "Shapes & Attributes"
description = "Complete visual and attribute reference for all 13 Lineform shapes, state markers, fills, wires, ports, and container options."
+++

# Shapes & Attributes

Lineform provides **13 built-in shapes** (plus `state=initial` / `state=terminal` markers on `circle`) covering systems architecture, data schemas, binary packets, state machines, and timelines. Every shape respects `color`, `accent`, `fill`, `badge`, `detail`, `href`, `layer`, and explicit `ports`.

## Core Architecture Shapes

```lineform inspector
title "Core Architecture Shapes"

grid cols=4 gap=1.4 {
  b: box "box" color=blue detail="Standard rectangular node"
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
title "Specialized Technical Shapes"

row gap=2.2 align=center {
  rec: record "users" color=blue badge="TABLE" fields=[
    "id: uuid PK",
    "email: text",
    "role: enum",
    "created: timestamptz"
  ] detail="Field-level east/west ports align automatically to row centers"

  pkt: packet "Frame Header" color=cyan fields=[
    "ver: 4",
    "flags: 4",
    "stream_id: 8",
    "length: 16"
  ] detail="Bit-calibrated protocol header layout"

  col gap=1 align=center {
    s0: circle "" state=initial
    s1: box "Active" accent
    s2: circle "" state=terminal color=green
    s0 -> s1
    s1 -> s2
  }
}

rec.e -> pkt.w "encode" color=cyan
pkt.e -> s1.w "dispatch" color=blue
```

## Fill Textures

Every enclosed shape accepts `fill=none|hatch|dots|grid|solid`:

```lineform
title "Fill Textures"

row gap=1.5 align=center {
  f0: box "none" fill=none color=blue
  f1: box "hatch" fill=hatch color=cyan
  f2: box "dots" fill=dots color=green
  f3: box "grid" fill=grid color=yellow
  f4: box "solid" fill=solid accent
}
```

## Common Node Attributes

::param-field{name="label" type="string"}
Primary display text inside the shape. Quoted right after the shape keyword (`api: box "Gateway"`).
::

::param-field{name="color" type="AnsiColor | string"}
ANSI color name (`red`, `green`, `yellow`, `blue`, `magenta`, `cyan`, `white`, `black`, `accent`, `muted`) or any safe CSS color literal (`#6A7038`, `oklch(...)`).
::

::param-field{name="accent" type="boolean" default="false"}
Shorthand flag applying the active theme or host accent color.
::

::param-field{name="fill" type="'none' | 'hatch' | 'dots' | 'grid' | 'solid'" default="'none'"}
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
Named attachment pins (`ports=[in, out]` or `ports=[{ id: "sql", side: "s", label: "5432" }]`).
::

::param-field{name="layer" type="string"}
Assigns the node, group, or wire to a declared `layer <id> "<label>"` for interactive visibility toggling.
::

::param-field{name="colSpan / rowSpan" type="number" default="1"}
Track spans for children inside a `grid` container.
::

::param-field{name="at / right_of / left_of / above / below / between / nudge" type="Point | string"}
Explicit coordinates and relative anchor positioning for children inside a `manual` container.
::
