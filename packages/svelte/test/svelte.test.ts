import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  createState,
  inspect,
  pin,
  snapshot,
  toggleLayer,
  trace,
} from 'lineform/interact'
import { compile } from 'svelte/compiler'
import { render } from 'svelte/server'

import { Lineform, Shot } from '#src'
import {
  computeInlineSvgWidth,
  findClickablePartId,
  findLineformTarget,
  formatZoomPercent,
  hasInspectorContent,
  resolveLabels,
  resolveLineformInput,
  rotateDragDelta,
  syncSvgClasses,
} from '#src/dom'
import type { ElementLike } from '#src/dom'
import InspectorBar from '#src/inspector-bar.svelte'

class MockElement implements ElementLike {
  readonly classes = new Set<string>()
  readonly attrs: Record<string, string>
  readonly children: MockElement[]

  constructor(
    attrs: Record<string, string> = {},
    children: MockElement[] = [],
  ) {
    this.attrs = attrs
    this.children = children
  }

  readonly classList = {
    toggle: (token: string, force?: boolean): boolean => {
      const next = force ?? !this.classes.has(token)
      if (next) this.classes.add(token)
      else this.classes.delete(token)
      return next
    },
  }

  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null
  }

  querySelectorAll(selector: string): Iterable<ElementLike> {
    const attr = selector.slice(1, -1)
    return this.children.filter((child) => attr in child.attrs)
  }
}

function make_target(
  attrs: Record<string, string>,
  inLink = false,
): EventTarget {
  return {
    closest(selector: string) {
      if (selector === 'a[href]') return inLink ? {} : null
      const attr = selector.slice(1, -1)
      if (attr in attrs) {
        return {
          getAttribute: (name: string) => attrs[name] ?? null,
        }
      }
      return null
    },
  } as unknown as EventTarget
}

describe('Lineform SSR — DSL source rendering', () => {
  test('renders nested auto-in-group-in-row DSL with unique defs prefixes', () => {
    const source = `
@title "Request Pipeline"
@variant draft

row gap=2 align=center {
  client: box "Client"
  edge: group "Edge" badge="TLS" {
    auto dir=tb gap=1 {
      waf: box "WAF"
      auth: box "Auth"
      waf -> auth
    }
  }
  api: store "API DB" fill=hatch
}

client -> edge.waf "HTTPS"
edge.auth -> api "SQL"
`
    const first = render(Lineform, {
      props: { source },
      idPrefix: 'one',
    })
    const second = render(Lineform, {
      props: { source },
      idPrefix: 'two',
    })

    expect(first.body).toContain('<figure')
    expect(first.body).toContain('<svg ')
    expect(first.body).toContain('data-lf-id="client"')
    expect(first.body).toContain('data-lf-id="edge.waf"')
    expect(first.body).toContain('data-lf-id="edge.auth"')
    expect(first.body).toContain('data-lf-id="api"')
    expect(first.body).toContain('data-lf-group="edge"')
    expect(first.body).toContain('data-lf-wire=')
    expect(first.body).toContain('.lf-svg')

    const prefix1 = first.body.match(/id="(lf-[^"]+)-arrow"/)?.[1]
    const prefix2 = second.body.match(/id="(lf-[^"]+)-arrow"/)?.[1]
    expect(prefix1).toBeDefined()
    expect(prefix2).toBeDefined()
    expect(prefix1).not.toBe(prefix2)
  })

  test('renders isometric stack, timeline lanes, and sketch variant via SSR', () => {
    const isoDsl = `
@projection iso
stack dz=3 {
  base: plate "Data" {
    row gap=1 {
      pg: store "PG"
      s3: store "S3"
    }
  }
  app: plate "Compute" {
    web: box "Web"
  }
}
app.web -> base.pg
`
    const isoOut = render(Lineform, { props: { source: isoDsl } })
    expect(isoOut.body).toContain('is-iso')
    expect(isoOut.body).toContain('data-lf-id="app.web"')
    expect(isoOut.body).toContain('data-lf-id="base.pg"')

    const lanesDsl = `
@variant sketch
@seed 7
lanes ticks=[0, 2, 4] {
  lane "Client" {
    dns: bar "DNS" from=0 to=1.5
  }
  lane "Server" {
    run: bar "Run" from=1.5 to=4 accent
  }
}
`
    const lanesOut = render(Lineform, { props: { source: lanesDsl } })
    expect(lanesOut.body).toContain('lf-variant-sketch')
    expect(lanesOut.body).toContain('is-bar')
    expect(lanesOut.body).toContain('DNS')
    expect(lanesOut.body).toContain('Run')
  })

  test('renders sequence, record, packet, and ANSI color diagrams via SSR', () => {
    const seqOut = render(Lineform, {
      props: {
        source: `
sequence {
  app: box "App" color=blue
  gpu: box "GPU" color=green badge="v2"
  app -> gpu "submit"
  gpu -> gpu "compile"
  alt "cache hit" {
    gpu --> app "frame"
  } else "miss" {
    gpu --> app "fallback" color=yellow
  }
}
`,
      },
    })
    expect(seqOut.body).toContain('data-lf-lifeline="app"')
    expect(seqOut.body).toContain('data-lf-lifeline="gpu"')
    expect(seqOut.body).toContain('data-lf-frame=')
    expect(seqOut.body).toContain('color-blue')
    expect(seqOut.body).toContain('color-green')
    expect(seqOut.body).toContain('cache hit')

    const schemaOut = render(Lineform, {
      props: {
        source: `
row gap=2 {
  user: record "User" color=blue {
    id: "uuid"
    role: "enum"
  }
  hdr: packet "Frame" color=accent {
    magic: 16
    ver: 8
    len: 32
  }
}
user.id -> hdr
`,
      },
    })
    expect(schemaOut.body).toContain('is-record')
    expect(schemaOut.body).toContain('is-packet')
    expect(schemaOut.body).toContain('uuid')
    expect(schemaOut.body).toContain('magic')
  })
})

