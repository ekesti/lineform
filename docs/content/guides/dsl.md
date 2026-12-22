+++
title = "Syntax & Directives"
description = "Lexical rules, statement structure, top-level @ directives, reusable @style presets, unified id: kind declarations, snake_case attributes, and canonical formatting."
+++

# Syntax & Directives

Lineform is a single, unified drafting language for architecture schematics, data schemas, protocol packets, sequence diagrams, swimlane timelines, and 2.5D isometric stacks. Every diagram obeys one small, unambiguous grammar with zero keyword collisions and guaranteed idempotent formatting via `format(parse(src).spec)`.

## Lexical Structure & Statements

- **Line-oriented**: Statements end at a newline or optional `;`. Multiple statements may share a line when separated by `;`.
- **Comments**: Line comments begin with `//` and extend to the end of the line. (`#` is reserved exclusively for geometric side attachments such as `api#e`.)
- **Identifiers**: Start with `[A-Za-z_]` and continue with `[A-Za-z0-9_-]`. Hyphens are valid inside identifiers when followed by an identifier character (`auth-svc`, `v2-api`), so `a-1 -> b-2` lexes cleanly without quotes.
- **Strings**: Single- or double-quoted on a single line (`"API Gateway"`, `'v2'`). Supported escape sequences: `\n` (multi-line label breaks), `\t`, `\r`, `\"`, `\'`, and `\\`.
- **Numbers & points**: Integers and signed decimals (`0`, `1.5`, `-2.25`). Grid coordinates and sizes use two-element numeric tuples: `[x, y]`.
- **Lists & port objects**: Square brackets `[...]` are strictly list/point literals and may span multiple lines with optional trailing commas (`ports=[in, out,]`). Structured port entries use `{ id="http", side=w, label="443", along=0.5 }` with `=`.

```lineform
// Comments start with //
@title "Lexical & Statement Basics"
@variant technical

row gap=2.2 align=center {
  // Multi-line labels use \n inside strings
  edge-gw: box "Edge Gateway\nHTTP/3" color=blue
  core-api: box "Core API" sub="gRPC" accent
}

edge-gw -> core-api "forward"
```

## Top-Level `@` Directives

All document-level configuration and meta-declarations start with `@` and appear at the top level of the file. Prefixing directives with `@` eliminates every keyword collision: you can freely name nodes `step: box "Step"`, `layer: box "Layer"`, `note: box "Note"`, `grid: box "Grid"`, or `label: box "Label"` anywhere in your diagram.

```lineform
@title "Document Directives"
@caption "Rendered with technical margin ticks and cyan accent"
@variant technical
@theme cosmofi
@accent cyan
@seed 42
@port_labels

row gap=2.4 align=center {
  src: box "Source" ports=[out]
  dst: box "Sink" ports=[in]
}

src.out -> dst.in "events"
```

| Directive      | Syntax                                                                                                | Default       | Purpose                                                                  |
| :------------- | :---------------------------------------------------------------------------------------------------- | :------------ | :----------------------------------------------------------------------- |
| `@title`       | `@title "..."`                                                                                        | —             | Accessible `<title>` and fullscreen dialog heading                       |
| `@caption`     | `@caption "..."`                                                                                      | —             | Accessible fallback title and diagram caption metadata                   |
| `@variant`     | `@variant draft \| sketch \| technical \| minimal`                                                    | `draft`       | Visual rendering preset                                                  |
| `@theme`       | `@theme cosmofi \| catppuccin \| tokyo-night \| nord \| gruvbox \| rose-pine \| dracula \| solarized` | `cosmofi`     | Dual-scheme ANSI color theme (or registered custom theme)                |
| `@accent`      | `@accent <ansi-or-css>`                                                                               | theme default | Overrides the diagram's `accent` color token                             |
| `@projection`  | `@projection plan \| iso`                                                                             | `plan`        | Switches between 2D orthographic (`plan`) and 2.5D (`iso`)               |
| `@grid`        | `@grid plan \| iso \| none [dashed]`                                                                  | variant-based | Controls background paper grid (`@grid iso dashed` renders 30° diamonds) |
| `@symbol`      | `@symbol <name> path="<d>" [view_box="0 0 24 24"]`                                                    | —             | Declares a safe pure-DSL vector glyph for `icon=` / `art=` (`LF1016`)    |
| `@canvas`      | `@canvas [cols, rows]`                                                                                | auto-fit      | Minimum canvas floor in grid units                                       |
| `@origin`      | `@origin [x, y]`                                                                                      | `[0, 0]`      | Manual coordinate origin offset (especially for `iso` stacks)            |
| `@seed`        | `@seed <number>`                                                                                      | `1`           | Deterministic PRNG seed for `sketch` jitter                              |
| `@port_labels` | `@port_labels` or `@port_labels true \| false`                                                        | `true`        | Toggles display of port pin labels globally                              |
| `@style`       | `@style <name> { key=value ... }`                                                                     | —             | Declares a reusable style preset applied via `use=`                      |
| `@layer`       | `@layer <id> ["Label"] [visible=true \| false]`                                                       | —             | Declares a toggleable visibility layer chip                              |
| `@step`        | `@step [id] "<title>" focus=[...] wires=[...] layers=[...] caption="..."`                             | —             | Declares a walkthrough presentation slide                                |

