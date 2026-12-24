<script lang="ts">
  import type { Color } from 'lineform'
  import { isAnsiColor, isSafeCssColor } from 'lineform/interact'
  import type { InspectorInfo, TraceMode } from 'lineform/interact'

  import { captionSwap, slideFade } from './motion'
  import type { ResolvedLineformLabels } from './types'

  interface _Props {
    readonly info: InspectorInfo
    readonly pinned: boolean
    readonly traceMode?: TraceMode
    readonly labels: ResolvedLineformLabels
    readonly onTraceMode?: (mode: TraceMode) => void
    readonly onJumpPart: (partId: string) => void
    readonly onClearPin: () => void
  }

  let {
    info,
    pinned,
    traceMode = 'direct',
    labels,
    onTraceMode,
    onJumpPart,
    onClearPin,
  }: _Props = $props()

  function is_safe_href(href: string | undefined): href is string {
    if (!href) return false
    return (
      href.startsWith('http://') ||
      href.startsWith('https://') ||
      href.startsWith('/') ||
      href.startsWith('#')
    )
  }

  function resolve_chip_color(color: Color): string {
    if (color === 'accent') return 'var(--_accent)'
    if (isAnsiColor(color)) return `var(--lf-ansi-${color})`
    return isSafeCssColor(color) ? color.trim() : 'var(--_accent)'
  }

  const traceModes = $derived<
    readonly { readonly id: TraceMode; readonly label: string }[]
  >([
    { id: 'direct', label: labels.traceDirect },
    { id: 'upstream', label: labels.traceUpstream },
    { id: 'downstream', label: labels.traceDownstream },
    { id: 'all', label: labels.traceAll },
  ])

  const safeHref = $derived(is_safe_href(info.href) ? info.href : undefined)
  const fields = $derived(info.fields ?? [])
  const hasMeta = $derived(
    fields.length > 0 ||
      info.ports.length > 0 ||
      info.incoming.length > 0 ||
      info.outgoing.length > 0,
  )
</script>

<aside
  class="lf-inspector"
  aria-label="Part details"
  transition:slideFade={{ duration: 240, y: 6 }}
