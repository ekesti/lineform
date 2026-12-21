/**
 * XSS-safe XML escaping, URL sanitization, and compact SVG attribute
 * formatting helpers.
 */

const XML_ESCAPE_MAP: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

/**
 * Escapes XML special characters for safe interpolation into SVG text nodes
 * and quoted attribute values.
 */
export function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => XML_ESCAPE_MAP[ch] ?? ch)
}

function is_safe_protocol(trimmed: string): boolean {
  if (/^([#/]|\.\.?\/)/.test(trimmed)) return true
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*:)/.exec(trimmed)
  if (!schemeMatch) return true
  return SAFE_PROTOCOLS.has((schemeMatch[1] ?? '').toLowerCase())
}

/**
 * Validates and sanitizes an `href` string so dangerous schemes like
 * `javascript:` or `data:` are never emitted into SVG markup.
 */
export function sanitizeHref(href: string | undefined): string | undefined {
  if (!href) return undefined
  const trimmed = href.trim()
  if (trimmed.length === 0) return undefined
  return is_safe_protocol(trimmed) ? trimmed : undefined
}

/**
 * Joins base CSS class names with conditionally active modifiers.
 */
export function classNames(
  base: readonly string[],
  flags: readonly (readonly [string, boolean])[],
): string {
  const out = [...base]
  for (const [name, active] of flags) {
    if (active) out.push(name)
  }
  return out.join(' ')
}

/**
 * Sanitizes an SVG `<defs>` ID prefix to valid XML NCName-safe characters.
 */
export function sanitizeIdPrefix(prefix: string | undefined): string {
  const raw = prefix?.trim() ?? 'lf'
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-')
  if (cleaned.length === 0) return 'lf'
  return /^[a-zA-Z_]/.test(cleaned) ? cleaned : `lf-${cleaned}`
}

/**
 * Formats a number to at most 2 decimal places without trailing zeroes.
 */
export function fmt(value: number): string {
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

/**
 * Formats a dictionary of optional XML attributes as a leading-space
 * attribute string with escaped values.
 */
export function formatAttrs(
  entries: Readonly<Record<string, string | number | undefined>>,
): string {
  const parts: string[] = []
  for (const [key, val] of Object.entries(entries)) {
    if (val !== undefined) {
      parts.push(`${key}="${escapeXml(String(val))}"`)
    }
  }
  return parts.length === 0 ? '' : ` ${parts.join(' ')}`
}
