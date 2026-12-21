import { config } from '@ekesti/prophecy'
import type { Config } from '@ekesti/prophecy'

type _ComarkPlugin = NonNullable<
  NonNullable<Config['markdown']>['comarkPlugins']
>[number]
type _Node = unknown
type _Element = [string, Record<string, unknown>, ..._Node[]]

function is_element(node: _Node): node is _Element {
  return Array.isArray(node) && typeof node[0] === 'string'
}

function source_badge(
  attrs: Readonly<Record<string, unknown>>,
): string | undefined {
  const parts = [attrs.variant, attrs.theme].filter(
    (value): value is string =>
      typeof value === 'string' && value.length > 0,
  )

  return parts.length > 0 ? parts.join(' · ') : undefined
}

function wrap_lineform(el: _Element): _Element {
  const [, attrs] = el
  const source = typeof attrs.source === 'string' ? attrs.source.trim() : ''

  if (!source) return el
  const badge = source_badge(attrs)
  const sourceTabAttrs: Record<string, unknown> = {
    label: 'Source',
    value: 'source',
  }

  if (badge) sourceTabAttrs.badge = badge
  return [
    'tabs',
    { label: 'Diagram view' },
    ['tab', { label: 'Diagram', value: 'diagram' }, el],
    [
      'tab',
      sourceTabAttrs,
      [
        'pre',
        { language: 'lineform' },
        ['code', { class: 'language-lineform' }, source],
      ],
    ],
  ]
}

const SKIP_CONTAINERS: ReadonlySet<string> = new Set([
  'hero',
  'chapter',
  'tabs',
])

function transform_nodes(nodes: _Node[]): void {
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]

    if (!is_element(node)) continue
    if (SKIP_CONTAINERS.has(node[0])) continue
    if (node[0] === 'lineform') {
      nodes[i] = wrap_lineform(node)
      continue
    }
    const children = node.slice(2)

    transform_nodes(children)
    node.splice(2, node.length - 2, ...children)
  }
}

const lineform_source_tabs: _ComarkPlugin = {
  name: 'lineform-source-tabs',
  post(state) {
    transform_nodes(state.tree.nodes)
  },
}

export default config({
  markdown: {
    comarkPlugins: [lineform_source_tabs],
  },
})