describe('Lineform SSR — structured spec and direct props', () => {
  test('renders from structured spec prop', () => {
    const out = render(Lineform, {
      props: {
        spec: {
          title: 'Spec Diagram',
          variant: 'technical',
          nodes: [
            {
              nodeType: 'container',
              layout: 'row',
              gap: 2,
              children: [
                {
                  nodeType: 'shape',
                  shape: 'box',
                  id: 'a',
                  label: 'Alpha',
                },
                {
                  nodeType: 'shape',
                  shape: 'chip',
                  id: 'b',
                  label: 'Beta',
                },
              ],
            },
          ],
          wires: [{ from: 'a', to: 'b', label: 'bus' }],
        },
      },
    })

    expect(out.body).toContain('lf-variant-technical')
    expect(out.body).toContain('data-lf-id="a"')
    expect(out.body).toContain('data-lf-id="b"')
    expect(out.body).toContain('Alpha')
    expect(out.body).toContain('Beta')
  })

  test('renders from direct top-level spec props', () => {
    const out = render(Lineform, {
      props: {
        title: 'Inline Props',
        variant: 'minimal',
        nodes: [
          {
            nodeType: 'shape',
            shape: 'circle',
            id: 'hub',
            label: 'Hub',
            at: [1, 1],
          },
          {
            nodeType: 'shape',
            shape: 'store',
            id: 'db',
            label: 'DB',
            at: [6, 1],
          },
        ],
        wires: [{ from: 'hub', to: 'db' }],
      },
    })

    expect(out.body).toContain('lf-variant-minimal')
    expect(out.body).toContain('data-lf-id="hub"')
    expect(out.body).toContain('data-lf-id="db"')
  })
})

