/**
 * Built-in ANSI color theme registry with Cosmofi (Starfield dark /
 * Daybreak light) as default plus 7 curated terminal/editor themes, custom
 * theme creation, and CSS token generation.
 */

import {
  ANSI_COLORS,
  DEFAULT_THEME_NAME,
  isAnsiColor,
  isSafeCssColor,
} from '../ir/color'
import type { AnsiColor, BuiltinThemeName, ColorValue } from '../ir/color'

export type ThemeAccent = AnsiColor | (string & {})

/**
 * 8-color ANSI palette for a single color scheme (`light` or `dark`).
 */
export interface ThemePalette {
  readonly black: string
  readonly red: string
  readonly green: string
  readonly yellow: string
  readonly blue: string
  readonly magenta: string
  readonly cyan: string
  readonly white: string
  readonly accent?: ThemeAccent
}

/**
 * Complete dual-scheme Blueprint ANSI color theme.
 */
export interface BlueprintTheme {
  readonly name: string
  readonly dark: ThemePalette
  readonly light: ThemePalette
  readonly accent?: ThemeAccent
}

/**
 * 8 curated built-in Blueprint ANSI color themes, defaulting to `cosmofi`.
 */
export const BLUEPRINT_THEMES: Readonly<
  Record<BuiltinThemeName, BlueprintTheme>
> = {
  'cosmofi': {
    name: 'cosmofi',
    accent: 'magenta',
    dark: {
      black: '#92918B',
      red: '#DC8789',
      green: '#A0A77B',
      yellow: '#BD9976',
      blue: '#A19EC2',
      magenta: '#C88DA5',
      cyan: '#7DAD96',
      white: '#C1BFB3',
      accent: 'magenta',
    },
    light: {
      black: '#6E6D68',
      red: '#9A5255',
      green: '#6A7038',
      yellow: '#8D6135',
      blue: '#696685',
      magenta: '#975172',
      cyan: '#4C7663',
      white: '#535248',
      accent: 'magenta',
    },
  },
  'catppuccin': {
    name: 'catppuccin',
    accent: 'magenta',
    dark: {
      black: '#7F849C',
      red: '#F38BA8',
      green: '#A6E3A1',
      yellow: '#F9E2AF',
      blue: '#89B4FA',
      magenta: '#CBA6F7',
      cyan: '#94E2D5',
      white: '#CDD6F4',
      accent: 'magenta',
    },
    light: {
      black: '#6C6F85',
      red: '#D20F39',
      green: '#40A02B',
      yellow: '#DF8E1D',
      blue: '#1E66F5',
      magenta: '#8839EF',
      cyan: '#179299',
      white: '#4C4F69',
      accent: 'magenta',
    },
  },
  'tokyo-night': {
    name: 'tokyo-night',
    accent: 'blue',
    dark: {
      black: '#787C99',
      red: '#F7768E',
      green: '#9ECE6A',
      yellow: '#E0AF68',
      blue: '#7AA2F7',
      magenta: '#BB9AF7',
      cyan: '#7DCFFF',
      white: '#C0CAF5',
      accent: 'blue',
    },
    light: {
      black: '#6172B0',
      red: '#F52A65',
      green: '#587539',
      yellow: '#8C6C3E',
      blue: '#2E7DE9',
      magenta: '#9854F1',
      cyan: '#007197',
      white: '#3760BF',
      accent: 'blue',
    },
  },
  'nord': {
    name: 'nord',
    accent: 'cyan',
    dark: {
      black: '#7B88A1',
      red: '#BF616A',
      green: '#A3BE8C',
      yellow: '#EBCB8B',
      blue: '#81A1C1',
      magenta: '#B48EAD',
      cyan: '#88C0D0',
      white: '#ECEFF4',
      accent: 'cyan',
    },
    light: {
      black: '#4C566A',
      red: '#A5424C',
      green: '#5E7A48',
      yellow: '#9A7428',
      blue: '#4F7094',
      magenta: '#8B5E84',
      cyan: '#3C7A8C',
      white: '#2E3440',
      accent: 'cyan',
    },
  },
  'gruvbox': {
    name: 'gruvbox',
    accent: 'yellow',
    dark: {
      black: '#928374',
      red: '#FB4934',
      green: '#B8BB26',
      yellow: '#FABD2F',
      blue: '#83A598',
      magenta: '#D3869B',
      cyan: '#8EC07C',
      white: '#EBDBB2',
      accent: 'yellow',
    },
    light: {
      black: '#7C6F64',
      red: '#9D0006',
      green: '#79740E',
      yellow: '#B57614',
      blue: '#076678',
      magenta: '#8F3F71',
      cyan: '#427B58',
      white: '#3C3836',
      accent: 'yellow',
    },
  },
  'rose-pine': {
    name: 'rose-pine',
    accent: 'magenta',
    dark: {
      black: '#908CAA',
      red: '#EB6F92',
      green: '#9CCFD8',
      yellow: '#F6C177',
      blue: '#31748F',
      magenta: '#C4A7E7',
      cyan: '#EBBCBA',
      white: '#E0DEF4',
      accent: 'magenta',
    },
    light: {
      black: '#797593',
      red: '#B4637A',
      green: '#56949F',
      yellow: '#EA9D34',
      blue: '#286983',
      magenta: '#907AA9',
      cyan: '#D7827E',
      white: '#575279',
      accent: 'magenta',
    },
  },
  'dracula': {
    name: 'dracula',
    accent: 'magenta',
    dark: {
      black: '#6272A4',
      red: '#FF5555',
      green: '#50FA7B',
      yellow: '#F1FA8C',
      blue: '#BD93F9',
      magenta: '#FF79C6',
      cyan: '#8BE9FD',
      white: '#F8F8F2',
      accent: 'magenta',
    },
    light: {
      black: '#6C664B',
      red: '#CB3A2A',
      green: '#14710A',
      yellow: '#846E15',
      blue: '#644AC9',
      magenta: '#A3144D',
      cyan: '#036A96',
      white: '#1F1F1F',
      accent: 'magenta',
    },
  },
  'solarized': {
    name: 'solarized',
    accent: 'blue',
    dark: {
      black: '#657B83',
      red: '#DC322F',
      green: '#859900',
      yellow: '#B58900',
      blue: '#268BD2',
      magenta: '#D33682',
      cyan: '#2AA198',
      white: '#93A1A1',
      accent: 'blue',
    },
    light: {
      black: '#586E75',
      red: '#DC322F',
      green: '#859900',
      yellow: '#B58900',
      blue: '#268BD2',
      magenta: '#D33682',
      cyan: '#2AA198',
      white: '#073642',
      accent: 'blue',
    },
  },
}

