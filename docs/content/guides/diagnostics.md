+++
title = "Diagnostics & Agent Loop"
description = "Actionable LF1xxx–LF3xxx compiler diagnostics, caret snippets, Levenshtein hints, machine-applicable applyFix patches, and IR analysis metadata."
+++

# Diagnostics & Agent Loop

Lineform ships a compiler-grade frontend designed so **both humans and coding agents** immediately see what went wrong and how to fix it — without guessing or trial-and-error rerenders.

Every error and warning includes:

- A stable diagnostic code (`LF1xxx`, `LF2xxx`, or `LF3xxx`)
- Exact 1-based line/column `Span` computed in $O(\log N)$ via `LineIndex`
- A Rust/Oxc-style caret-underlined snippet via `formatDiagnostic`
- Bounded Levenshtein / alias hints (`did you mean 'technical'?`)
- Optional machine-applicable `FixSuggestion` byte-range edits runnable via `applyFix`

## Diagnostic Code Reference

### Lexical & Parse Errors (`LF1xxx`)

| Code     | Meaning                                                                 | Typical Fix Suggestion                  |
| :------- | :---------------------------------------------------------------------- | :-------------------------------------- |
| `LF1001` | Unterminated string literal                                             | Close missing `"` quote                 |
| `LF1002` | Unexpected character / malformed token                                  | Remove or escape invalid token          |
| `LF1010` | Unknown keyword or node kind                                            | Closest valid shape or layout keyword   |
| `LF1011` | Missing expected token (target, title, coordinate)                      | Insert required argument                |
| `LF1012` | Invalid enum value (`variant`, `theme`, `fill`, `dir`, `side`, `color`) | Closest valid enum or alias replacement |
| `LF1013` | Unknown attribute name on node or wire                                  | Closest valid attribute name            |
| `LF1014` | Attribute value type mismatch (string, number, boolean, list, port)     | Show expected literal shape             |
| `LF1015` | Unclosed `{ ... }` block                                                | Insert closing `}`                      |

### Semantic & Graph Errors (`LF2xxx`)

| Code     | Meaning                                                                       | Typical Fix Suggestion                           |
| :------- | :---------------------------------------------------------------------------- | :----------------------------------------------- |
| `LF2001` | Duplicate node ID in the same scope (includes related first-declaration span) | Rename duplicate node                            |
| `LF2002` | Ambiguous short ID shared across multiple groups                              | Replace with fully scoped ID (e.g. `primary.db`) |
| `LF2003` | Unknown node reference in wire, dim, note, mark, or step                      | Closest declared node ID via Levenshtein         |
| `LF2004` | Unknown port ID on target node                                                | Closest declared port on that node               |
| `LF2005` | Unknown layer ID referenced by node or wire                                   | Closest declared `layer` ID                      |
| `LF2006` | Cyclic relative-anchor dependency in `manual` layout                          | Break cycle in `right_of` / `below` chain        |
| `LF2007` | Unknown relative-anchor target node                                           | Closest sibling node ID                          |
| `LF2008` | Invalid `sequence` participant or message reference                           | Declare participant in sequence block            |
| `LF2009` | Invalid `lanes` `bar`/`region` range (`from >= to`)                           | Ensure `from < to` within domain                 |

### IR Optimization & Layout Hints (`LF3xxx`)

Non-fatal warnings emitted to help keep large schematics clean and fast:

| Code     | Meaning                                                       |
| :------- | :------------------------------------------------------------ |
| `LF3001` | Disconnected wireable node with no incoming or outgoing wires |
| `LF3002` | Empty container with no child nodes                           |
| `LF3003` | Unused declared `layer` (no nodes or wires assigned)          |
| `LF3004` | Overlapping non-group siblings in `manual` layout             |
| `LF3005` | Duplicate wire between the same endpoints and layer           |

## Self-Healing Agent Loop

Because every auto-fixable diagnostic carries exact `{ start, end, replacement }` spans in `FixSuggestion`, an editor or AI agent can apply fixes deterministically in a single pass:

```ts [self-heal.ts]
import { applyFix, compileLineform, formatDiagnostic } from 'lineform'

let source = `
variant technicl
row gap=2 {
  api: box "API" ports=[in, db]
  postgres: store "Postgres"
}
api.sq -> postgre "query"
`

let result = compileLineform(source)

if (!result.ok) {
  for (const diag of result.diagnostics) {
    console.error(formatDiagnostic(diag, source))
    if (diag.fix) {
      source = applyFix(source, diag.fix)
    }
  }
  result = compileLineform(source) // heals typo variant, port, and target
}
```

Formatted diagnostic output looks like:

```text
error[LF1012]: invalid variant 'technicl'
 --> diagram.lf:2:9
  |
2 | variant technicl
  |         ^^^^^^^^
  = hint: did you mean 'technical'?
  = fix: replace with 'technical'
```

## Semantic IR Analysis Metadata

Even before layout runs, `analyzeLineform` computes a structured `LineformAnalysis` summary on every diagram so hosts and bundlers can optimize CSS, hydration, and routing:

```lineform
title "IR Analysis Flow"

row gap=2 align=center {
  ir: record "LineformAnalysis" color=blue badge="IR HINTS" fields=[
    "staticOnly: skip hydration",
    "usedPatterns: emit only used defs",
    "usedMarkers: minimal <defs>",
    "routingComplexity: fast vs A*"
  ]
  svg: box "Minimal SVG" accent
  hyd: box "Zero-JS or Svelte 5" color=green
}

ir.e -> svg "prune defs"
ir.e -> hyd "tree-shake"
```

::callout
+++
type = "info"
title = "Strict build validation in Prophecy"
+++
Running `prophecy check --strict` compiles every fenced ` ```lineform ` block in your documentation site and fails CI immediately with `formatDiagnostic` caret output if any diagram contains an error.
::
