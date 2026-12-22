+++
title = "Grammar & Attribute Matrix"
description = "Formal EBNF grammar for the Lineform DSL plus complete compiler-verified allowed attribute tables for every directive, shape, container, wire, and annotation."
+++

# Grammar & Attribute Matrix

This page is the complete, compiler-verified syntax reference for the Lineform DSL. Every table below mirrors the parser's exact validation sets in `packages/lineform/src/dsl/`.

## Formal EBNF Grammar

```ebnf
document       ::= { separator | top_stmt } ;
separator      ::= NEWLINE | ";" ;

top_stmt       ::= directive
                 | style_decl
                 | layer_decl
                 | step_decl
                 | wire_stmt
                 | annotation_stmt
                 | node_stmt ;

directive      ::= "@title" STRING
                 | "@caption" STRING
                 | "@variant" ( "draft" | "sketch" | "technical" | "minimal" )
                 | "@theme" ( IDENT | STRING )
                 | "@accent" ( IDENT | STRING )
                 | "@projection" ( "plan" | "iso" )
                 | "@grid" ( "plan" | "iso" | "none" ) [ "dashed" [ "=" ( "true" | "false" ) ] ]
                 | "@symbol" ( IDENT | STRING ) "path" "=" STRING [ "view_box" "=" STRING ]
                 | "@canvas" point
                 | "@origin" point
                 | "@seed" NUMBER
                 | "@port_labels" [ "true" | "false" ] ;

style_decl     ::= "@style" ( IDENT | STRING ) "{" { separator | attr } "}" ;
layer_decl     ::= "@layer" ( IDENT | STRING ) [ STRING ] { attr } ;
step_decl      ::= "@step" [ IDENT ] STRING { attr } ;

node_stmt      ::= [ IDENT ":" ] node_kind [ STRING ] { attr } [ block_body ] ;
node_kind      ::= container_kind | shape_kind | "start" | "end" ;
block_body     ::= "{" { separator | member_stmt } "}" ;

member_stmt    ::= wire_stmt
                 | annotation_stmt
                 | seq_frame
                 | phase_stmt
                 | field_stmt          (* inside record / packet *)
                 | node_stmt ;

wire_stmt      ::= wire_end { arrow wire_end [ STRING ] } { attr } ;
wire_end       ::= endpoint | "[" endpoint { "," endpoint } [ "," ] "]" ;
arrow          ::= "->" | "<-" | "<->" | "--" | "-->" | "<--" | "<-->" ;
endpoint       ::= IDENT { "." IDENT } [ "#" ( IDENT | NUMBER ) [ ":" NUMBER ] ] ;

annotation_stmt::= "dim" target ".." target [ STRING ] { attr }
                 | "note" target STRING { attr }
                 | "mark" mark_kind target { attr } ;
target         ::= point | STRING | endpoint ;
mark_kind      ::= "orbit" | "target" | "cross" | "axis" ;

phase_stmt     ::= "phase" [ STRING ] { attr } ;  (* inside lanes *)
seq_frame      ::= "alt" [ STRING ] seq_body { "else" [ STRING ] seq_body }
                 | ( "loop" | "opt" ) [ STRING ] seq_body ;
seq_body       ::= "{" { separator | wire_stmt | seq_frame | note_stmt } "}" ;

field_stmt     ::= IDENT [ ":" ( STRING | NUMBER ) ] { field_attr } ;
attr           ::= IDENT "=" value | flag ;
value          ::= STRING | NUMBER | "true" | "false" | endpoint | list | port_obj ;
point          ::= "[" NUMBER "," NUMBER "]" ;
list           ::= "[" [ value { "," value } [ "," ] ] "]" ;
port_obj       ::= "{" IDENT "=" value { "," IDENT "=" value } [ "," ] "}" ;
```

## Common Node Attributes

Accepted by **all** shapes and **all** containers (keys are strictly `snake_case`):