/**
 * Resolves a theme name (checking `customThemes` first, then built-in
 * {@link BLUEPRINT_THEMES}), falling back to `cosmofi`.
 */
export function resolveTheme(
  name: string | undefined,
  customThemes?: Readonly<Record<string, BlueprintTheme>>,
): BlueprintTheme {
  if (name !== undefined) {
    const custom = customThemes?.[name]
    if (custom) return custom
    if (Object.hasOwn(BLUEPRINT_THEMES, name)) {
      return BLUEPRINT_THEMES[name as BuiltinThemeName]
    }
  }
  return BLUEPRINT_THEMES[DEFAULT_THEME_NAME]
}

/**
 * Partial override input accepted by {@link createTheme}.
 */
export interface CreateThemeOverrides {
  readonly name: string
  readonly dark?: Partial<ThemePalette>
  readonly light?: Partial<ThemePalette>
  readonly accent?: ThemeAccent
}

/**
 * Creates a custom {@link BlueprintTheme} by extending an existing built-in
 * theme (defaulting to `cosmofi`).
 */
export function createTheme(
  overrides: CreateThemeOverrides,
  base: BuiltinThemeName = DEFAULT_THEME_NAME,
): BlueprintTheme {
  const parent = BLUEPRINT_THEMES[base]
  return {
    name: overrides.name,
    accent: overrides.accent ?? parent.accent,
    dark: { ...parent.dark, ...overrides.dark },
    light: { ...parent.light, ...overrides.light },
  }
}

function accent_expr(raw: ThemeAccent | undefined): string {
  if (raw === undefined) return 'var(--bp-ansi-magenta)'
  if (isAnsiColor(raw)) return `var(--bp-ansi-${raw})`
  return isSafeCssColor(raw) ? raw.trim() : 'var(--bp-ansi-magenta)'
}

