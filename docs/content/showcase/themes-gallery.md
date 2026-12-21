+++
title = "Themes & Variants Matrix"
description = "Visual inspection gallery rendering all 4 style variants and all 8 dual-scheme ANSI themes live on one page."
+++

# Themes & Variants Matrix

Toggle light and dark mode in the header to verify contrast, glyph halos, corridor pills, and hover color preservation across every built-in style variant and theme.

## Style Variants

### `draft`

```lineform draft
row gap=2 align=center {
  group edge "Edge" badge="DRAFT" {
    a: box "Ingress" color=blue
    b: box "Router" accent
    a -> b
  }
  c: store "Storage" fill=hatch color=green
}
edge.b -> c "persist" color=cyan
```

### `sketch`

```lineform sketch
seed 17
row gap=2 align=center {
  group edge "Edge" badge="SKETCH" {
    a: box "Ingress" color=blue
    b: box "Router" accent
    a -> b
  }
  c: store "Storage" fill=hatch color=green
}
edge.b -> c "persist" color=cyan
```

### `technical`

```lineform technical
row gap=2 align=center {
  group edge "Edge" badge="CAD" {
    a: box "Ingress" color=blue
    b: box "Router" accent
    a -> b
  }
  c: store "Storage" fill=hatch color=green
}
edge.b -> c "persist" color=cyan
```

### `minimal`

```lineform minimal
row gap=2 align=center {
  group edge "Edge" badge="MIN" {
    a: box "Ingress" color=blue
    b: box "Router" accent
    a -> b
  }
  c: store "Storage" fill=hatch color=green
}
edge.b -> c "persist" color=cyan
```

## Dual-Scheme ANSI Themes

### `cosmofi` (default)

```lineform theme=cosmofi
row gap=1.5 align=center {
  n1: box "blue" color=blue
  n2: box "cyan" color=cyan
  n3: box "accent" accent
  n4: store "green" fill=hatch color=green
  n5: chip "red" color=red
}
n1 -> n2 -> n3 -> n4
n3 -> n5 style=dashed color=yellow
```

### `catppuccin`

```lineform theme=catppuccin
row gap=1.5 align=center {
  n1: box "blue" color=blue
  n2: box "cyan" color=cyan
  n3: box "accent" accent
  n4: store "green" fill=hatch color=green
  n5: chip "red" color=red
}
n1 -> n2 -> n3 -> n4
n3 -> n5 style=dashed color=yellow
```

### `tokyo-night`

```lineform theme=tokyo-night
row gap=1.5 align=center {
  n1: box "blue" color=blue
  n2: box "cyan" color=cyan
  n3: box "accent" accent
  n4: store "green" fill=hatch color=green
  n5: chip "red" color=red
}
n1 -> n2 -> n3 -> n4
n3 -> n5 style=dashed color=yellow
```

### `nord`

```lineform theme=nord
row gap=1.5 align=center {
  n1: box "blue" color=blue
  n2: box "cyan" color=cyan
  n3: box "accent" accent
  n4: store "green" fill=hatch color=green
  n5: chip "red" color=red
}
n1 -> n2 -> n3 -> n4
n3 -> n5 style=dashed color=yellow
```

### `gruvbox`

```lineform theme=gruvbox
row gap=1.5 align=center {
  n1: box "blue" color=blue
  n2: box "cyan" color=cyan
  n3: box "accent" accent
  n4: store "green" fill=hatch color=green
  n5: chip "red" color=red
}
n1 -> n2 -> n3 -> n4
n3 -> n5 style=dashed color=yellow
```

### `rose-pine`

```lineform theme=rose-pine
row gap=1.5 align=center {
  n1: box "blue" color=blue
  n2: box "cyan" color=cyan
  n3: box "accent" accent
  n4: store "green" fill=hatch color=green
  n5: chip "red" color=red
}
n1 -> n2 -> n3 -> n4
n3 -> n5 style=dashed color=yellow
```

### `dracula`

```lineform theme=dracula
row gap=1.5 align=center {
  n1: box "blue" color=blue
  n2: box "cyan" color=cyan
  n3: box "accent" accent
  n4: store "green" fill=hatch color=green
  n5: chip "red" color=red
}
n1 -> n2 -> n3 -> n4
n3 -> n5 style=dashed color=yellow
```

### `solarized`

```lineform theme=solarized
row gap=1.5 align=center {
  n1: box "blue" color=blue
  n2: box "cyan" color=cyan
  n3: box "accent" accent
  n4: store "green" fill=hatch color=green
  n5: chip "red" color=red
}
n1 -> n2 -> n3 -> n4
n3 -> n5 style=dashed color=yellow
```