>
  <div class="lf-inspector-swap">
    {#key info.id}
      <div
        class="lf-inspector-body"
        in:captionSwap={{ duration: 210, y: 4 }}
        out:captionSwap={{ duration: 110, y: -3 }}
      >
        <div class="lf-inspector-head">
          <div class="lf-inspector-title-row">
            <strong class="lf-inspector-title">{info.label}</strong>
            <span class="lf-inspector-tag">{info.shape}</span>
            {#if info.state}
              <span class="lf-inspector-tag">{info.state}</span>
            {/if}
            {#if info.color}
              <span
                class="lf-inspector-color"
                style={`--_chip-color:${resolve_chip_color(info.color)}`}
              >
                <span class="lf-color-swatch" aria-hidden="true"></span>
                <span>{info.color}</span>
              </span>
            {/if}
            {#if info.badge}
              <span class="lf-inspector-badge">{info.badge}</span>
            {/if}
            {#if info.layer}
              <span class="lf-inspector-tag">{info.layer}</span>
            {/if}
          </div>

          <div class="lf-inspector-actions">
            {#if pinned && onTraceMode}
              <div
                class="lf-trace-bar"
                role="group"
                aria-label="Path trace mode"
              >
                <span class="lf-trace-caption">Trace</span>
                <div class="lf-trace-seg">
                  {#each traceModes as mode (mode.id)}
                    <button
                      type="button"
                      class={[
                        'lf-trace-chip',
                        { 'is-active': traceMode === mode.id },
                      ]}
                      aria-pressed={traceMode === mode.id}
                      onclick={() => onTraceMode(mode.id)}
                    >
                      {mode.label}
                    </button>
                  {/each}
                </div>
              </div>
            {/if}
            {#if safeHref}
              <a
                class="lf-inspector-link"
                href={safeHref}
                target={safeHref.startsWith('http') ? '_blank' : undefined}
                rel={
                  safeHref.startsWith('http')
                    ? 'noopener noreferrer'
                    : undefined
                }
              >
                {labels.openLink} →
              </a>
            {/if}
            {#if pinned}
              <button
                type="button"
                class="lf-inspector-close"
                aria-label={labels.clearPin}
                onclick={onClearPin}
              >
                ×
              </button>
            {/if}
          </div>
        </div>

        {#if info.detail || info.sub}
          <p class="lf-inspector-copy">
            {#if info.detail}
              <span>{info.detail}</span>
            {/if}
            {#if info.detail && info.sub}
              <span class="lf-inspector-dot" aria-hidden="true">·</span>
            {/if}
            {#if info.sub}
              <span class="lf-inspector-note">{info.sub}</span>
            {/if}
          </p>
        {/if}

        {#if hasMeta}
          <div class="lf-inspector-meta">
            {#if fields.length > 0}
              <div class="lf-inspector-group">
                <span class="lf-inspector-key">Fields</span>
                {#each fields as field, index (`${field.name}-${index}`)}
                  <span
                    class={[
                      'lf-field-chip',
                      { 'has-field-color': field.color !== undefined },
                    ]}
                    style={
                      field.color !== undefined
                        ? `--_chip-color:${resolve_chip_color(field.color)}`
                        : undefined
                    }
                  >
                    <span class="lf-field-name">{field.name}</span>
                    {#if field.badge}
                      <span class="lf-field-badge">{field.badge}</span>
                    {/if}
                    {#if field.type}
                      <span class="lf-field-meta">: {field.type}</span>
                    {:else if field.bits !== undefined}
                      <span class="lf-field-meta">({field.bits}b)</span>
                    {/if}
                  </span>
                {/each}
              </div>
            {/if}

            {#if info.ports.length > 0}
              <div class="lf-inspector-group">
                <span class="lf-inspector-key">Ports</span>
                {#each info.ports as port (port.id)}
                  <span class="lf-port-chip">{port.label ?? port.id}</span>
                {/each}
              </div>
            {/if}

            {#if info.incoming.length > 0}
              <div class="lf-inspector-group">
                <span class="lf-inspector-key">In</span>
                {#each info.incoming as conn (conn.wireId)}
                  <button
                    type="button"
                    class="lf-conn-chip"
                    onclick={() => onJumpPart(conn.partId)}
                  >
                    ← {conn.label}
                    {#if conn.wireLabel}
                      <span class="lf-conn-wire">({conn.wireLabel})</span>
                    {/if}
                  </button>
                {/each}
              </div>
            {/if}

            {#if info.outgoing.length > 0}
              <div class="lf-inspector-group">
                <span class="lf-inspector-key">Out</span>
                {#each info.outgoing as conn (conn.wireId)}
                  <button
                    type="button"
                    class="lf-conn-chip"
                    onclick={() => onJumpPart(conn.partId)}
                  >
                    → {conn.label}
                    {#if conn.wireLabel}
                      <span class="lf-conn-wire">({conn.wireLabel})</span>
                    {/if}
                  </button>
                {/each}
              </div>
            {/if}
          </div>
        {/if}
      </div>
    {/key}
  </div>
</aside>

<style>
  .lf-inspector {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    margin-top: 0.5rem;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--_border);
    border-radius: 5px;
    background: color-mix(in oklab, var(--_ink) 2.5%, var(--_paper));
    color: var(--_ink);
    font-family: var(--_font);
    font-size: 0.8rem;
  }

  .lf-inspector-swap {
    display: grid;
  }

  .lf-inspector-body {
    grid-area: 1 / 1;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    min-width: 0;
  }

  .lf-inspector-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .lf-inspector-title-row {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }

  .lf-inspector-title {
    font-size: 0.85rem;
    font-weight: 600;
  }

  .lf-inspector-tag {
    padding: 0.08rem 0.35rem;
    border: 1px solid var(--_border);
    border-radius: 3px;
    color: var(--_muted);
    font-family: var(--_mono);
    font-size: 0.675rem;
    text-transform: lowercase;
  }

  .lf-inspector-color,
  .lf-inspector-badge {
    padding: 0.08rem 0.38rem;
    border: 1px solid var(--_border);
    border-radius: 3px;
    font-family: var(--_mono);
    font-size: 0.675rem;
    font-weight: 500;
  }

  .lf-inspector-badge {
    border-color: color-mix(in oklab, var(--_accent) 45%, var(--_border));
    background: color-mix(in oklab, var(--_accent) 10%, var(--_paper));
    color: var(--_accent);
  }

  .lf-inspector-color {
    --_chip-color: var(--_accent);
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    border-color: color-mix(
      in oklab,
      var(--_chip-color) 50%,
      var(--_border)
    );
    background: color-mix(in oklab, var(--_chip-color) 10%, var(--_paper));
    color: var(--_chip-color);
    text-transform: lowercase;
  }

  .lf-color-swatch {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--_chip-color);
    flex-shrink: 0;
  }

  .lf-inspector-actions {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }

  .lf-trace-bar {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .lf-trace-caption {
    color: var(--_muted);
    font-family: var(--_mono);
    font-size: 0.65rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .lf-trace-seg {
    display: inline-flex;
    align-items: center;
    padding: 1px;
    border: 1px solid var(--_border);
    border-radius: 4px;
    background: var(--_paper);
    gap: 1px;
  }

  .lf-trace-chip {
    display: inline-flex;
    align-items: center;
    height: 1.35rem;
    padding: 0 0.42rem;
    border: 0;
    border-radius: 3px;
    background: transparent;
    color: var(--_muted);
    font-family: var(--_mono);
    font-size: 0.68rem;
    font-weight: 500;
    cursor: pointer;
    transition:
      background-color 180ms var(--_ease),
      color 180ms var(--_ease);
  }

  .lf-trace-chip:is(:hover, :focus-visible) {
    color: var(--_ink);
    outline: none;
  }

  .lf-trace-chip.is-active {
    background: color-mix(in oklab, var(--_accent) 14%, var(--_paper));
    color: var(--_accent);
  }

  .lf-inspector-link {
    padding: 0.12rem 0.45rem;
    border: 1px solid
      color-mix(in oklab, var(--_accent) 50%, var(--_border));
    border-radius: 4px;
    color: var(--_accent);
    font-family: var(--_mono);
    font-size: 0.7rem;
    font-weight: 500;
    text-decoration: none;
    transition: background-color var(--_dur) var(--_ease);
  }

  .lf-inspector-link:is(:hover, :focus-visible) {
    background: color-mix(in oklab, var(--_accent) 10%, var(--_paper));
    outline: none;
  }

  .lf-inspector-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.45rem;
    height: 1.45rem;
    padding: 0;
    border: 1px solid var(--_border);
    border-radius: 4px;
    background: transparent;
    color: var(--_muted);
    font-size: 0.9rem;
    line-height: 1;
    cursor: pointer;
    transition:
      border-color 180ms var(--_ease),
      color 180ms var(--_ease),
      background-color 180ms var(--_ease),
      transform 140ms var(--_ease);
  }

  .lf-inspector-close:is(:hover, :focus-visible) {
    border-color: var(--_accent);
    background: color-mix(in oklab, var(--_accent) 8%, var(--_paper));
    color: var(--_ink);
    outline: none;
  }

  .lf-inspector-close:active {
    transform: scale(0.94);
  }

  .lf-inspector-copy {
    margin: 0;
    color: var(--_ink);
    line-height: 1.45;
  }

  .lf-inspector-dot {
    margin: 0 0.35rem;
    color: var(--_muted);
  }

  .lf-inspector-note {
    color: var(--_muted);
  }

  .lf-inspector-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 0.85rem;
    padding-top: 0.25rem;
    border-top: 1px dashed var(--_border);
  }

  .lf-inspector-group {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.28rem;
  }

  .lf-inspector-key {
    color: var(--_muted);
    font-family: var(--_mono);
    font-size: 0.65rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .lf-port-chip,
  .lf-field-chip {
    display: inline-flex;
    align-items: center;
    padding: 0.08rem 0.35rem;
    border: 1px solid var(--_border);
    border-radius: 3px;
    background: var(--_paper);
    color: var(--_muted);
    font-family: var(--_mono);
    font-size: 0.68rem;
  }

  .lf-field-chip {
    color: var(--_ink);
  }

  .lf-field-chip.has-field-color {
    border-color: color-mix(
      in oklab,
      var(--_chip-color) 50%,
      var(--_border)
    );
  }

  .lf-field-name {
    font-weight: 500;
  }

  .lf-field-badge {
    margin-left: 0.25rem;
    padding: 0 0.24rem;
    border-radius: 2px;
    background: color-mix(
      in oklab,
      var(--_chip-color, var(--_ink)) 14%,
      var(--_paper)
    );
    color: var(--_chip-color, var(--_muted));
    font-size: 0.6rem;
    font-weight: 600;
  }

  .lf-field-meta {
    color: var(--_muted);
  }

  .lf-conn-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    padding: 0.1rem 0.42rem;
    border: 1px solid var(--_border);
    border-radius: 4px;
    background: var(--_paper);
    color: var(--_ink);
    font-family: var(--_mono);
    font-size: 0.7rem;
    cursor: pointer;
    transition:
      border-color 180ms var(--_ease),
      background-color 180ms var(--_ease),
      color 180ms var(--_ease),
      transform 140ms var(--_ease);
  }

  .lf-conn-chip:is(:hover, :focus-visible) {
    border-color: var(--_accent);
    background: color-mix(in oklab, var(--_accent) 7%, var(--_paper));
    color: var(--_accent);
    outline: none;
  }

  .lf-conn-chip:active {
    transform: scale(0.97);
  }

  .lf-conn-wire {
    color: var(--_muted);
  }

  @media (prefers-reduced-motion: reduce) {
    .lf-inspector-link,
    .lf-inspector-close,
    .lf-trace-chip,
    .lf-conn-chip {
      transition: none;
    }
  }
</style>
