<script lang="ts">
  import { formatDiagnostic } from '@ekesti/blueprint-core'
  import type { Diagnostic } from '@ekesti/blueprint-core'

  interface _Props {
    readonly diagnostics: readonly Diagnostic[]
    readonly source?: string
  }

  let { diagnostics, source }: _Props = $props()

  const errors = $derived(
    diagnostics.filter((diag) => diag.severity === 'error'),
  )
</script>

{#if errors.length > 0}
  <aside
    class="bp-diag-panel"
    role="alert"
    aria-label="Blueprint diagnostics"
  >
    <div class="bp-diag-head">
      <span class="bp-diag-title">Blueprint Diagnostics</span>
      <span class="bp-diag-count">
        {errors.length}
        {errors.length === 1 ? 'error' : 'errors'}
      </span>
    </div>
    <ul class="bp-diag-list">
      {#each errors as diag, index (`${diag.code}-${index}`)}
        <li class="bp-diag-item">
          <div class="bp-diag-row">
            <span class="bp-diag-code">{diag.code}</span>
            <span class="bp-diag-msg">{diag.message}</span>
          </div>
          <pre class="bp-diag-snippet"><code
              >{formatDiagnostic(diag, source)}</code
            ></pre>
          {#if diag.hint}
            <p class="bp-diag-meta">
              <span class="bp-diag-tag">Hint</span>
              {diag.hint}
            </p>
          {/if}
          {#if diag.fix}
            <p class="bp-diag-meta is-fix">
              <span class="bp-diag-tag">Fix</span>
              {diag.fix.message}
            </p>
          {/if}
        </li>
      {/each}
    </ul>
  </aside>
{/if}

<style>
  .bp-diag-panel {
    margin-bottom: 0.75rem;
    border: 1px solid
      color-mix(in oklab, var(--_danger, #dc2626) 42%, var(--_border));
    border-radius: 6px;
    background: color-mix(
      in oklab,
      var(--_danger, #dc2626) 5%,
      var(--_paper)
    );
    color: var(--_ink);
    font-family: var(--_font);
    overflow: hidden;
  }

  .bp-diag-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.45rem 0.75rem;
    border-bottom: 1px solid
      color-mix(in oklab, var(--_danger, #dc2626) 24%, var(--_border));
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }

  .bp-diag-title {
    color: var(--_danger, #dc2626);
  }

  .bp-diag-count {
    color: var(--_muted);
    font-family: var(--_mono);
    font-variant-numeric: tabular-nums;
  }

  .bp-diag-list {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    margin: 0;
    padding: 0.65rem 0.75rem;
    list-style: none;
  }

  .bp-diag-item {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .bp-diag-row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.45rem;
    font-size: 0.8125rem;
  }

  .bp-diag-code {
    padding: 0.1rem 0.35rem;
    border: 1px solid
      color-mix(in oklab, var(--_danger, #dc2626) 38%, transparent);
    border-radius: 3px;
    background: color-mix(
      in oklab,
      var(--_danger, #dc2626) 10%,
      var(--_paper)
    );
    color: var(--_danger, #dc2626);
    font-family: var(--_mono);
    font-size: 0.7rem;
    font-weight: 600;
  }

  .bp-diag-msg {
    font-weight: 500;
  }

  .bp-diag-snippet {
    margin: 0;
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--_border);
    border-radius: 4px;
    background: color-mix(in oklab, var(--_ink) 4%, var(--_paper));
    color: var(--_ink);
    font-family: var(--_mono);
    font-size: 0.75rem;
    line-height: 1.45;
    overflow-x: auto;
    white-space: pre;
  }

  .bp-diag-meta {
    display: flex;
    align-items: baseline;
    gap: 0.4rem;
    margin: 0;
    color: var(--_muted);
    font-size: 0.75rem;
  }

  .bp-diag-meta.is-fix {
    color: var(--_ink);
  }

  .bp-diag-tag {
    flex: none;
    padding: 0.05rem 0.3rem;
    border: 1px solid var(--_border);
    border-radius: 3px;
    font-family: var(--_mono);
    font-size: 0.65rem;
    font-weight: 600;
    text-transform: uppercase;
  }
</style>