describe('Lineform SSR — stepper, layers, and diagnostics', () => {
  test('renders stepper bar with initialStep caption and aria-live region', () => {
    const source = `
row gap=2 {
  a: box "Ingress"
  b: box "Worker"
  c: store "DB"
}
a -> b
b -> c

@step "Receive" focus=[a, b] wires=[a->b] caption="Request enters ingress"
@step "Persist" focus=[b, c] wires=[b->c] caption="Worker commits to DB"
`
    const out = render(Lineform, { props: { source, step: 0 } })

    expect(out.body).toContain('lf-stepper')
    expect(out.body).toContain('aria-live="polite"')
    expect(out.body).toContain('1 / 2')
    expect(out.body).toContain('Receive')
    expect(out.body).toContain('Request enters ingress')
    expect(out.body).toContain('is-lit')
    expect(out.body).toContain('is-dim')
  })

  test('renders layer toggle chips with initial visibility states', () => {
    const source = `
@layer data "Data Plane" visible=true
@layer obs "Observability" visible=false

row gap=2 {
  api: box "API" layer=data
  metrics: box "Metrics" layer=obs
}
api -> metrics layer=obs
`
    const out = render(Lineform, { props: { source } })

    expect(out.body).toContain('Data Plane')
    expect(out.body).toContain('Observability')
    expect(out.body).toContain('aria-pressed="true"')
    expect(out.body).toContain('aria-pressed="false"')
    expect(out.body).toContain(
      '.lf-svg.is-armed.is-live .lf-part.is-hidden-layer',
    )
  })

  test('renders actionable diagnostic panel on invalid DSL alongside partial SVG', () => {
    const source = `
row gap=2 {
  api: box "API"
  db: store "DB"
}
api -> dbb
`
    const out = render(Lineform, { props: { source } })

    expect(out.body).toContain('role="alert"')
    expect(out.body).toContain('LF2003')
    expect(out.body).toContain('dbb')
    expect(out.body).toContain('^^^')
    expect(out.body).toContain('Fix')
    expect(out.body).toContain('data-lf-id="api"')
    expect(out.body).toContain('data-lf-id="db"')
  })
})

describe('Shot SSR', () => {
  test('renders image, alt text, crop marks, caption, and callout pins', () => {
    const out = render(Shot, {
      props: {
        src: '/images/console.png',
        alt: 'Prophecy drafting console',
        label: 'Drafting console overview',
        ratio: '16:9',
        notes: [
          { at: [20, 35], n: 1, text: 'Toolbar' },
          { at: [80, 60], n: 2, text: 'Inspector' },
        ],
      },
    })

    expect(out.body).toContain('class="lf-shot')
    expect(out.body).toContain('src="/images/console.png"')
    expect(out.body).toContain('alt="Prophecy drafting console"')
    expect(out.body).toContain('aspect-ratio: 16 / 9')
    expect(out.body).toContain('Toolbar')
    expect(out.body).toContain('Inspector')
    expect(out.body).toContain('is-left')
    expect(out.body).toContain('<figcaption')
    expect(out.body).toContain('Drafting console overview')
  })

  test('renders hatched placeholder when src is omitted', () => {
    const out = render(Shot, {
      props: {
        label: 'Pending capture',
        ratio: '4:3',
      },
    })

    expect(out.body).toContain('lf-shot-empty')
    expect(out.body).toContain('Pending capture')
    expect(out.body).toContain('4:3')
    expect(out.body).not.toContain('<img')
  })
})