function scheme_accent_expr(
  theme: BlueprintTheme,
  scheme: 'light' | 'dark',
): string {
  return accent_expr(theme[scheme].accent ?? theme.accent)
}

function dual_accent_expr(theme: BlueprintTheme): string {
  const lightExpr = scheme_accent_expr(theme, 'light')
  const darkExpr = scheme_accent_expr(theme, 'dark')
  return lightExpr === darkExpr
    ? lightExpr
    : `light-dark(${lightExpr}, ${darkExpr})`
}

function light_dark_decls(theme: BlueprintTheme): string[] {
  const lines = ANSI_COLORS.map(
    (name) =>
      `  --bp-ansi-${name}: light-dark(${theme.light[name]}, ${theme.dark[name]});`,
  )
  lines.push(`  --_accent: var(--bp-accent, ${dual_accent_expr(theme)});`)
  return lines
}

function scheme_decls(
  theme: BlueprintTheme,
  scheme: 'light' | 'dark',
): string[] {
  const palette = theme[scheme]
  const lines = ANSI_COLORS.map(
    (name) => `  --bp-ansi-${name}: ${palette[name]};`,
  )
  lines.push(
    `  --_accent: var(--bp-accent, ${scheme_accent_expr(theme, scheme)});`,
  )
  return lines
}

/**
 * Resolves a diagram-level `accent` override into an inline `--_accent:...`
 * CSS declaration, returning `undefined` when invalid or unset.
 */
export function resolveAccentStyleDecl(
  accent: ColorValue | undefined,
): string | undefined {
  if (accent === undefined || accent === 'accent') return undefined
  if (isAnsiColor(accent)) return `--_accent:var(--bp-ansi-${accent})`
  return isSafeCssColor(accent) ? `--_accent:${accent.trim()}` : undefined
}

function theme_selectors(name: string, isDefault: boolean) {
  const attr = `.bp-svg[data-bp-theme="${name}"]`
  if (!isDefault) {
    return {
      base: attr,
      light: `:root[data-theme="light"] ${attr},\n[data-theme="light"] ${attr}`,
      darkMedia: `  :root:not([data-theme="light"]) ${attr}`,
      darkAttr: `:root[data-theme="dark"] ${attr},\n[data-theme="dark"] ${attr}`,
    }
  }
  return {
    base: `.bp-svg,\n${attr}`,
    light: `:root[data-theme="light"] .bp-svg,\n[data-theme="light"] .bp-svg,\n:root[data-theme="light"] ${attr},\n[data-theme="light"] ${attr}`,
    darkMedia: `  :root:not([data-theme="light"]) .bp-svg,\n  :root:not([data-theme="light"]) ${attr}`,
    darkAttr: `:root[data-theme="dark"] .bp-svg,\n[data-theme="dark"] .bp-svg,\n:root[data-theme="dark"] ${attr},\n[data-theme="dark"] ${attr}`,
  }
}

/**
 * Generates CSS variable rules for a single {@link BlueprintTheme}
 * supporting `light-dark()`, `prefers-color-scheme: dark`, and
 * `:root[data-theme="dark"]` / `[data-theme="light"]` selectors.
 */
export function renderThemeCss(
  theme: BlueprintTheme,
  isDefault = false,
): string {
  const sel = theme_selectors(theme.name, isDefault)
  const baseBody = light_dark_decls(theme).join('\n')
  const lightBody = scheme_decls(theme, 'light').join('\n')
  const darkBody = scheme_decls(theme, 'dark').join('\n')
  const darkMediaBody = scheme_decls(theme, 'dark')
    .map((line) => `  ${line}`)
    .join('\n')

  return [
    `${sel.base} {\n${baseBody}\n}`,
    `${sel.light} {\n  color-scheme: light;\n${lightBody}\n}`,
    `@media (prefers-color-scheme: dark) {\n${sel.darkMedia} {\n    color-scheme: dark;\n${darkMediaBody}\n  }\n}`,
    `${sel.darkAttr} {\n  color-scheme: dark;\n${darkBody}\n}`,
  ].join('\n\n')
}

/**
 * Pre-generated CSS rules for all 8 curated built-in themes.
 */
export const BUILTIN_THEMES_CSS = Object.values(BLUEPRINT_THEMES)
  .map((theme) => renderThemeCss(theme, theme.name === DEFAULT_THEME_NAME))
  .join('\n\n')