| Attribute                                  | Type / Values                                                           | Notes                                                                 |
| :----------------------------------------- | :---------------------------------------------------------------------- | :-------------------------------------------------------------------- |
| `label`                                    | `string`                                                                | Equivalent to inline `"Label"` string                                 |
| `sub`                                      | `string`                                                                | Subtitle rendered beneath the primary label (`note=` removed)         |
| `detail`                                   | `string`                                                                | Long copy displayed in the Part Inspector                             |
| `href`                                     | `string` (`https://`, `http://`, `/...`)                                | Safe clickable SVG `<a>` link with external cue                       |
| `color`                                    | ANSI name, `accent`, or safe CSS color literal                          | Tints border, header/swatch, and fill texture                         |
| `accent`                                   | bare flag or `true` \| `false`                                          | Shorthand for `color=accent`                                          |
| `fill`                                     | `none` \| `hatch` \| `dots` \| `grid` \| `solid` \| `accent` \| `lines` | Interior texture (`lines` renders skeleton text bars; default `none`) |
| `badge`                                    | `string`                                                                | Top-right corner pill tag                                             |
| `border`                                   | `dashed` \| `solid` \| `none`                                           | Frame border style (notably on `group`, `box`, `region`)              |
| `ports`                                    | `(ident \| { id, side?, label?, along? })[]`                            | Named attachment pins (`=` inside port objects)                       |
| `port_labels`                              | bare flag or `true` \| `false`                                          | Per-node override for port pin label display                          |
| `layer`                                    | `ident`                                                                 | Assigns node to a declared `@layer`                                   |
| `use`                                      | `ident` or `[ident, ...]`                                               | Applies one or more `@style` presets in order                         |
| `at` / `size`                              | `[x, y]` / `[w, h]`                                                     | Explicit grid placement (`manual`) and explicit dimensions            |
| `nudge`                                    | `[dx, dy]`                                                              | Post-layout offset in grid units                                      |
| `row` / `col`                              | `number` (1-based)                                                      | Explicit sparse cell inside `grid`                                    |
| `col_span` / `row_span`                    | `number` (default `1`)                                                  | Multi-track spanning inside `grid`                                    |
| `right_of` / `left_of` / `above` / `below` | `node-id` or `axis-id#tick`                                             | Relative anchor target inside `manual` (supports `#tick`/`#stop`)     |
| `between`                                  | `[id1, id2]`                                                            | Midpoint anchor between two nodes or axis ticks inside `manual`       |
| `anchor_align`                             | `start` \| `center` \| `end` \| `stretch`                               | Cross-axis alignment relative to anchor target                        |
| `anchor_gap`                               | `number`                                                                | Separation distance from anchor target                                |

## Per-Shape Attribute & Body Matrix

Every shape accepts all **Common Node Attributes** plus `align`, `gap` (relative-anchor shorthands), and `mono` (monospace primary label flag), plus the shape-specific extras below:

| Shape           | Extra Allowed Attributes                                                              | `{ ... }` Body Allowed?                          | Notes                                                               |
| :-------------- | :------------------------------------------------------------------------------------ | :----------------------------------------------- | :------------------------------------------------------------------ |
| `box`           | `z`, `plane`, `depth`, `wall`, `shadow`, `chrome`, `radius`, `divider`, `icon`, `art` | No                                               | Standard card/rectangle; supports 2.5D iso planes, depth & walls    |
| `plate`         | `z`, `plane`, `depth`, `wall`, `shadow`, `chrome`, `radius`, `divider`, `icon`, `art` | **Yes** (nested 2D children, wires, annos)       | Isometric plane surface (`xy` floor or `xz`/`yz` upright wall)      |
| `store`         | `shadow`, `icon`, `art`                                                               | No                                               | Database / storage cylinder                                         |
| `bus`           | —                                                                                     | No                                               | Shared bus / event rail                                             |
| `chip`          | `radius`, `icon`, `art`                                                               | No                                               | Compact pill / labeled terminator                                   |
| `circle`        | `state` (`initial` \| `terminal`), `icon`, `art`                                      | No                                               | Hub/junction, or state marker                                       |
| `start` / `end` | —                                                                                     | No                                               | Canonical unlabeled state markers (`LF1013` on label/sub)           |
| `diamond`       | —                                                                                     | No                                               | Decision / branch diamond                                           |
| `cards`         | `shadow`, `divider`, `icon`, `art`                                                    | No                                               | Stacked replicated instances                                        |
| `label`         | —                                                                                     | No                                               | Borderless text caption                                             |
| `bar`           | `from`, `to`, `icon`, `art`                                                           | No                                               | Timed span inside `lane`                                            |
| `region`        | `from`, `to`, `lanes`, `icon`, `art`                                                  | No                                               | Window inside `lane`, or cross-lane band in `lanes`                 |
| `record`        | —                                                                                     | **Yes** (`name [: "type"] [color/badge/detail]`) | Auto-exposes `.field`, `.field#e`, `.field#w`                       |
| `packet`        | —                                                                                     | **Yes** (`name: <bits> [color/badge/detail]`)    | Bit-calibrated protocol header                                      |
| `axis`          | `from`, `to`, `step`, `ticks`, `labels`, `stops`, `unit`, `dir`, `arrow`, `length`    | No                                               | Calibrated 1D ruler/spectrum exposing `#<tick>` / `#<stop>` anchors |

## Per-Container Attribute Matrix

Every container accepts all **Common Node Attributes** and a `{ ... }` body, plus the layout-specific attributes below:

| Container  | Layout-Specific Attributes                                                               | Scoped Statements Inside `{ ... }`                      |
| :--------- | :--------------------------------------------------------------------------------------- | :------------------------------------------------------ |
| `row`      | `gap`, `align`, `justify`, `wrap`, `padding`                                             | nodes, wires, `dim`, `note`, `mark`                     |
| `col`      | `gap`, `align`, `justify`, `wrap`, `padding`                                             | nodes, wires, `dim`, `note`, `mark`                     |
| `grid`     | `cols`, `gap`, `col_gap`, `row_gap`, `align`, `padding`                                  | nodes, wires, `dim`, `note`, `mark`                     |
| `group`    | `gap`, `padding`, `align`, `justify`, `dir`, `shadow`, `chrome`, `radius`, `icon`, `art` | nodes, wires, `dim`, `note`, `mark`                     |
| `auto`     | `dir` (`lr`\|`tb`\|`rl`\|`bt`), `gap`, `col_gap`, `row_gap`, `padding`, `align`          | nodes, wires, `dim`, `note`, `mark`                     |
| `manual`   | `padding`, `align`                                                                       | nodes, wires, `dim`, `note`, `mark`                     |
| `lanes`    | `gap`, `padding`, `ticks`, `align`                                                       | `phase`, `lane`, `region`, wires, `dim`, `note`, `mark` |
| `lane`     | `gap`, `padding`, `align`                                                                | `bar`, `region`, wires, `dim`, `note`, `mark`           |
| `stack`    | `dz`, `gap`, `padding`, `align`                                                          | `plate` (or shapes), wires, `dim`, `note`, `mark`       |
| `sequence` | `gap`, `padding`, `align`                                                                | participants, wires, `alt`/`else`/`loop`/`opt`, `note`  |

## Wires, Directives, Annotations & `@style` Attribute Matrix