describe('DOM & interaction helper utilities', () => {
  test('resolveLineformInput supports source, spec, and inline fields', () => {
    const fromDsl = resolveLineformInput({
      source: 'row { a: box "A"\nb: box "B" }\na -> b',
    })
    expect(fromDsl.ok).toBe(true)
    expect(fromDsl.scene.parts).toHaveLength(2)

    const fromInline = resolveLineformInput({
      nodes: [{ nodeType: 'shape', shape: 'box', id: 'x', label: 'X' }],
    })
    expect(fromInline.ok).toBe(true)
    expect(fromInline.scene.parts[0]?.scopedId).toBe('x')
  })

  test('syncSvgClasses toggles lit, pinned, dim, and hidden-layer classes', () => {
    const compiled = resolveLineformInput({
      source: `
@layer ops "Ops"
row gap=2 {
  a: box "A"
  b: box "B"
  c: box "C" layer=ops
}
a -> b
`,
    })
    let state = createState(compiled.scene)
    state = pin(state, 'a')
    state = trace(state, 'direct')
    state = toggleLayer(state, 'ops')
    const snap = snapshot(state)
    const wireId = compiled.scene.wires[0]?.id ?? ''

    const elA = new MockElement({ 'data-lf-id': 'a' })
    const elB = new MockElement({ 'data-lf-id': 'b' })
    const elC = new MockElement({
      'data-lf-id': 'c',
      'data-lf-layer': 'ops',
    })
    const elWire = new MockElement({ 'data-lf-wire': wireId })
    const svg = new MockElement({}, [elA, elB, elC, elWire])

    syncSvgClasses(svg, snap)

    expect(svg.classes.has('has-focus')).toBe(true)
    expect(elA.classes.has('is-lit')).toBe(true)
    expect(elA.classes.has('is-pinned')).toBe(true)
    expect(elA.classes.has('is-dim')).toBe(false)
    expect(elB.classes.has('is-lit')).toBe(true)
    expect(elB.classes.has('is-pinned')).toBe(false)
    expect(elC.classes.has('is-dim')).toBe(true)
    expect(elC.classes.has('is-hidden-layer')).toBe(true)
    expect(elWire.classes.has('is-lit')).toBe(true)
  })

  test('syncSvgClasses dims unfocused groups and syncs sequence lifelines & frames', () => {
    const compiled = resolveLineformInput({
      source: `
@layer aux "Aux"
row gap=2 {
  edge: group "Edge" {
    waf: box "WAF"
  }
  db: group "DB" layer=aux {
    pg: store "PG"
  }
}
edge.waf -> db.pg
`,
    })
    let state = createState(compiled.scene)
    state = pin(state, 'edge.waf')
    state = trace(state, 'upstream')
    state = toggleLayer(state, 'aux')
    const snap = snapshot(state)

    const grpEdge = new MockElement({ 'data-lf-group': 'edge' })
    const grpDb = new MockElement({
      'data-lf-group': 'db',
      'data-lf-layer': 'aux',
    })
    const lifeActive = new MockElement({ 'data-lf-lifeline': 'edge.waf' })
    const lifeIdle = new MockElement({
      'data-lf-lifeline': 'db.pg',
      'data-lf-layer': 'aux',
    })
    const seqFrame = new MockElement({
      'data-lf-frame': 'f0',
      'data-lf-layer': 'aux',
    })
    const svg = new MockElement({}, [
      grpEdge,
      grpDb,
      lifeActive,
      lifeIdle,
      seqFrame,
    ])

    syncSvgClasses(svg, snap)

    expect(grpEdge.classes.has('is-lit')).toBe(true)
    expect(grpEdge.classes.has('is-dim')).toBe(false)
    expect(grpDb.classes.has('is-lit')).toBe(false)
    expect(grpDb.classes.has('is-dim')).toBe(true)
    expect(grpDb.classes.has('is-hidden-layer')).toBe(true)

    expect(lifeActive.classes.has('is-lit')).toBe(true)
    expect(lifeActive.classes.has('is-dim')).toBe(false)
    expect(lifeIdle.classes.has('is-dim')).toBe(true)
    expect(lifeIdle.classes.has('is-hidden-layer')).toBe(true)
    expect(seqFrame.classes.has('is-dim')).toBe(true)
    expect(seqFrame.classes.has('is-hidden-layer')).toBe(true)
  })

  test('InspectorBar renders color swatch, integrated trace controls, badge, state, and record/packet fields', () => {
    const compiled = resolveLineformInput({
      source: `
row gap=2 {
  user: record "User" color=green badge="v2" {
    id: "uuid" badge="PK"
    role: "enum"
  }
  pkt: packet "Header" color="#e06c75" {
    magic: 16 badge="HDR"
    len: 32
  }
}
`,
    })
    const userInfo = inspect(compiled.scene, 'user')
    const pktInfo = inspect(compiled.scene, 'pkt')
    expect(userInfo).toBeDefined()
    expect(pktInfo).toBeDefined()
    expect(hasInspectorContent(userInfo)).toBe(true)
    expect(hasInspectorContent(pktInfo)).toBe(true)

    const userOut = render(InspectorBar, {
      props: {
        info: userInfo!,
        pinned: true,
        traceMode: 'upstream',
        labels: resolveLabels(),
        onTraceMode: () => {},
        onJumpPart: () => {},
        onClearPin: () => {},
      },
    })
    expect(userOut.body).toContain('lf-color-swatch')
    expect(userOut.body).toContain('--_chip-color:var(--lf-ansi-green)')
    expect(userOut.body).toContain('green')
    expect(userOut.body).toContain('lf-trace-bar')
    expect(userOut.body).toContain('Direct')
    expect(userOut.body).toContain('Upstream')
    expect(userOut.body).toContain('Downstream')
    expect(userOut.body).toContain('All')
    // Single close button (×), zero duplicate "Clear pin" text button
    expect(userOut.body).toContain('aria-label="Clear pin"')
    expect(userOut.body).not.toContain('>Clear pin<')
    expect(userOut.body).toContain('v2')
    expect(userOut.body).toContain('Fields')
    expect(userOut.body).toContain('PK')
    expect(userOut.body).toContain('uuid')
    expect(userOut.body).toContain('enum')

    const pktOut = render(InspectorBar, {
      props: {
        info: pktInfo!,
        pinned: false,
        labels: resolveLabels(),
        onJumpPart: () => {},
        onClearPin: () => {},
      },
    })
    expect(pktOut.body).toContain('--_chip-color:#e06c75')
    expect(pktOut.body).toContain('#e06c75')
    expect(pktOut.body).not.toContain('lf-trace-bar')
    expect(pktOut.body).toContain('magic')
    expect(pktOut.body).toContain('(16b)')
    expect(pktOut.body).toContain('(32b)')
  })

  test('Lineform forwards theme & accent props and scopes expand hover border strictly to .lf-expand', () => {
    const themedOut = render(Lineform, {
      props: {
        source: 'row { a: box "API" color=cyan\nb: store "DB" }\na -> b',
        theme: 'catppuccin',
        accent: 'cyan',
      },
    })
    expect(themedOut.body).toContain('data-lf-theme="catppuccin"')
    expect(themedOut.body).toContain('--_accent:var(--lf-ansi-cyan)')
    expect(themedOut.body).toContain('color-cyan')

    const bpSource = readFileSync(
      join(import.meta.dir, '../src/lineform.svelte'),
      'utf8',
    )
    expect(bpSource).not.toContain('.lf-canvas:hover .lf-expand-chip')
    expect(bpSource).not.toContain('.lf-figure:hover .lf-expand')
    expect(bpSource).toContain(
      '.lf-expand:is(:hover, :focus-visible) .lf-expand-chip {\n    border-color: var(--_accent);\n  }',
    )
  })

  test('showInspector defaults to false and opts into click-to-inspect when true', () => {
    const defaultOut = render(Lineform, {
      props: {
        source: 'row { a: box "API" detail="Gateway" }',
      },
    })
    expect(defaultOut.body).not.toContain('is-inspectable')

    const enabledOut = render(Lineform, {
      props: {
        source: 'row { a: box "API" detail="Gateway" }',
        inspector: true,
      },
    })
    expect(enabledOut.body).toContain('is-inspectable')

    const bpSource = readFileSync(
      join(import.meta.dir, '../src/lineform.svelte'),
      'utf8',
    )
    expect(bpSource).toContain('inspector = false')
    expect(bpSource).toContain('if (!interactive || !inspector) return')
  })

  test('FullscreenModal passes state snapshot for WYSIWYG SVG copy', () => {
    const source = readFileSync(
      join(import.meta.dir, '../src/fullscreen-modal.svelte'),
      'utf8',
    )
    expect(source).toContain('state: snapshot')
  })

  test('findLineformTarget and findClickablePartId identify parts, wires, and links', () => {
    expect(
      findLineformTarget(make_target({ 'data-lf-id': 'api' })),
    ).toEqual({ kind: 'part', id: 'api' })
    expect(
      findLineformTarget(make_target({ 'data-lf-wire': 'w0' })),
    ).toEqual({ kind: 'wire', id: 'w0' })
    expect(findLineformTarget(null)).toBeUndefined()

    expect(
      findClickablePartId(make_target({ 'data-lf-id': 'api' }, false)),
    ).toBe('api')
    expect(
      findClickablePartId(make_target({ 'data-lf-id': 'api' }, true)),
    ).toBeUndefined()
  })

  test('resolveLabels, hasInspectorContent, rotateDragDelta, and formatZoomPercent', () => {
    const labels = resolveLabels({ expand: 'Open', copySvg: 'Copy' })
    expect(labels.expand).toBe('Open')
    expect(labels.copySvg).toBe('Copy')
    expect(labels.close).toBe('Close full view')

    const compiled = resolveLineformInput({
      source: 'row { a: box "A" detail="Gateway"\nb: box "B" }',
    })
    expect(hasInspectorContent(inspect(compiled.scene, 'a'))).toBe(true)
    expect(hasInspectorContent(inspect(compiled.scene, 'b'))).toBe(false)

    expect(rotateDragDelta(10, 25, 0)).toEqual([10, 25])
    expect(rotateDragDelta(10, 25, 90)).toEqual([25, -10])
    expect(formatZoomPercent(1.25)).toBe('125%')
  })
})