::callout
+++
type = "tip"
title = "No bare directives"
+++
Old bare directives (`title "..."`, `variant ...`, `grid [...]`, `label "..."`, `layer ...`, `step ...`) are rejected with an automatic `@...` quick-fix suggestion (`LF1010`).
::

## Reusable `@style` Presets

Define shared styling once with `@style <name> { ... }` and apply one or more presets to any shape, container, wire, `dim`, `mark`, or `phase` using `use=<name>` or `use=[a, b]`:

- **Merge order**: Presets apply left-to-right (`use=[base, override]`), and any explicit attribute on the element always wins over preset values.
- **Supported preset keys**: `color`, `accent`, `fill`, `border`, `badge`, `style`, `curve`, `arrow`, `mid`, `start`, `end`, `align`, `justify`, `gap`, `col_gap`, `row_gap`, `padding`, `layer`, `port_labels`, `depth`, `wall`, `shadow`, `chrome`, `mono`, `radius`, and `divider`.
- **Safe validation**: Unknown preset names emit :hl[`LF2010`] with a per-item quick-fix that patches only the misspelled name inside `use=[...]`.

```lineform
@title "Composable @style Presets & Precedence"

@style svc { color=blue }
@style durable { color=green fill=hatch }
@style critical { badge="HOT" accent }
@style async { color=yellow style=dashed curve=smooth }

row gap=2.4 align=center {
  gw: box "Gateway" sub="HTTP/3" use=svc
  auth: box "Auth" use=[svc, critical]
  db: store "Postgres" use=durable
  audit: store "Audit Log" use=durable color=cyan
}

gw -> auth "verify"
auth -> db "commit"
auth -> audit "emit" use=async
```

## Unified Declarations & Scoped IDs

Every shape and every container uses **one** declaration pattern — no reversed `kind id` syntax and no `id=` attribute:

- **Named**: `<id>: <kind> ["Label"] [attrs...] [{ body }]`
- **Anonymous**: `<kind> ["Label"] [attrs...] [{ body }]`

```lineform
// Both shapes AND containers use id: kind
@title "Unified Prefix IDs Across Containers & Shapes"

row gap=2.4 align=center {
  edge: group "Edge" badge="TLS 1.3" {
    col gap=1 {
      waf: box "WAF" color=yellow
      auth: box "Auth" color=cyan
    }
    waf -> auth
  }
  core: group "Core" {
    api: box "API" accent
    db: store "Ledger" fill=hatch color=green
    api -> db "write"
  }
}

edge.auth -> core.api "JWT"
```

### Lexical Scoping Rules

Inside any named container (`group`, `row`, `col`, `lane`, etc.) or `plate`, children receive dot-scoped IDs (`edge.waf`, `core.db`). When resolving an endpoint reference:

1. **Current scope first**: A wire or annotation declared inside `edge` resolves `waf` to `edge.waf` automatically.
2. **Exact scoped ID**: `edge.waf` resolves directly from anywhere in the diagram.
3. **Unique short ID fallback**: If `waf` is unique across the entire diagram, bare `waf` resolves to `edge.waf`.
4. **Ambiguity protection**: If two scopes both declare `db` (`primary.db` and `replica.db`), referencing bare `db` outside both scopes emits :hl[`LF2002`] with an automatic scoped fix suggestion.

## Attributes, Flags & Casing

- **One syntax**: Space-separated `key=value` pairs (commas optional) and bare boolean flags (`accent`, `wrap`, `visible`, `port_labels`, `mono`, `divider`, `dashed`). Bracketed `[key=value]` wrappers are removed — brackets `[...]` always mean a list or `[x, y]` point.
- **Strict `snake_case`**: Multi-word keys are always `snake_case` (`col_span`, `row_span`, `col_gap`, `row_gap`, `port_labels`, `right_of`, `left_of`, `anchor_align`, `anchor_gap`). Writing camelCase emits :hl[`LF1013`] with a quick-fix to the `snake_case` key.
- **Per-kind validation**: Every shape and container validates its own allowed attributes (`LF1013`), and `{ ... }` bodies are only allowed on containers, `plate`, `record`, and `packet` (`LF1010`). See the complete [Grammar & Attribute Matrix](/reference).

## Canonical Formatting

Call `format(parse(src).spec)` to normalize indentation, `@` directive order, `id: kind` headers, structured blocks, and attribute ordering. The formatter is guaranteed byte-idempotent:

```ts
import { format, parse } from 'lineform'

const out = format(parse(source).spec)
console.assert(format(parse(out).spec) === out)
```