| Construct     | Allowed Attributes                                                                                                                                                                                                                                                               |
| :------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Wire**      | `id`, `style` (`line`\|`dashed`\|`dotted`\|`signal`), `curve` (`ortho`\|`smooth`), `arrow` (`end`\|`start`\|`both`\|`none`), `mid` (`dot`\|`chevron`), `start` (`none`\|`arrow`\|`dot`), `end` (`none`\|`arrow`\|`dot`), `label`, `via`, `at`, `layer`, `accent`, `color`, `use` |
| **`dim`**     | `label`, `offset`, `accent`, `color`, `layer`, `use`                                                                                                                                                                                                                             |
| **`note`**    | `at`, `side` (`n`\|`ne`\|`e`\|`se`\|`s`\|`sw`\|`w`\|`nw`), `dist`, `text`, `n`, `layer`                                                                                                                                                                                          |
| **`mark`**    | `r`, `to`, `ticks`, `labels`, `accent`, `color`, `layer`, `use`                                                                                                                                                                                                                  |
| **`phase`**   | `label`, `from`, `to`, `accent`, `color`, `layer`, `use`                                                                                                                                                                                                                         |
| **`@grid`**   | positional mode (`plan`\|`iso`\|`none`), optional `dashed` flag (`dashed` or `dashed=true\|false`)                                                                                                                                                                               |
| **`@symbol`** | `path` (required, safe SVG path `d` commands only — `LF1016` on unsafe chars), `view_box` (optional four-number string, default `"0 0 24 24"`)                                                                                                                                   |
| **`@layer`**  | `label`, `visible`                                                                                                                                                                                                                                                               |
| **`@step`**   | `id`, `title`, `caption`, `focus`, `wires`, `layers`                                                                                                                                                                                                                             |
| **`@style`**  | `color`, `accent`, `fill`, `border`, `badge`, `style`, `curve`, `arrow`, `mid`, `start`, `end`, `align`, `justify`, `gap`, `col_gap`, `row_gap`, `padding`, `layer`, `port_labels`, `depth`, `wall`, `shadow`, `chrome`, `mono`, `radius`, `divider`                             |

## Valid Enum Values

| Enum                 | Allowed Values                                                                                              |
| :------------------- | :---------------------------------------------------------------------------------------------------------- |
| **ANSI Colors**      | `black`, `red`, `green`, `yellow`, `blue`, `magenta`, `cyan`, `white`, `accent` (or safe CSS color literal) |
| **Themes**           | `cosmofi` (default), `catppuccin`, `tokyo-night`, `nord`, `gruvbox`, `rose-pine`, `dracula`, `solarized`    |
| **Variants**         | `draft` (default), `sketch`, `technical`, `minimal`                                                         |
| **Projections**      | `plan` (default), `iso`                                                                                     |
| **Grid Modes**       | `plan`, `iso`, `none` (optional `dashed` modifier on `@grid iso dashed`)                                    |
| **Iso Planes**       | `xy` (default floor), `xz` (upright front-left), `yz` (upright front-right)                                 |
| **Wall Styles**      | `solid` (default), `dots`, `layered`                                                                        |
| **Shadows**          | `none` (default), `dots`, `soft`                                                                            |
| **Chrome**           | `none` (default), `window`                                                                                  |
| **Radius**           | `default`, `sharp`, `pill`, or non-negative `number` (pixels)                                               |
| **Fills**            | `none` (default), `hatch`, `dots`, `grid`, `solid`, `accent`, `lines`                                       |
| **Borders**          | `dashed` (default on `group`), `solid`, `none`                                                              |
| **Axis Directions**  | `lr` (default horizontal), `tb` (vertical)                                                                  |
| **Wire Styles**      | `line` (default), `dashed`, `dotted`, `signal`                                                              |
| **Wire Mid Markers** | `dot`, `chevron`                                                                                            |
| **Wire End Markers** | `none`, `arrow`, `dot`                                                                                      |
| **Sides (`#`)**      | `n`, `e`, `s`, `w` (or `#<tick>` / `#<stop>` on `axis` targets)                                             |
| **Note Sides**       | `n`, `ne`, `e`, `se`, `s`, `sw`, `w`, `nw`                                                                  |