describe('Svelte 5 component standards & compiler cleanliness', () => {
  const srcDir = join(import.meta.dir, '../src')
  const components = [
    'lineform.svelte',
    'controls-bar.svelte',
    'inspector-bar.svelte',
    'fullscreen-modal.svelte',
    'diagnostic-panel.svelte',
    'shot.svelte',
  ]

  test('all components compile cleanly for server and client with 0 warnings', () => {
    for (const file of components) {
      const source = readFileSync(join(srcDir, file), 'utf8')
      const serverRes = compile(source, {
        filename: file,
        generate: 'server',
      })
      const clientRes = compile(source, {
        filename: file,
        generate: 'client',
      })
      expect(serverRes.warnings).toEqual([])
      expect(clientRes.warnings).toEqual([])
    }
  })

  test('all components use --lf-* tokens exclusively with zero --p-* leaks', () => {
    for (const file of components) {
      const source = readFileSync(join(srcDir, file), 'utf8')
      expect(source).not.toMatch(/--p-/)
    }
  })
})

describe('Lineform & Shot SSR — pluggable icons/art & @symbol forwarding', () => {
  test('Lineform forwards icons and art resolvers and falls back to @symbol', () => {
    const source = `
@grid iso dashed
@symbol spark path="M12 2L14 10L22 12L14 14L12 22L10 14L2 12L10 10Z" view_box="0 0 24 24"

row gap=2 {
  a: box "Host Icon" icon="cloud"
  b: box "Symbol Fallback" icon="spark"
  c: box "Mockup" art="editor"
}
`
    const out = render(Lineform, {
      props: {
        source,
        icons: {
          cloud: '<svg viewBox="0 0 24 24"><path d="M5 16h14" /></svg>',
        },
        art: (name) =>
          name === 'editor'
            ? {
                viewBox: '0 0 80 40',
                body: '<rect x="2" y="2" width="76" height="36" />',
              }
            : undefined,
      },
      idPrefix: 'assets',
    })

    expect(out.body).toContain('lf-paper is-iso-grid is-dashed')
    expect(out.body).toContain('class="lf-icon"')
    expect(out.body).toContain('<path d="M5 16h14" />')
    expect(out.body).toContain('class="lf-symbol-path"')
    expect(out.body).toContain('class="lf-art"')
    expect(out.body).toContain('viewBox="0 0 80 40"')
  })

  test('FullscreenModal forwards icons and art when copying standalone SVG', () => {
    const source = readFileSync(
      join(import.meta.dir, '../src/fullscreen-modal.svelte'),
      'utf8',
    )
    expect(source).toContain('icons,')
    expect(source).toContain('art,')
  })

  test('Shot renders inline SVG art when art prop is provided without src', () => {
    const out = render(Shot, {
      props: {
        label: 'Vector Mockup',
        art: {
          viewBox: '0 0 120 80',
          body: '<rect x="8" y="8" width="104" height="64" />',
        },
      },
    })
    expect(out.body).toContain('lf-shot-art')
    expect(out.body).toContain('viewBox="0 0 120 80"')
    expect(out.body).toContain('Vector Mockup')
  })
})

