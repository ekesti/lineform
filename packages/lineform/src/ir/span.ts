/**
 * Source positions, spans, and O(log N) line indexing for diagnostics and
 * AST nodes across DSL, JSON, and TypeScript inputs.
 */

/**
 * A location inside a source string.
 */
export interface Position {
  /**
   * 0-based UTF-16 code unit offset in the source text.
   */
  readonly offset: number
  /**
   * 1-based line number.
   */
  readonly line: number
  /**
   * 1-based column number.
   */
  readonly col: number
}

/**
 * Half-open `[start, end)` source span with an optional source name.
 */
export interface Span {
  readonly start: Position
  readonly end: Position
  readonly source?: string
}

function compute_line_starts(source: string): number[] {
  const starts: number[] = [0]
  let idx = source.indexOf('\n')
  while (idx !== -1) {
    starts.push(idx + 1)
    idx = source.indexOf('\n', idx + 1)
  }
  return starts
}

function trim_carriage_return(
  source: string,
  start: number,
  end: number,
): number {
  const isCr = end > start && source.charCodeAt(end - 1) === 13
  return isCr ? end - 1 : end
}

function clamp_offset(offset: number, max: number): number {
  if (offset <= 0) return 0
  if (offset >= max) return max
  return offset
}

/**
 * Precomputed line-start index enabling O(log N) offset-to-position lookups
 * and fast line extraction.
 */
export class LineIndex {
  readonly source: string
  private readonly lineStarts: readonly number[]

  constructor(source: string) {
    this.source = source
    this.lineStarts = compute_line_starts(source)
  }

  /**
   * Total number of lines in the indexed source text.
   */
  get lineCount(): number {
    return this.lineStarts.length
  }

  /**
   * Maps a 0-based character offset to its 1-based line and column.
   */
  positionAt(offset: number): Position {
    const clamped = clamp_offset(offset, this.source.length)
    const lineIdx = this.find_line_index(clamped)
    const lineStart = this.lineStarts[lineIdx] ?? 0
    return {
      offset: clamped,
      line: lineIdx + 1,
      col: clamped - lineStart + 1,
    }
  }

  /**
   * Builds a {@link Span} from two 0-based character offsets.
   */
  span(startOffset: number, endOffset: number, source?: string): Span {
    const start = this.positionAt(startOffset)
    const end = this.positionAt(Math.max(startOffset, endOffset))
    return source === undefined ? { start, end } : { start, end, source }
  }

  /**
   * Returns the `[start, end)` offsets of a 1-based line, excluding its
   * trailing `\n` or `\r\n`.
   */
  lineRange(line: number): readonly [number, number] {
    if (line < 1 || line > this.lineStarts.length) return [0, 0]
    const start = this.lineStarts[line - 1] ?? 0
    const nextStart = this.lineStarts[line]
    const rawEnd =
      nextStart === undefined ? this.source.length : nextStart - 1
    return [start, trim_carriage_return(this.source, start, rawEnd)]
  }

  /**
   * Extracts the text of a 1-based line without trailing line endings.
   */
  lineText(line: number): string {
    const [start, end] = this.lineRange(line)
    return this.source.slice(start, end)
  }

  private find_line_index(offset: number): number {
    let lo = 0
    let hi = this.lineStarts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      const start = this.lineStarts[mid] ?? 0
      if (start <= offset) {
        lo = mid
      } else {
        hi = mid - 1
      }
    }
    return lo
  }
}

/**
 * Merges two spans into the smallest span covering both.
 */
export function mergeSpans(a: Span, b: Span): Span {
  const start = a.start.offset <= b.start.offset ? a.start : b.start
  const end = a.end.offset >= b.end.offset ? a.end : b.end
  const source = a.source ?? b.source
  return source === undefined ? { start, end } : { start, end, source }
}
