/**
 * Structured compiler, validator, and layout diagnostics with
 * Rust/Oxc-style source snippet rendering and machine-applicable fix
 * suggestions.
 */

import { LineIndex } from './span'
import type { Span } from './span'

export type Severity = 'error' | 'warning' | 'hint'

/**
 * A concrete text replacement that resolves or improves a diagnostic.
 */
export interface FixSuggestion {
  readonly message: string
  readonly span: Span
  readonly replacement: string
}

/**
 * A secondary source location linked to a diagnostic.
 */
export interface RelatedInfo {
  readonly message: string
  readonly span: Span
}

/**
 * A structured diagnostic emitted by lexing, parsing, semantic analysis,
 * layout, or routing.
 */
export interface Diagnostic {
  readonly code: string
  readonly severity: Severity
  readonly message: string
  readonly span?: Span
  readonly hint?: string
  readonly fix?: FixSuggestion
  readonly related?: readonly RelatedInfo[]
}

/**
 * Applies a single {@link FixSuggestion} to a source string.
 */
export function applyFix(source: string, fix: FixSuggestion): string {
  const before = source.slice(0, fix.span.start.offset)
  const after = source.slice(fix.span.end.offset)
  return `${before}${fix.replacement}${after}`
}

/**
 * Returns `true` when any diagnostic has `'error'` severity.
 */
export function hasErrors(diagnostics: readonly Diagnostic[]): boolean {
  return diagnostics.some((diag) => diag.severity === 'error')
}

function format_location(span: Span): string {
  const { line, col } = span.start
  return span.source ? `${span.source}:${line}:${col}` : `${line}:${col}`
}

function max_related_line(
  related: readonly RelatedInfo[] | undefined,
): number {
  let max = 1
  if (!related) return max
  for (const rel of related) {
    max = Math.max(max, rel.span.start.line)
  }
  return max
}

function compute_gutter_width(diag: Diagnostic): number {
  const primary = diag.span?.start.line ?? 1
  const fixLine = diag.fix?.span.start.line ?? 1
  const relatedLine = max_related_line(diag.related)
  return String(Math.max(primary, fixLine, relatedLine)).length
}

function caret_length(span: Span, lineLength: number): number {
  const startCol = Math.max(1, span.start.col)
  if (span.end.line === span.start.line) {
    return Math.max(1, span.end.col - startCol)
  }
  return Math.max(1, lineLength - (startCol - 1))
}

function render_snippet(
  span: Span,
  index: LineIndex,
  gutter: number,
  marker: string,
  note?: string,
): string[] {
  const { line, col } = span.start
  const text = index.lineText(line)
  const pad = ' '.repeat(gutter)
  const num = String(line).padStart(gutter, ' ')
  const lead = ' '.repeat(Math.max(0, col - 1))
  const carets = marker.repeat(caret_length(span, text.length))
  const suffix = note ? ` ${note}` : ''
  return [
    `${pad} |`,
    `${num} | ${text}`,
    `${pad} | ${lead}${carets}${suffix}`,
  ]
}

function render_related(
  related: readonly RelatedInfo[],
  index: LineIndex | undefined,
  gutter: number,
): string[] {
  const pad = ' '.repeat(gutter)
  const out: string[] = []
  for (const rel of related) {
    out.push(`${pad}--> ${format_location(rel.span)}`)
    if (index) {
      out.push(...render_snippet(rel.span, index, gutter, '-', rel.message))
    } else {
      out.push(`${pad} = note: ${rel.message}`)
    }
  }
  return out
}

function render_fix_preview(
  fix: FixSuggestion,
  source: string | undefined,
  gutter: number,
): string[] {
  const pad = ' '.repeat(gutter)
  const out = [`${pad} = fix: ${fix.message}`]
  if (source === undefined) return out
  const patched = applyFix(source, fix)
  const patchedIndex = new LineIndex(patched)
  const lineNum = fix.span.start.line
  const num = String(lineNum).padStart(gutter, ' ')
  out.push(`${num} | ${patchedIndex.lineText(lineNum)}`)
  return out
}

function render_primary(
  span: Span | undefined,
  index: LineIndex | undefined,
  gutter: number,
): string[] {
  if (!span) return []
  const pad = ' '.repeat(gutter)
  const out = [`${pad}--> ${format_location(span)}`]
  if (index) {
    out.push(...render_snippet(span, index, gutter, '^'))
  }
  return out
}

function render_hint(hint: string | undefined, gutter: number): string[] {
  if (!hint) return []
  return [`${' '.repeat(gutter)} = hint: ${hint}`]
}

function render_fix_section(
  fix: FixSuggestion | undefined,
  source: string | undefined,
  gutter: number,
): string[] {
  if (!fix) return []
  return render_fix_preview(fix, source, gutter)
}

/**
 * Formats a {@link Diagnostic} as a Rust/Oxc-style annotated snippet with
 * line numbers, caret underlines, hints, related locations, and a fix
 * preview when source text is available.
 */
export function formatDiagnostic(
  diag: Diagnostic,
  source?: string,
): string {
  const gutter = compute_gutter_width(diag)
  const index = source === undefined ? undefined : new LineIndex(source)
  const lines = [
    `${diag.severity}[${diag.code}]: ${diag.message}`,
    ...render_primary(diag.span, index, gutter),
    ...render_related(diag.related ?? [], index, gutter),
    ...render_hint(diag.hint, gutter),
    ...render_fix_section(diag.fix, source, gutter),
  ]
  return lines.join('\n')
}
