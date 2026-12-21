/**
 * Fast bounded Levenshtein edit distance and closest-candidate lookup for
 * compiler "did you mean ...?" diagnostics and fix suggestions.
 */

function cell_value(
  prev: readonly number[],
  curr: readonly number[],
  j: number,
  cost: number,
): number {
  const del = (prev[j] ?? 0) + 1
  const ins = (curr[j - 1] ?? 0) + 1
  const sub = (prev[j - 1] ?? 0) + cost
  return Math.min(del, Math.min(ins, sub))
}

function fill_row(
  prev: readonly number[],
  curr: number[],
  aChar: number,
  b: string,
  rowIdx: number,
): number {
  curr[0] = rowIdx
  let rowMin = rowIdx
  for (let j = 1; j <= b.length; j += 1) {
    const cost = aChar === b.charCodeAt(j - 1) ? 0 : 1
    const val = cell_value(prev, curr, j, cost)
    curr[j] = val
    rowMin = Math.min(rowMin, val)
  }
  return rowMin
}

function compute_distance_rows(
  a: string,
  b: string,
  maxDist: number,
): number {
  let prev = Array.from({ length: b.length + 1 }, (_, idx) => idx)
  let curr = Array.from({ length: b.length + 1 }, () => 0)

  for (let i = 1; i <= a.length; i += 1) {
    const rowMin = fill_row(prev, curr, a.charCodeAt(i - 1), b, i)
    if (rowMin > maxDist) return maxDist + 1
    const swap = prev
    prev = curr
    curr = swap
  }
  return prev[b.length] ?? maxDist + 1
}

/**
 * Computes the Levenshtein edit distance between `a` and `b`, returning
 * `maxDist + 1` early whenever the distance provably exceeds `maxDist`.
 */
export function boundedLevenshtein(
  a: string,
  b: string,
  maxDist: number,
): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1
  return compute_distance_rows(a, b, maxDist)
}

function default_max_distance(length: number): number {
  if (length <= 2) return 1
  if (length <= 5) return 2
  return Math.min(4, Math.floor(length / 2))
}

/**
 * Finds the closest matching candidate to `input` within `maxDist` edits
 * (case-insensitive tie-breaking, preferring exact lowercase matches).
 */
export function findClosest(
  input: string,
  candidates: Iterable<string>,
  maxDist = default_max_distance(input.length),
): string | undefined {
  const needle = input.toLowerCase()
  let best: string | undefined
  let bestDist = maxDist + 1

  for (const candidate of candidates) {
    const dist = boundedLevenshtein(
      needle,
      candidate.toLowerCase(),
      maxDist,
    )
    if (dist < bestDist) {
      bestDist = dist
      best = candidate
    }
  }

  return best
}
