<!--
  @component
  `<Shot>` — an editorial screenshot or media frame with drafting crop
  marks at its corners, an optional `label` caption, and callout `notes`
  pinned to percentage coordinates. Without `src`, renders a hatched
  aspect-ratio placeholder naming what belongs there.
-->
<script lang="ts">
  import type { ShotProps } from './types.ts'

  let {
    src,
    alt,
    label,
    defaultAlt = 'Screenshot',
    ratio = '16:10',
    notes = [],
    class: className = '',
  }: ShotProps = $props()

  const aspect = $derived(ratio.replace(':', ' / '))
</script>

<figure class="bp-shot {className}" data-wide="">
  <div class="bp-shot-frame" style:aspect-ratio={aspect}>
    {#if src}
      <img
        {src}
        alt={alt ?? label ?? defaultAlt}
        loading="lazy"
        decoding="async"
      />
    {:else}
      <div class="bp-shot-empty">
        <span class="bp-shot-empty-label">{label ?? defaultAlt}</span>
        <span class="bp-shot-empty-size">{ratio}</span>
      </div>
    {/if}

    {#each notes as note, index (index)}
      <span
        class={['bp-shot-note', { 'is-left': note.at[0] > 62 }]}
        style:left="{note.at[0]}%"
        style:top="{note.at[1]}%"
      >
        <span class="bp-shot-pin" aria-hidden="true"></span>
        <span class="bp-shot-tag">
          {#if note.n !== undefined}
            <span class="bp-shot-n">{note.n}</span>
          {/if}
          {note.text}
        </span>
      </span>
    {/each}

    <span class="bp-shot-crop is-tl" aria-hidden="true"></span>
    <span class="bp-shot-crop is-tr" aria-hidden="true"></span>
    <span class="bp-shot-crop is-bl" aria-hidden="true"></span>
    <span class="bp-shot-crop is-br" aria-hidden="true"></span>
  </div>

  {#if src && label}
    <figcaption class="bp-shot-caption">{label}</figcaption>
  {/if}
</figure>

<style>
  .bp-shot {
    --_ink: var(--bp-ink, light-dark(#1e1e1e, #e4e4e4));
    --_paper: var(--bp-paper, light-dark(#ffffff, #181818));
    --_surface: var(
      --bp-surface,
      color-mix(in oklab, var(--_ink) 4%, var(--_paper))
    );
    --_accent: var(--bp-accent, light-dark(#975172, #c88da5));
    --_border: var(
      --bp-border,
      color-mix(in oklab, var(--_ink) 22%, transparent)
    );
    --_muted: var(
      --bp-muted,
      color-mix(in oklab, var(--_ink) 58%, var(--_paper))
    );
    --_subtle: var(
      --bp-subtle,
      color-mix(in oklab, var(--_ink) 44%, var(--_paper))
    );
    --_tag-bg: var(--bp-tag-bg, var(--bp-overlay, #18181b));
    --_tag-fg: var(--bp-tag-fg, var(--bp-overlay-fg, #f4f4f5));
    --_font: var(--bp-font, ui-sans-serif, system-ui, sans-serif);
    --_mono: var(--bp-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
    --_text-sm: var(--bp-text-sm, 0.875rem);

    margin: 0;
    min-width: 0;
    font-family: var(--_font);
  }

  .bp-shot-frame {
    position: relative;
    margin: 10px;
    border: 1px solid var(--_border);
    background: var(--_surface);
  }

  .bp-shot-frame img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .bp-shot-empty {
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

  .bp-shot-empty-label {
    color: var(--_muted);
    font-size: var(--_text-sm);
    font-weight: 500;
  }

  .bp-shot-empty-size {
    color: var(--_subtle);
    font-family: var(--_mono);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }

  .bp-shot-crop {
    position: absolute;
    width: 12px;
    height: 12px;
    border: 0 solid var(--_accent);
    pointer-events: none;
  }

  .bp-shot-crop.is-tl {
    top: -11px;
    left: -11px;
    border-width: 1px 0 0 1px;
  }

  .bp-shot-crop.is-tr {
    top: -11px;
    right: -11px;
    border-width: 1px 1px 0 0;
  }

  .bp-shot-crop.is-bl {
    bottom: -11px;
    left: -11px;
    border-width: 0 0 1px 1px;
  }

  .bp-shot-crop.is-br {
    right: -11px;
    bottom: -11px;
    border-width: 0 1px 1px 0;
  }

  .bp-shot-note {
    position: absolute;
    display: flex;
    align-items: center;
    gap: 6px;
    translate: -5px -50%;
    pointer-events: none;
  }

  .bp-shot-note.is-left {
    flex-direction: row-reverse;
    translate: calc(-100% + 5px) -50%;
  }

  .bp-shot-pin {
    flex: none;
    width: 10px;
    height: 10px;
    border: 2px solid var(--_accent);
    border-radius: 50%;
    background: var(--_paper);
  }

  .bp-shot-tag {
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

  .bp-shot-n {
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

  .bp-shot-caption {
    margin: 0.25rem 10px 0;
    color: var(--_muted);
    font-size: var(--_text-sm);
  }

  @media (prefers-reduced-motion: reduce) {
    .bp-shot-frame,
    .bp-shot-note {
      transition: none;
      animation: none;
    }
  }
</style>
