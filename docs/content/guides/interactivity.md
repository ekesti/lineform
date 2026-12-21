+++
title = "Interactivity & Svelte 5"
description = "Hover tracing with hysteresis, click-to-pin path modes, walkthrough steppers, layer filters, opt-in inspector, fullscreen pan/zoom, and Shot callouts."
+++

# Interactivity & Svelte 5

`@lineform/svelte` hydrates static SSR SVGs into live interactive schematics **without re-serializing the SVG DOM**. Every hover, pin, trace mode switch, walkthrough step, and layer filter mutates CSS classes directly on existing SVG elements at 60fps.

## Full Interactive Playground

Try all interactive capabilities on the diagram below:

1. **Hover** any box to preview connected wires and neighbors (debounced with enter/exit hysteresis to prevent flicker on rapid sweeps).
2. **Click** a node to pin it and open the integrated **Trace + Inspector** card below — switch between `Direct`, `Upstream`, `Downstream`, and `All` trace modes, or press :kbd[Esc] to clear.
3. Use the **Walkthrough Stepper** (:kbd[←] / :kbd[→]) to step through request phases with `aria-live="polite"` captions.
4. Toggle the **Observability** layer chip to reveal or hide telemetry paths.
5. Click the top-right expand button to enter the **frameless translucent fullscreen stage** with drag-to-pan, cursor-anchored scroll zoom, and WYSIWYG SVG copy.

```lineform inspector
title "Interactive Edge-to-Core Service"
port_labels true

layer obs "Observability" visible=false

row gap=2.4 align=center {
  client: box "Client" color=blue detail="Web & mobile clients over HTTP/3"
  group edge "Edge Layer" badge="TLS 1.3" {
    auto dir=tb gap=1 {
      waf: box "WAF" color=yellow detail="Rate limits & OWASP rules"
      auth: box "Auth" color=cyan detail="Ed25519 JWT verification"
      waf -> auth
    }
  }
  col gap=1.2 align=stretch {
    api: box "Core API" accent ports=[in, sql] detail="Stateless JSON & gRPC handlers"
    db: store "Postgres" fill=hatch color=green detail="Primary transactional cluster"
    metrics: chip "OTel Collector" color=magenta layer=obs detail="Traces, histograms, and structured logs"
  }
}

client -> edge.waf "HTTPS"
edge.auth -> api.in "JWT"
api.sql -> db "SQL" color=green
edge.waf -> metrics "spans" style=dashed color=magenta layer=obs
api -> metrics "metrics" style=dashed color=magenta layer=obs

step "1. Edge Ingress" focus=[client, edge.waf, edge.auth] wires=[client->edge.waf, edge.waf->edge.auth] caption="Terminate TLS 1.3, filter abuse at the WAF, and verify JWT signatures"
step "2. Core Execution" focus=[edge.auth, api, db] wires=[edge.auth->api.in, api.sql->db] caption="Route authenticated requests to the core API and commit transactions to Postgres"
step "3. Telemetry" focus=[api, metrics] wires=[api->metrics] caption="Export traces and metrics asynchronously when the Observability layer is enabled"
```

## Keyboard & Pointer Controls

| Control                   | Action                                                                        |
| :------------------------ | :---------------------------------------------------------------------------- |
| Hover part / wire         | Preview adjacent subgraph with `45ms` enter / `110ms` exit grace              |
| Click part                | Pin selection and open integrated Trace & Inspector controls                  |
| :kbd[Esc]                 | Clear pinned selection or close fullscreen modal                              |
| :kbd[←] / :kbd[→]         | Step backward / forward through walkthrough `step` slides                     |
| Drag (fullscreen)         | Pan canvas smoothly                                                           |
| Scroll wheel (fullscreen) | Cursor-anchored zoom in/out (`+` / `−` / `Fit` buttons also available)        |
| Copy SVG (fullscreen)     | Copies a standalone, self-styled WYSIWYG SVG reflecting active layers & steps |

## Opt-In Part Inspector

By default (`showInspector={false}`), clicking a node pins its trace path cleanly without adding extra vertical chrome below compact figures. Opt in to the full metadata inspector card when your diagram carries `detail`, `ports`, `fields`, or `href` metadata:

:::code-group

```svelte [Component Prop]
<Lineform source={diagram} showInspector />
```

````md [Prophecy Fenced Block]
```lineform inspector
row gap=2 {
  api: box "Gateway" detail="Terminates TLS and validates JWTs"
  db: store "Postgres" fill=hatch
}
api -> db "SQL"
```
````

```

```
:::

## Annotated Screenshots with `<Shot>`

`@lineform/svelte` also ships `<Shot>` for pairing calibrated callout pins and captions over static UI captures or placeholder frames:

```svelte [WorkspaceShot.svelte]
<script lang="ts">
  import { Shot } from '@lineform/svelte'
</script>

<Shot
  src="/captures/debugger.png"
  label="Fullscreen pan & zoom stage"
  notes={[
    { at: [18, 22], n: 1, text: 'HUD zoom & fit controls' },
    { at: [84, 16], n: 2, text: 'One-click WYSIWYG SVG copy' },
  ]}
/>
```

## Headless Interaction State Machine

Building a React, Vue, Solid, or custom Web Component wrapper? Import the pure, framework-agnostic state machine from `lineform/interact` — zero Svelte or DOM dependency:

```ts [custom-viewer.ts]
import {
  compileLineform,
  createInteractionState,
  getInspectorInfo,
  getInteractionSnapshot,
  pinPart,
  setTraceMode,
} from 'lineform'

const { scene } = compileLineform(source)
let state = createInteractionState(scene)

state = pinPart(state, 'edge.waf')
state = setTraceMode(state, 'downstream')

const snapshot = getInteractionSnapshot(state)
const info = getInspectorInfo(scene, state)
```
