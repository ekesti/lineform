<script lang="ts">
  import type { InspectorInfo } from '@ekesti/blueprint-core'

  import { captionSwap, slideFade } from './motion.ts'
  import type { ResolvedBlueprintLabels } from './types.ts'

  interface Props {
    readonly info: InspectorInfo
    readonly pinned: boolean
    readonly labels: ResolvedBlueprintLabels
    readonly onJumpPart: (partId: string) => void
    readonly onClearPin: () => void
  }

  let { info, pinned, labels, onJumpPart, onClearPin }: Props = $props()

  function isSafeHref(href: string | undefined): href is string {
    if (!href) return false
    return (
      href.startsWith('http://') ||
      href.startsWith('https://') ||
      href.startsWith('/') ||
      href.startsWith('#')
    )
  }

  const safeHref = $derived(isSafeHref(info.href) ? info.href : undefined)
  const fields = $derived(info.fields ?? [])
  const hasMeta = $derived(
    fields.length > 0 ||
      info.ports.length > 0 ||
      info.incoming.length > 0 ||
      info.outgoing.length > 0,
  )
</script>

<aside
  class="bp-inspector"
  aria-label="Part details"
  transition:slideFade={{ duration: 240, y: 6 }}
>
  <div class="bp-inspector-swap">
    {#key info.id}
      <div
        class="bp-inspector-body"
        in:captionSwap={{ duration: 210, y: 4 }}
        out:captionSwap={{ duration: 110, y: -3 }}
      >
        <div class="bp-inspector-head">
          <div class="bp-inspector-title-row">
            <strong class="bp-inspector-title">{info.label}</strong>
            <span class="bp-inspector-tag">{info.shape}</span>
            {#if info.state}
              <span class="bp-inspector-tag">{info.state}</span>
            {/if}
            {#if info.tone}
              <span class={['bp-inspector-tone', `is-tone-${info.tone}`]}>
                {info.tone}
              </span>
            {/if}
            {#if info.badge}
              <span class="bp-inspector-badge">{info.badge}</span>
            {/if}
            {#if info.layer}
              <span class="bp-inspector-tag">{info.layer}</span>
            {/if}
          </div>

          <div class="bp-inspector-actions">
            {#if safeHref}
              <a
                class="bp-inspector-link"
                href={safeHref}
                target={safeHref.startsWith('http') ? '_blank' : undefined}
                rel={safeHref.startsWith('http')
                  ? 'noopener noreferrer'
                  : undefined}
              >
                {labels.openLink} →
              </a>
            {/if}
            {#if pinned}
              <button
                type="button"
                class="bp-inspector-close"
                aria-label={labels.clearPin}
                onclick={onClearPin}
              >
                ×
              </button>
            {/if}
          </div>
        </div>

        {#if info.detail || info.note}
          <p class="bp-inspector-copy">
            {#if info.detail}
              <span>{info.detail}</span>
            {/if}
            {#if info.detail && info.note}
              <span class="bp-inspector-dot" aria-hidden="true">·</span>
            {/if}
            {#if info.note}
              <span class="bp-inspector-note">{info.note}</span>
            {/if}
          </p>
        {/if}

        {#if hasMeta}
          <div class="bp-inspector-meta">
            {#if fields.length > 0}
              <div class="bp-inspector-group">
                <span class="bp-inspector-key">Fields</span>
                {#each fields as field, index (`${field.name}-${index}`)}
                  <span
                    class={[
                      'bp-field-chip',
                      field.tone ? `is-tone-${field.tone}` : '',
                    ]}
                  >
                    <span class="bp-field-name">{field.name}</span>
                    {#if field.type}
                      <span class="bp-field-meta">: {field.type}</span>
                    {:else if field.bits !== undefined}
                      <span class="bp-field-meta">({field.bits}b)</span>
                    {/if}
                  </span>
                {/each}
              </div>
            {/if}

            {#if info.ports.length > 0}
              <div class="bp-inspector-group">
                <span class="bp-inspector-key">Ports</span>
                {#each info.ports as port (port.id)}
                  <span class="bp-port-chip">{port.label ?? port.id}</span>
                {/each}
              </div>
            {/if}

            {#if info.incoming.length > 0}
              <div class="bp-inspector-group">
                <span class="bp-inspector-key">In</span>
                {#each info.incoming as conn (conn.wireId)}
                  <button
                    type="button"
                    class="bp-conn-chip"
                    onclick={() => onJumpPart(conn.partId)}
                  >
                    ← {conn.label}
                    {#if conn.wireLabel}
                      <span class="bp-conn-wire">({conn.wireLabel})</span>
                    {/if}
                  </button>
                {/each}
              </div>
            {/if}

            {#if info.outgoing.length > 0}
              <div class="bp-inspector-group">
                <span class="bp-inspector-key">Out</span>
                {#each info.outgoing as conn (conn.wireId)}
                  <button
                    type="button"
                    class="bp-conn-chip"
                    onclick={() => onJumpPart(conn.partId)}
                  >
                    → {conn.label}
                    {#if conn.wireLabel}
                      <span class="bp-conn-wire">({conn.wireLabel})</span>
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
  .bp-inspector {
    --_tone-ok: var(--_ok, var(--bp-ok, light-dark(#15803d, #4ade80)));
    --_tone-warn: var(
      --_warn,
      var(--bp-warn, light-dark(#b45309, #fbbf24))
    );
    --_tone-danger: var(
      --_danger,
      var(--bp-danger, light-dark(#b91c1c, #f87171))
    );
    --_tone-info: var(
      --_info,
      var(--bp-info, light-dark(#0369a1, #38bdf8))
    );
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

  .bp-inspector-swap {
    display: grid;
  }

  .bp-inspector-body {
    grid-area: 1 / 1;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    min-width: 0;
  }

  .bp-inspector-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .bp-inspector-title-row {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }

  .bp-inspector-title {
    font-size: 0.85rem;
    font-weight: 600;
  }

  .bp-inspector-tag {
    padding: 0.08rem 0.35rem;
    border: 1px solid var(--_border);
    border-radius: 3px;
    color: var(--_muted);
    font-family: var(--_mono);
    font-size: 0.675rem;
    text-transform: lowercase;
  }

  .bp-inspector-tone,
  .bp-inspector-badge {
    padding: 0.08rem 0.38rem;
    border: 1px solid var(--_border);
    border-radius: 3px;
    font-family: var(--_mono);
    font-size: 0.675rem;
    font-weight: 500;
  }

  .bp-inspector-badge {
    border-color: color-mix(in oklab, var(--_accent) 45%, var(--_border));
    background: color-mix(in oklab, var(--_accent) 10%, var(--_paper));
    color: var(--_accent);
  }

  .bp-inspector-tone {
    --_chip-tone: var(--_accent);
    border-color: color-mix(
      in oklab,
      var(--_chip-tone) 50%,
      var(--_border)
    );
    background: color-mix(in oklab, var(--_chip-tone) 10%, var(--_paper));
    color: var(--_chip-tone);
    text-transform: lowercase;
  }

  .is-tone-accent {
    --_chip-tone: var(--_accent);
  }

  .is-tone-ok {
    --_chip-tone: var(--_tone-ok);
  }

  .is-tone-warn {
    --_chip-tone: var(--_tone-warn);
  }

  .is-tone-danger {
    --_chip-tone: var(--_tone-danger);
  }

  .is-tone-info {
    --_chip-tone: var(--_tone-info);
  }

  .is-tone-muted {
    --_chip-tone: var(--_muted);
  }

  .bp-inspector-actions {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .bp-inspector-link {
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

  .bp-inspector-link:is(:hover, :focus-visible) {
    background: color-mix(in oklab, var(--_accent) 10%, var(--_paper));
    outline: none;
  }

  .bp-inspector-close {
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

  .bp-inspector-close:is(:hover, :focus-visible) {
    border-color: var(--_accent);
    background: color-mix(in oklab, var(--_accent) 8%, var(--_paper));
    color: var(--_ink);
    outline: none;
  }

  .bp-inspector-close:active {
    transform: scale(0.94);
  }

  .bp-inspector-copy {
    margin: 0;
    color: var(--_ink);
    line-height: 1.45;
  }

  .bp-inspector-dot {
    margin: 0 0.35rem;
    color: var(--_muted);
  }

  .bp-inspector-note {
    color: var(--_muted);
  }

  .bp-inspector-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 0.85rem;
    padding-top: 0.25rem;
    border-top: 1px dashed var(--_border);
  }

  .bp-inspector-group {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.28rem;
  }

  .bp-inspector-key {
    color: var(--_muted);
    font-family: var(--_mono);
    font-size: 0.65rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .bp-port-chip,
  .bp-field-chip {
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

  .bp-field-chip {
    color: var(--_ink);
  }

  .bp-field-chip[class*='is-tone-'] {
    border-color: color-mix(
      in oklab,
      var(--_chip-tone) 50%,
      var(--_border)
    );
  }

  .bp-field-name {
    font-weight: 500;
  }

  .bp-field-meta {
    color: var(--_muted);
  }

  .bp-conn-chip {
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

  .bp-conn-chip:is(:hover, :focus-visible) {
    border-color: var(--_accent);
    background: color-mix(in oklab, var(--_accent) 7%, var(--_paper));
    color: var(--_accent);
    outline: none;
  }

  .bp-conn-chip:active {
    transform: scale(0.97);
  }

  .bp-conn-wire {
    color: var(--_muted);
  }

  @media (prefers-reduced-motion: reduce) {
    .bp-inspector-link,
    .bp-inspector-close,
    .bp-conn-chip {
      transition: none;
    }
  }
</style>
