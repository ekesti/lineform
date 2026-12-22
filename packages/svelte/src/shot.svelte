<!--
  @component
  `<Shot>` — an editorial screenshot or media frame with drafting crop
  marks at its corners, an optional `label` caption, and callout `notes`
  pinned to percentage coordinates. Without `src`, renders a hatched
  aspect-ratio placeholder naming what belongs there.
-->
<script lang="ts">
  import type { ShotProps } from './types'

  let {
    src,
    art,
    alt,
    label,
    defaultAlt = 'Screenshot',
    ratio = '16:10',
    notes = [],
    class: className = '',
  }: ShotProps = $props()

  const aspect = $derived(ratio.replace(':', ' / '))
  const artHtml = $derived(
    art === undefined
      ? undefined
      : typeof art === 'string'
        ? art.trim()
        : `<svg viewBox="${art.viewBox ?? '0 0 24 24'}" preserveAspectRatio="xMidYMid meet">${art.body}</svg>`,
  )
</script>

<figure class="lf-shot {className}" data-wide="">
  <div class="lf-shot-frame" style:aspect-ratio={aspect}>
    {#if src}
      <img
        {src}
        alt={alt ?? label ?? defaultAlt}
        loading="lazy"
        decoding="async"
      />
    {:else if artHtml}
      <div
        class="lf-shot-art"
        role="img"
        aria-label={alt ?? label ?? defaultAlt}
      >
        {@html artHtml}
      </div>
    {:else}
      <div class="lf-shot-empty">
        <span class="lf-shot-empty-label">{label ?? defaultAlt}</span>
        <span class="lf-shot-empty-size">{ratio}</span>
      </div>
    {/if}

    {#each notes as note, index (index)}
      <span
        class={['lf-shot-note', { 'is-left': note.at[0] > 62 }]}
        style:left="{note.at[0]}%"
        style:top="{note.at[1]}%"
      >
        <span class="lf-shot-pin" aria-hidden="true"></span>
        <span class="lf-shot-tag">
          {#if note.n !== undefined}
            <span class="lf-shot-n">{note.n}</span>
          {/if}
          {note.text}
        </span>
      </span>
    {/each}

    <span class="lf-shot-crop is-tl" aria-hidden="true"></span>
    <span class="lf-shot-crop is-tr" aria-hidden="true"></span>
    <span class="lf-shot-crop is-bl" aria-hidden="true"></span>
    <span class="lf-shot-crop is-br" aria-hidden="true"></span>
  </div>

  {#if (src || artHtml) && label}
    <figcaption class="lf-shot-caption">{label}</figcaption>
  {/if}
</figure>

<style>
  .lf-shot {
    --_ink: var(--lf-ink, light-dark(#1e1e1e, #e4e4e4));
    --_paper: var(--lf-paper, light-dark(#ffffff, #181818));
    --_surface: var(
      --lf-surface,
      color-mix(in oklab, var(--_ink) 4%, var(--_paper))
    );
    --_accent: var(--lf-accent, light-dark(#975172, #c88da5));
    --_border: var(
      --lf-border,
      color-mix(in oklab, var(--_ink) 22%, transparent)
    );
    --_muted: var(
      --lf-muted,
      color-mix(in oklab, var(--_ink) 58%, var(--_paper))
    );
    --_subtle: var(
      --lf-subtle,
      color-mix(in oklab, var(--_ink) 44%, var(--_paper))
    );
    --_tag-bg: var(--lf-tag-bg, var(--lf-overlay, #18181b));
    --_tag-fg: var(--lf-tag-fg, var(--lf-overlay-fg, #f4f4f5));
    --_font: var(--lf-font, ui-sans-serif, system-ui, sans-serif);
    --_mono: var(--lf-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
    --_text-sm: var(--lf-text-sm, 0.875rem);

    margin: 0;
    min-width: 0;
    font-family: var(--_font);
  }

  .lf-shot-frame {
    position: relative;
    margin: 10px;
    border: 1px solid var(--_border);
    background: var(--_surface);
  }

  .lf-shot-frame img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .lf-shot-art {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    padding: 0.75rem;
  }

  .lf-shot-art :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
  }

  .lf-shot-empty {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: flex-end;
    gap: 0.25rem;
    height: 100%;
    padding: 0.875rem 1rem;
    background:
      repeating-linear-gradient(
        -45deg,
        transparent 0 7px,
        color-mix(in oklab, var(--_ink) 7%, transparent) 7px 8px
      ),
      var(--_surface);
  }

  .lf-shot-empty-label {
    color: var(--_muted);
    font-size: var(--_text-sm);
    font-weight: 500;
  }

  .lf-shot-empty-size {
    color: var(--_subtle);
    font-family: var(--_mono);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }

  .lf-shot-crop {
    position: absolute;
    width: 12px;
    height: 12px;
    border: 0 solid var(--_accent);
    pointer-events: none;
  }

  .lf-shot-crop.is-tl {
    top: -11px;
    left: -11px;
    border-width: 1px 0 0 1px;
  }

  .lf-shot-crop.is-tr {
    top: -11px;
    right: -11px;
    border-width: 1px 1px 0 0;
  }

  .lf-shot-crop.is-bl {
    bottom: -11px;
    left: -11px;
    border-width: 0 0 1px 1px;
  }

  .lf-shot-crop.is-br {
    right: -11px;
    bottom: -11px;
    border-width: 0 1px 1px 0;
  }

  .lf-shot-note {
    position: absolute;
    display: flex;
    align-items: center;
    gap: 6px;
    translate: -5px -50%;
    pointer-events: none;
  }

  .lf-shot-note.is-left {
    flex-direction: row-reverse;
    translate: calc(-100% + 5px) -50%;
  }

  .lf-shot-pin {
    flex: none;
    width: 10px;
    height: 10px;
    border: 2px solid var(--_accent);
    border-radius: 50%;
    background: var(--_paper);
  }

  .lf-shot-tag {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 8px 3px 3px;
    border-radius: 4px;
    background: var(--_tag-bg);
    color: var(--_tag-fg);
    font-size: 0.75rem;
    font-weight: 500;
    white-space: nowrap;
  }

  .lf-shot-n {
    display: inline-grid;
    place-items: center;
    min-width: 16px;
    height: 16px;
    border-radius: 2px;
    background: var(--_tag-fg);
    color: var(--_tag-bg);
    font-family: var(--_mono);
    font-weight: 600;
  }

  .lf-shot-caption {
    margin: 0.25rem 10px 0;
    color: var(--_muted);
    font-size: var(--_text-sm);
  }

  @media (prefers-reduced-motion: reduce) {
    .lf-shot-frame,
    .lf-shot-note {
      transition: none;
      animation: none;
    }
  }
</style>
