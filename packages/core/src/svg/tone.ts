/**
 * Semantic tone resolution and SVG class/marker helpers shared across
 * Blueprint shapes, groups, wires, dimensions, marks, and sequence
 * elements.
 */

import type { Tone } from '../ir/index.ts'

/**
 * Resolves the effective semantic {@link Tone} from an explicit `tone` and
 * the legacy `accent` boolean flag.
 */
export function resolveTone(
  tone: Tone | undefined,
  accent: boolean,
): Tone | undefined {
  if (tone !== undefined) return tone
  return accent ? 'accent' : undefined
}

/**
 * Returns the CSS class name for a semantic tone (`tone-<name>`), or
 * `undefined` when untoned.
 */
export function toneClass(
  tone: Tone | undefined,
  accent = false,
): string | undefined {
  const resolved = resolveTone(tone, accent)
  return resolved ? `tone-${resolved}` : undefined
}

/**
 * Appends `is-accent` and `tone-<name>` classes to a base class array when
 * applicable.
 */
export function withToneClasses(
  base: readonly string[],
  tone: Tone | undefined,
  accent: boolean,
): string[] {
  const out = [...base]
  const resolved = resolveTone(tone, accent)
  if (accent || resolved === 'accent') out.push('is-accent')
  if (resolved) out.push(`tone-${resolved}`)
  return out
}
