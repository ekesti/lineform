import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  createInteractionState,
  getInspectorInfo,
  getInteractionSnapshot,
  pinPart,
  setTraceMode,
  toggleLayer,
} from '@ekesti/blueprint-core'
import { compile } from 'svelte/compiler'
import { render } from 'svelte/server'

import {
  Blueprint,
  Shot,
  findBlueprintTarget,
  resolveBlueprintInput,
  resolveLabels,
  syncSvgClasses,
} from '#src'
import type { ElementLike } from '#src'
import {
  findClickablePartId,
  formatZoomPercent,
  hasInspectorContent,
  rotateDragDelta,
} from '#src/dom'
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

describe('Blueprint SSR — DSL source rendering', () => {
  test('renders nested auto-in-group-in-row DSL with unique defs prefixes', () => {
    const source = `
title "Request Pipeline"
variant draft

row gap=2 align=center {
  client: box "Client"
  group edge "Edge" badge="TLS" {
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
    const first = render(Blueprint, {
      props: { source },
      idPrefix: 'one',
    })
    const second = render(Blueprint, {
      props: { source },
      idPrefix: 'two',
    })

    expect(first.body).toContain('<figure')
    expect(first.body).toContain('<svg ')
    expect(first.body).toContain('data-bp-id="client"')
    expect(first.body).toContain('data-bp-id="edge.waf"')
    expect(first.body).toContain('data-bp-id="edge.auth"')
    expect(first.body).toContain('data-bp-id="api"')
    expect(first.body).toContain('data-bp-group="edge"')
    expect(first.body).toContain('data-bp-wire=')
    expect(first.body).toContain('.bp-svg')

    const prefix1 = first.body.match(/id="(bp-[^"]+)-arrow"/)?.[1]
    const prefix2 = second.body.match(/id="(bp-[^"]+)-arrow"/)?.[1]
    expect(prefix1).toBeDefined()
    expect(prefix2).toBeDefined()
    expect(prefix1).not.toBe(prefix2)
  })

  test('renders isometric stack, timeline lanes, and sketch variant via SSR', () => {
    const isoDsl = `
projection iso
stack dz=3 {
  plate base "Data" {
    row gap=1 {
      pg: store "PG"
      s3: store "S3"
    }
  }
  plate app "Compute" {
    web: box "Web"
  }
}
app.web -> base.pg
`
    const isoOut = render(Blueprint, { props: { source: isoDsl } })
    expect(isoOut.body).toContain('is-iso')
    expect(isoOut.body).toContain('data-bp-id="app.web"')
    expect(isoOut.body).toContain('data-bp-id="base.pg"')

    const lanesDsl = `
variant sketch
seed 7
lanes ticks=[0, 2, 4] {
  lane "Client" {
    dns: bar "DNS" from=0 to=1.5
  }
  lane "Server" {
    run: bar "Run" from=1.5 to=4 accent
  }
}
`
    const lanesOut = render(Blueprint, { props: { source: lanesDsl } })
    expect(lanesOut.body).toContain('bp-variant-sketch')
    expect(lanesOut.body).toContain('is-bar')
    expect(lanesOut.body).toContain('DNS')
    expect(lanesOut.body).toContain('Run')
  })

  test('renders sequence, record, packet, and ANSI color diagrams via SSR', () => {
    const seqOut = render(Blueprint, {
      props: {
        source: `
sequence {
  app: participant "App" color=blue
  gpu: participant "GPU" color=green badge="v2"
  app -> gpu "submit"
  gpu -> gpu "compile"
  alt "cache hit" {
    gpu -> app "frame" style=dashed
  } else "miss" {
    gpu -> app "fallback" color=yellow style=dashed
  }
}
`,
      },
    })
    expect(seqOut.body).toContain('data-bp-lifeline="app"')
    expect(seqOut.body).toContain('data-bp-lifeline="gpu"')
    expect(seqOut.body).toContain('data-bp-frame=')
    expect(seqOut.body).toContain('color-blue')
    expect(seqOut.body).toContain('color-green')
    expect(seqOut.body).toContain('cache hit')

    const schemaOut = render(Blueprint, {
      props: {
        source: `
row gap=2 {
  user: record "User" fields=["id: uuid", "role: enum"] color=blue
  hdr: packet "Frame" fields=["magic:16", "ver:8", "len:32"] color=accent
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

describe('Blueprint SSR — structured spec and direct props', () => {
  test('renders from structured spec prop', () => {
    const out = render(Blueprint, {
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

    expect(out.body).toContain('bp-variant-technical')
    expect(out.body).toContain('data-bp-id="a"')
    expect(out.body).toContain('data-bp-id="b"')
    expect(out.body).toContain('Alpha')
    expect(out.body).toContain('Beta')
  })

  test('renders from direct top-level spec props', () => {
    const out = render(Blueprint, {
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

    expect(out.body).toContain('bp-variant-minimal')
    expect(out.body).toContain('data-bp-id="hub"')
    expect(out.body).toContain('data-bp-id="db"')
  })
})

describe('Blueprint SSR — stepper, layers, and diagnostics', () => {
  test('renders stepper bar with initialStep caption and aria-live region', () => {
    const source = `
row gap=2 {
  a: box "Ingress"
  b: box "Worker"
  c: store "DB"
}
a -> b
b -> c

step "Receive" focus=[a, b] wires=[a->b] caption="Request enters ingress"
step "Persist" focus=[b, c] wires=[b->c] caption="Worker commits to DB"
`
    const out = render(Blueprint, { props: { source, initialStep: 0 } })

    expect(out.body).toContain('bp-stepper')
    expect(out.body).toContain('aria-live="polite"')
    expect(out.body).toContain('1 / 2')
    expect(out.body).toContain('Receive')
    expect(out.body).toContain('Request enters ingress')
    expect(out.body).toContain('is-lit')
    expect(out.body).toContain('is-dim')
  })

  test('renders layer toggle chips with initial visibility states', () => {
    const source = `
layer data "Data Plane" visible=true
layer obs "Observability" visible=false

row gap=2 {
  api: box "API" layer=data
  metrics: box "Metrics" layer=obs
}
api -> metrics layer=obs
`
    const out = render(Blueprint, { props: { source } })

    expect(out.body).toContain('Data Plane')
    expect(out.body).toContain('Observability')
    expect(out.body).toContain('aria-pressed="true"')
    expect(out.body).toContain('aria-pressed="false"')
    expect(out.body).toContain(
      '.bp-svg.is-armed.is-live .bp-part.is-hidden-layer',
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
    const out = render(Blueprint, { props: { source } })

    expect(out.body).toContain('role="alert"')
    expect(out.body).toContain('BP2003')
    expect(out.body).toContain('dbb')
    expect(out.body).toContain('^^^')
    expect(out.body).toContain('Fix')
    expect(out.body).toContain('data-bp-id="api"')
    expect(out.body).toContain('data-bp-id="db"')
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

    expect(out.body).toContain('class="bp-shot')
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

    expect(out.body).toContain('bp-shot-empty')
    expect(out.body).toContain('Pending capture')
    expect(out.body).toContain('4:3')
    expect(out.body).not.toContain('<img')
  })
})

describe('DOM & interaction helper utilities', () => {
  test('resolveBlueprintInput supports source, spec, and inline fields', () => {
    const fromDsl = resolveBlueprintInput({
      source: 'row { a: box "A"\nb: box "B" }\na -> b',
    })
    expect(fromDsl.ok).toBe(true)
    expect(fromDsl.scene.parts).toHaveLength(2)

    const fromInline = resolveBlueprintInput({
      nodes: [{ nodeType: 'shape', shape: 'box', id: 'x', label: 'X' }],
    })
    expect(fromInline.ok).toBe(true)
    expect(fromInline.scene.parts[0]?.scopedId).toBe('x')
  })

  test('syncSvgClasses toggles lit, pinned, dim, and hidden-layer classes', () => {
    const compiled = resolveBlueprintInput({
      source: `
layer ops "Ops"
row gap=2 {
  a: box "A"
  b: box "B"
  c: box "C" layer=ops
}
a -> b
`,
    })
    let state = createInteractionState(compiled.scene)
    state = pinPart(state, 'a')
    state = setTraceMode(state, 'direct')
    state = toggleLayer(state, 'ops')
    const snap = getInteractionSnapshot(state)
    const wireId = compiled.scene.wires[0]?.id ?? ''

    const elA = new MockElement({ 'data-bp-id': 'a' })
    const elB = new MockElement({ 'data-bp-id': 'b' })
    const elC = new MockElement({
      'data-bp-id': 'c',
      'data-bp-layer': 'ops',
    })
    const elWire = new MockElement({ 'data-bp-wire': wireId })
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
    const compiled = resolveBlueprintInput({
      source: `
layer aux "Aux"
row gap=2 {
  group edge "Edge" {
    waf: box "WAF"
  }
  group db "DB" layer=aux {
    pg: store "PG"
  }
}
edge.waf -> db.pg
`,
    })
    let state = createInteractionState(compiled.scene)
    state = pinPart(state, 'edge.waf')
    state = setTraceMode(state, 'upstream')
    state = toggleLayer(state, 'aux')
    const snap = getInteractionSnapshot(state)

    const grpEdge = new MockElement({ 'data-bp-group': 'edge' })
    const grpDb = new MockElement({
      'data-bp-group': 'db',
      'data-bp-layer': 'aux',
    })
    const lifeActive = new MockElement({ 'data-bp-lifeline': 'edge.waf' })
    const lifeIdle = new MockElement({
      'data-bp-lifeline': 'db.pg',
      'data-bp-layer': 'aux',
    })
    const seqFrame = new MockElement({
      'data-bp-frame': 'f0',
      'data-bp-layer': 'aux',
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
    const compiled = resolveBlueprintInput({
      source: `
row gap=2 {
  user: record "User" color=green badge="v2" fields=["id: uuid", "role: enum"]
  pkt: packet "Header" color="#e06c75" fields=["magic:16", "len:32"]
}
`,
    })
    const userInfo = getInspectorInfo(compiled.scene, 'user')
    const pktInfo = getInspectorInfo(compiled.scene, 'pkt')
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
    expect(userOut.body).toContain('bp-color-swatch')
    expect(userOut.body).toContain('--_chip-color:var(--bp-ansi-green)')
    expect(userOut.body).toContain('green')
    expect(userOut.body).toContain('bp-trace-bar')
    expect(userOut.body).toContain('Direct')
    expect(userOut.body).toContain('Upstream')
    expect(userOut.body).toContain('Downstream')
    expect(userOut.body).toContain('All')
    // Single close button (×), zero duplicate "Clear pin" text button
    expect(userOut.body).toContain('aria-label="Clear pin"')
    expect(userOut.body).not.toContain('>Clear pin<')
    expect(userOut.body).toContain('v2')
    expect(userOut.body).toContain('Fields')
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
    expect(pktOut.body).not.toContain('bp-trace-bar')
    expect(pktOut.body).toContain('magic')
    expect(pktOut.body).toContain('(16b)')
    expect(pktOut.body).toContain('(32b)')
  })

  test('Blueprint forwards theme & accent props and scopes expand hover border strictly to .bp-expand', () => {
    const themedOut = render(Blueprint, {
      props: {
        source: 'row { a: box "API" color=cyan\nb: store "DB" }\na -> b',
        theme: 'catppuccin',
        accent: 'cyan',
      },
    })
    expect(themedOut.body).toContain('data-bp-theme="catppuccin"')
    expect(themedOut.body).toContain('--_accent:var(--bp-ansi-cyan)')
    expect(themedOut.body).toContain('color-cyan')

    const bpSource = readFileSync(
      join(import.meta.dir, '../src/blueprint.svelte'),
      'utf8',
    )
    expect(bpSource).not.toContain('.bp-canvas:hover .bp-expand-chip')
    expect(bpSource).not.toContain('.bp-figure:hover .bp-expand')
    expect(bpSource).toContain(
      '.bp-expand:is(:hover, :focus-visible) .bp-expand-chip {\n    border-color: var(--_accent);\n  }',
    )
  })

  test('showInspector defaults to false and opts into click-to-inspect when true', () => {
    const defaultOut = render(Blueprint, {
      props: {
        source: 'row { a: box "API" detail="Gateway" }',
      },
    })
    expect(defaultOut.body).not.toContain('is-inspectable')

    const enabledOut = render(Blueprint, {
      props: {
        source: 'row { a: box "API" detail="Gateway" }',
        showInspector: true,
      },
    })
    expect(enabledOut.body).toContain('is-inspectable')

    const bpSource = readFileSync(
      join(import.meta.dir, '../src/blueprint.svelte'),
      'utf8',
    )
    expect(bpSource).toContain('showInspector = false')
    expect(bpSource).toContain('if (!interactive || !showInspector) return')
  })

  test('FullscreenModal passes activeState snapshot for WYSIWYG SVG copy', () => {
    const source = readFileSync(
      join(import.meta.dir, '../src/fullscreen-modal.svelte'),
      'utf8',
    )
    expect(source).toContain('activeState: snapshot')
  })

  test('findBlueprintTarget and findClickablePartId identify parts, wires, and links', () => {
    expect(
      findBlueprintTarget(make_target({ 'data-bp-id': 'api' })),
    ).toEqual({ kind: 'part', id: 'api' })
    expect(
      findBlueprintTarget(make_target({ 'data-bp-wire': 'w0' })),
    ).toEqual({ kind: 'wire', id: 'w0' })
    expect(findBlueprintTarget(null)).toBeUndefined()

    expect(
      findClickablePartId(make_target({ 'data-bp-id': 'api' }, false)),
    ).toBe('api')
    expect(
      findClickablePartId(make_target({ 'data-bp-id': 'api' }, true)),
    ).toBeUndefined()
  })

  test('resolveLabels, hasInspectorContent, rotateDragDelta, and formatZoomPercent', () => {
    const labels = resolveLabels({ expand: 'Open', copySvg: 'Copy' })
    expect(labels.expand).toBe('Open')
    expect(labels.copySvg).toBe('Copy')
    expect(labels.close).toBe('Close full view')

    const compiled = resolveBlueprintInput({
      source: 'row { a: box "A" detail="Gateway"\nb: box "B" }',
    })
    expect(hasInspectorContent(getInspectorInfo(compiled.scene, 'a'))).toBe(
      true,
    )
    expect(hasInspectorContent(getInspectorInfo(compiled.scene, 'b'))).toBe(
      false,
    )

    expect(rotateDragDelta(10, 25, 0)).toEqual([10, 25])
    expect(rotateDragDelta(10, 25, 90)).toEqual([25, -10])
    expect(formatZoomPercent(1.25)).toBe('125%')
  })
})

describe('Svelte 5 component standards & compiler cleanliness', () => {
  const srcDir = join(import.meta.dir, '../src')
  const components = [
    'blueprint.svelte',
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

  test('all components use --bp-* tokens exclusively with zero --p-* leaks', () => {
    for (const file of components) {
      const source = readFileSync(join(srcDir, file), 'utf8')
      expect(source).not.toMatch(/--p-/)
    }
  })
})