describe('Lineform aspect-aware inline SVG sizing', () => {
  test('computeInlineSvgWidth preserves crisp 1:1 readable scale on tall diagrams and avoids blurry upscaling on compact ones', () => {
    // Tall narrow OAuth-style sequence diagram (h > w): keeps natural 1:1 width instead of shrinking to a rigid 520px height cap
    expect(computeInlineSvgWidth(420, 620)).toBe(420)
    expect(computeInlineSvgWidth(572, 692)).toBe(572)
    expect(computeInlineSvgWidth(420, 960)).toBe(420)

    // Medium-tall diagram eases smoothly between 1.0x and 1.15x
    expect(computeInlineSvgWidth(432, 512)).toBe(439)

    // Compact diagrams cap upscale at 1.15x so small labels do not stretch blurry across wide columns
    expect(computeInlineSvgWidth(272, 312)).toBe(313)
    expect(computeInlineSvgWidth(300, 120)).toBe(345)

    // Wide landscape diagrams preserve up to 1.15x max width (CSS min(100%, ...) shrinks them smoothly on narrow containers)
    expect(computeInlineSvgWidth(832, 272)).toBe(957)

    // Degenerate dimensions fall back safely
    expect(computeInlineSvgWidth(0, 0)).toBe(720)
  })

  test('tall sequence diagrams emit natural --lf-inline-w without a destructive 520px max-height cap', () => {
    const tallSequence = `
@title "OAuth2 Token Exchange & API Call"
sequence gap=2.8 {
  client: box "Client" color=blue
  auth: box "Auth Server" color=cyan
  api: box "Resource API" color=green

  client -> auth "POST /token"
  alt "valid grant" {
    auth -> client "200 JWT" color=green
    client -> api "GET /v1/orders"
    api -> api "verify signature"
    opt "cache miss" {
      api --> auth "fetch JWKS" color=yellow
    }
    api -> client "200 OK" color=green
  } else "expired refresh" {
    auth --> client "401 invalid_grant" color=red
  } else "rate limited" {
    auth --> client "429 Retry-After" color=yellow
  }
}
`
    const compiled = resolveLineformInput({ source: tallSequence })
    expect(compiled.ok).toBe(true)
    expect(compiled.scene.height).toBeGreaterThan(520)

    const out = render(Lineform, { props: { source: tallSequence } })
    expect(out.body).toContain(
      `--lf-inline-w: ${Math.round(compiled.scene.width)}px`,
    )

    const svelteSource = readFileSync(
      join(import.meta.dir, '../src/lineform.svelte'),
      'utf8',
    )
    expect(svelteSource).toContain('max-height: var(--lf-max-h, none);')
    expect(svelteSource).not.toContain(
      'max-height: var(--lf-max-h, 520px);',
    )
    expect(svelteSource).toContain(
      'max-width: min(100%, var(--lf-inline-w, var(--lf-w, 720px)));',
    )
  })
})
