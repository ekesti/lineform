/**
 * ANSI color palette model, safe CSS color literal validation, and SVG
 * class/style/marker helpers shared across IR, DSL, analyzer, and
 * renderer.
 */

export const ANSI_COLORS = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
] as const

export type AnsiColor = (typeof ANSI_COLORS)[number]

export type ColorName = AnsiColor | 'accent'

export type ColorValue = ColorName | (string & {})

export const BUILTIN_THEME_NAMES = [
  'cosmofi',
  'catppuccin',
  'tokyo-night',
  'nord',
  'gruvbox',
  'rose-pine',
  'dracula',
  'solarized',
] as const

export type BuiltinThemeName = (typeof BUILTIN_THEME_NAMES)[number]

export const DEFAULT_THEME_NAME: BuiltinThemeName = 'cosmofi'

export const ANSI_COLOR_SET: ReadonlySet<AnsiColor> = new Set(ANSI_COLORS)

export const COLOR_NAMES: ReadonlySet<ColorName> = new Set([
  ...ANSI_COLORS,
  'accent',
])

export const BUILTIN_THEME_SET: ReadonlySet<BuiltinThemeName> = new Set(
  BUILTIN_THEME_NAMES,
)

export const COLOR_ALIASES: Readonly<Record<string, AnsiColor>> = {
  purple: 'magenta',
  violet: 'magenta',
  pink: 'magenta',
  fuchsia: 'magenta',
  orange: 'yellow',
  amber: 'yellow',
  gold: 'yellow',
  teal: 'cyan',
  aqua: 'cyan',
  turquoise: 'cyan',
  gray: 'black',
  grey: 'black',
  slate: 'black',
  indigo: 'blue',
  navy: 'blue',
  lime: 'green',
  emerald: 'green',
  crimson: 'red',
  coral: 'red',
}

const UNSAFE_CSS_RE = /[;"'<>{\\}]|\r|\n|url\s*\(|expression\s*\(/i
const HEX_COLOR_RE =
  /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const SIMPLE_FN_RE =
  /^(?:rgba?|hsla?|oklch|oklab)\(\s*[0-9a-zA-Z.%+\-,/\s]+\)$/i
const COLOR_MIX_RE = /^color-mix\(\s*in\s+[a-zA-Z0-9\s-]+,.+\)$/i
const CSS_VAR_RE = /^var\(\s*--[a-zA-Z0-9_-]+(?:\s*,.+)?\)$/

/**
 * Returns `true` when `value` is one of the 8 standard ANSI color names.
 */
export function isAnsiColor(value: string): value is AnsiColor {
  return ANSI_COLOR_SET.has(value as AnsiColor)
}

/**
 * Returns `true` when `value` is an ANSI color name or `'accent'`.
 */
export function isColorName(value: string): value is ColorName {
  return COLOR_NAMES.has(value as ColorName)
}

function has_balanced_parens(value: string): boolean {
  let depth = 0
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i]
    if (ch === '(') depth += 1
    else if (ch === ')') depth -= 1
    if (depth < 0) return false
  }
  return depth === 0
}

function matches_css_color_syntax(trimmed: string): boolean {
  return (
    HEX_COLOR_RE.test(trimmed) ||
    SIMPLE_FN_RE.test(trimmed) ||
    COLOR_MIX_RE.test(trimmed) ||
    CSS_VAR_RE.test(trimmed)
  )
}

/**
 * Validates that `value` is a safe CSS color literal (`#hex`, `rgb()`,
 * `rgba()`, `hsl()`, `hsla()`, `oklch()`, `oklab()`, `color-mix()`, or
 * `var(--...)`) with zero CSS injection characters.
 */
export function isSafeCssColor(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed.length === 0 || UNSAFE_CSS_RE.test(trimmed)) return false
  if (!has_balanced_parens(trimmed)) return false
  return matches_css_color_syntax(trimmed)
}

/**
 * Returns `true` when `value` is either a valid {@link ColorName} or a
 * validated safe CSS color literal.
 */
export function isValidColorValue(value: string): boolean {
  const trimmed = value.trim()
  return isColorName(trimmed) || isSafeCssColor(trimmed)
}

/**
 * Resolves the effective {@link ColorValue} from an explicit `color` and the
 * `[accent]` shorthand boolean flag.
 */
export function resolveColor(
  color: ColorValue | undefined,
  accent: boolean,
): ColorValue | undefined {
  if (color !== undefined) return color
  return accent ? 'accent' : undefined
}

/**
 * Returns the CSS class name for a named color (`color-<name>`), or
 * `undefined` when uncolored or using a custom CSS color literal.
 */
export function colorClass(
  color: ColorValue | undefined,
  accent = false,
): string | undefined {
  const resolved = resolveColor(color, accent)
  return resolved !== undefined && isColorName(resolved)
    ? `color-${resolved}`
    : undefined
}

/**
 * Returns an inline `--_color:<literal>` CSS declaration when `color` is a
 * validated custom CSS color literal, or `undefined` for named/unset
 * colors.
 */
export function colorStyleDeclaration(
  color: ColorValue | undefined,
  accent = false,
): string | undefined {
  const resolved = resolveColor(color, accent)
  if (resolved === undefined || isColorName(resolved)) return undefined
  return isSafeCssColor(resolved)
    ? `--_color:${resolved.trim()}`
    : undefined
}

/**
 * Appends `is-accent`, `has-color`, and `color-<name>` classes to a base
 * class array when applicable.
 */
export function withColorClasses(
  base: readonly string[],
  color: ColorValue | undefined,
  accent: boolean,
): string[] {
  const out = [...base]
  const resolved = resolveColor(color, accent)
  if (accent || resolved === 'accent') out.push('is-accent')
  if (resolved === undefined) return out
  out.push('has-color')
  if (isColorName(resolved)) out.push(`color-${resolved}`)
  return out
}

function hash_color_id(value: string): string {
  let hash = 2_166_136_261
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16_777_619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/**
 * Returns the deterministic SVG `<marker>` ID suffix for a color value
 * (`arrow`, `arrow-accent`, `arrow-red`, or `arrow-c-<hash>` for custom CSS
 * color literals).
 */
export function colorMarkerSuffix(color: ColorValue | undefined): string {
  if (color === undefined) return 'arrow'
  if (isColorName(color)) return `arrow-${color}`
  return `arrow-c-${hash_color_id(color.trim())}`
}

/**
 * Joins optional inline CSS style fragments with `;`, omitting `undefined`
 * entries.
 */
export function joinStyleDecls(
  ...decls: readonly (string | undefined)[]
): string | undefined {
  const active = decls.filter(
    (entry): entry is string => entry !== undefined && entry.length > 0,
  )
  return active.length > 0 ? active.join(';') : undefined
}
