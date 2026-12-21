/**
 * Self-contained Blueprint SVG stylesheet with OKLab-harmonized `--bp-*`
 * semantic tone tokens, variant styling, glyph-tight text halos, natural
 * display scale caps, smooth drafting animations, interactive focus/dim
 * states, and `prefers-reduced-motion` support.
 */

export const BLUEPRINT_CSS = `
.bp-svg {
  --_ink: var(--bp-ink, light-dark(#1e1e1e, #e4e4e4));
  --_paper: var(--bp-paper, light-dark(#ffffff, #181818));
  --_accent: var(--bp-accent, light-dark(#2563eb, #60a5fa));
  --_ok: var(--bp-ok, light-dark(#15803d, #4ade80));
  --_warn: var(--bp-warn, light-dark(#b45309, #fbbf24));
  --_danger: var(--bp-danger, light-dark(#b91c1c, #f87171));
  --_info: var(--bp-info, light-dark(#0369a1, #38bdf8));
  --_border: var(--bp-border, color-mix(in oklab, var(--_ink) 22%, transparent));
  --_muted: var(--bp-muted, color-mix(in oklab, var(--_ink) 64%, var(--_paper)));
  --_overlay: var(--bp-overlay, #0f1115);
  --_overlay-fg: var(--bp-overlay-fg, #f4f4f5);
  --_font: var(--bp-font, ui-sans-serif, system-ui, sans-serif);
  --_mono: var(--bp-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  --_dur: var(--bp-dur, 220ms);
  --_dur-in: var(--bp-dur-in, 220ms);
  --_dur-out: var(--bp-dur-out, 340ms);
  --_ease: var(--bp-ease, cubic-bezier(0.22, 1, 0.36, 1));
  --bp-line: color-mix(in oklab, var(--_ink) 78%, var(--_paper));
  --bp-soft: color-mix(in oklab, var(--_ink) 45%, var(--_paper));
  --bp-minor: color-mix(in oklab, var(--_ink) 6%, transparent);
  --bp-major: color-mix(in oklab, var(--_ink) 13%, transparent);
  --bp-sw: 1;
  display: block;
  width: 100%;
  max-width: min(100%, calc(var(--bp-w, 720px) * 1.15));
  max-height: var(--bp-max-h, 520px);
  height: auto;
  margin-inline: auto;
  overflow: visible;
  color: var(--_ink);
  font-family: var(--_font);
}

.bp-fs-canvas .bp-svg,
.bp-fs-stage .bp-svg {
  max-width: none;
  max-height: none;
  height: 100%;
}

/* Harmonized semantic tone bindings (WCAG AA >= 4.5:1 light & dark) */
.tone-accent {
  --_tone: var(--_accent);
}
.tone-ok {
  --_tone: var(--_ok);
}
.tone-warn {
  --_tone: var(--_warn);
}
.tone-danger {
  --_tone: var(--_danger);
}
.tone-info {
  --_tone: var(--_info);
}
.tone-muted {
  --_tone: var(--_muted);
}

.bp-variant-technical {
  font-family: var(--_mono);
  --bp-minor: color-mix(in oklab, var(--_ink) 7%, transparent);
  --bp-major: color-mix(in oklab, var(--_ink) 16%, transparent);
}

.bp-variant-minimal {
  --bp-line: color-mix(in oklab, var(--_ink) 56%, var(--_paper));
  --bp-soft: color-mix(in oklab, var(--_ink) 42%, var(--_paper));
}

.bp-minor {
  fill: none;
  stroke: var(--bp-minor);
  stroke-width: calc(1 * var(--bp-sw));
}

.bp-major {
  fill: none;
  stroke: var(--bp-major);
  stroke-width: calc(1 * var(--bp-sw));
}

.bp-ruler-frame {
  fill: none;
  stroke: color-mix(in oklab, var(--_ink) 20%, transparent);
  stroke-width: calc(0.8 * var(--bp-sw));
}

.bp-ruler-minor {
  fill: none;
  stroke: color-mix(in oklab, var(--_ink) 28%, transparent);
  stroke-width: calc(0.75 * var(--bp-sw));
}

.bp-ruler-tick {
  fill: none;
  stroke: var(--bp-soft);
  stroke-width: calc(0.95 * var(--bp-sw));
}

.bp-ruler-label {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 9px;
  font-variant-numeric: tabular-nums;
}

.bp-ruler-label.is-y {
  dominant-baseline: central;
}

.bp-hatch {
  fill: none;
  stroke: color-mix(in oklab, var(--_ink) 20%, transparent);
  stroke-width: calc(1 * var(--bp-sw));
}

.bp-grid {
  fill: none;
  stroke: color-mix(in oklab, var(--_ink) 16%, transparent);
  stroke-width: calc(1 * var(--bp-sw));
}

.bp-hatch.is-accent {
  stroke: color-mix(in oklab, var(--_accent) 42%, transparent);
  stroke-width: calc(1.2 * var(--bp-sw));
}

.bp-dot {
  fill: color-mix(in oklab, var(--_ink) 28%, transparent);
}

.bp-arrow {
  fill: none;
  stroke: var(--bp-line);
  stroke-width: calc(1.4 * var(--bp-sw));
  stroke-linecap: round;
  stroke-linejoin: round;
}

.bp-arrow.is-accent {
  stroke: var(--_accent);
}

.bp-arrow:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted) {
  stroke: var(--_tone);
}

.bp-marker-dot {
  fill: var(--bp-line);
}

.bp-group-frame {
  fill: none;
  stroke: var(--bp-soft);
  stroke-width: calc(1 * var(--bp-sw));
}

.bp-group.is-dashed .bp-group-frame {
  stroke-dasharray: 5 4;
}

.bp-group.is-borderless .bp-group-frame {
  stroke: none;
}

.bp-group.is-accent .bp-group-frame {
  stroke: var(--_accent);
}

.bp-group:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-group-frame {
  stroke: var(--_tone);
}

.bp-group-label-bg {
  fill: var(--_paper);
  stroke: none;
  pointer-events: none;
}

.bp-group-label {
  fill: var(--_muted);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.01em;
  dominant-baseline: central;
}

.bp-group:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-group-label {
  fill: var(--_tone);
}

.bp-group-badge-bg,
.bp-node-badge-bg {
  fill: color-mix(in oklab, var(--_paper) 92%, var(--_ink));
  stroke: var(--_border);
  stroke-width: calc(0.85 * var(--bp-sw));
}

.bp-group-badge,
.bp-node-badge {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 9px;
  font-weight: 600;
  text-anchor: middle;
  dominant-baseline: central;
}

.bp-part:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-node-badge-bg,
.bp-group:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-group-badge-bg {
  fill: color-mix(in oklab, var(--_paper) 94%, var(--_tone));
  stroke: color-mix(in oklab, var(--_tone) 55%, var(--_paper));
}

.bp-part:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-node-badge,
.bp-group:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-group-badge {
  fill: var(--_tone);
}

.bp-mark :is(circle, path) {
  fill: none;
  stroke: var(--bp-soft);
  stroke-width: calc(1 * var(--bp-sw));
}

.bp-mark .bp-lane-guide {
  stroke: var(--bp-soft);
  stroke-width: calc(0.85 * var(--bp-sw));
  stroke-dasharray: 2 3;
  opacity: 0.25;
}

.bp-mark.is-orbit .bp-draw {
  stroke-dasharray: 0.006 0.008;
}

.bp-mark.is-accent :is(circle, path) {
  stroke: var(--_accent);
}

.bp-mark:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  :is(circle, path) {
  stroke: var(--_tone);
}

.bp-mark .bp-satellite {
  fill: var(--_accent);
  stroke: none;
}

.bp-tick {
  fill: var(--_muted);
  font-size: 10.5px;
  text-anchor: middle;
}

.bp-tick.is-vertical {
  text-anchor: unset;
  dominant-baseline: central;
}

.bp-wire path,
.bp-link path {
  fill: none;
  stroke: var(--bp-line);
  stroke-width: calc(1.25 * var(--bp-sw));
  stroke-linecap: round;
  stroke-linejoin: round;
}

.bp-wire.is-accent .bp-draw,
.bp-link.is-accent .bp-draw {
  stroke: var(--_accent);
}

.bp-wire:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-draw {
  stroke: var(--_tone);
}

.bp-wire.is-dashed .bp-draw,
.bp-link.is-dashed .bp-draw {
  stroke-dasharray: 4 3;
}

.bp-wire .bp-pulse,
.bp-link .bp-pulse {
  stroke: var(--_accent);
  stroke-width: calc(2.4 * var(--bp-sw));
  stroke-linecap: round;
  stroke-dasharray: 0.08 0.92;
  stroke-dashoffset: 1;
  opacity: 0;
}

.bp-wire:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-pulse {
  stroke: var(--_tone);
}

.bp-riser-pin {
  fill: var(--_paper);
  stroke: var(--bp-line);
  stroke-width: calc(1.25 * var(--bp-sw));
}

.bp-wire.is-accent .bp-riser-pin,
.bp-wire.is-lit .bp-riser-pin {
  stroke: var(--_accent);
}

.bp-wire:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-riser-pin {
  stroke: var(--_tone);
}

.bp-wire-pill {
  fill: var(--_paper);
  stroke: var(--_border);
  stroke-width: calc(0.85 * var(--bp-sw));
}

.bp-wire-label,
.bp-link-label {
  fill: var(--_muted);
  font-size: 10.5px;
  font-weight: 500;
  text-anchor: middle;
  dominant-baseline: central;
}

.bp-wire-label-group:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-wire-pill {
  stroke: color-mix(in oklab, var(--_tone) 55%, var(--_paper));
}

.bp-wire-label-group:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-wire-label {
  fill: var(--_tone);
}

.bp-face {
  fill: var(--_paper);
  stroke: var(--bp-line);
  stroke-width: calc(1.25 * var(--bp-sw));
  stroke-linecap: round;
  stroke-linejoin: round;
}

.bp-fill {
  stroke: none;
  pointer-events: none;
}

.bp-slab {
  fill: color-mix(in oklab, var(--_ink) 16%, var(--_paper));
  stroke: var(--bp-line);
  stroke-width: calc(1.25 * var(--bp-sw));
  stroke-linejoin: round;
}

.bp-slab-wall {
  fill: color-mix(in oklab, var(--_ink) 16%, var(--_paper));
  stroke: none;
}

.bp-slab-edge {
  fill: none;
  stroke: var(--bp-line);
  stroke-width: calc(1.3 * var(--bp-sw));
  stroke-linecap: round;
}

.bp-iso-band {
  stroke: color-mix(in oklab, var(--bp-line) 55%, var(--_paper));
  stroke-width: calc(0.9 * var(--bp-sw));
}

.bp-store-cap,
.bp-bus-stripe,
.bp-chip-pin {
  fill: none;
  stroke: var(--bp-line);
  stroke-width: calc(1 * var(--bp-sw));
  stroke-linecap: round;
}

.bp-chip-notch {
  fill: var(--bp-soft);
  stroke: none;
}

/* New shapes: region, cards, state circles, record, packet */
.bp-part.is-region .bp-face {
  fill: color-mix(in oklab, var(--_ink) 2.5%, var(--_paper));
  stroke: var(--bp-soft);
  stroke-dasharray: 5 4;
}

.bp-part.is-region.is-solid-border .bp-face {
  stroke-dasharray: none;
}

.bp-part.is-region.is-borderless .bp-face {
  stroke: none;
}

.bp-cards-back {
  fill: color-mix(in oklab, var(--_ink) 3%, var(--_paper));
  stroke: var(--bp-soft);
  stroke-width: calc(1.1 * var(--bp-sw));
}

.bp-state-dot {
  fill: var(--_ink);
  stroke: var(--_ink);
}

.bp-state-ring {
  fill: var(--_paper);
  stroke: var(--_ink);
  stroke-width: calc(1.5 * var(--bp-sw));
}

.bp-record-header {
  fill: color-mix(in oklab, var(--_ink) 6%, var(--_paper));
  stroke: none;
}

.bp-record-sep,
.bp-packet-sep {
  fill: none;
  stroke: var(--bp-line);
  stroke-width: calc(1 * var(--bp-sw));
}

.bp-record-row-sep {
  fill: none;
  stroke: var(--_border);
  stroke-width: calc(0.75 * var(--bp-sw));
}

.bp-record-name {
  fill: var(--_ink);
  font-size: 11.5px;
  font-weight: 500;
  dominant-baseline: central;
}

.bp-record-type {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 10px;
  text-anchor: end;
  dominant-baseline: central;
}

.bp-packet-tick {
  fill: none;
  stroke: var(--bp-soft);
  stroke-width: calc(0.85 * var(--bp-sw));
}

.bp-packet-offset {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 8.5px;
  font-variant-numeric: tabular-nums;
  text-anchor: middle;
}

.bp-packet-title {
  fill: var(--_muted);
  font-size: 10.5px;
  font-weight: 600;
  text-anchor: middle;
  dominant-baseline: central;
}

.bp-packet-name {
  fill: var(--_ink);
  font-size: 11.5px;
  font-weight: 600;
  text-anchor: middle;
  dominant-baseline: central;
}

.bp-packet-bits {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 9px;
  text-anchor: middle;
  dominant-baseline: central;
}

.bp-packet-cell-tint {
  fill: color-mix(in oklab, var(--_tone, var(--_accent)) 8%, transparent);
  stroke: none;
}

/* Sequence diagrams: lifelines & combined fragment frames */
.bp-lifeline-rail {
  stroke: var(--bp-soft);
  stroke-width: calc(1.1 * var(--bp-sw));
  stroke-dasharray: 5 4;
}

.bp-lifeline.is-lit .bp-lifeline-rail {
  stroke: var(--_accent);
}

.bp-lifeline:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-lifeline-rail {
  stroke: var(--_tone);
}

.bp-seq-frame-box {
  fill: color-mix(in oklab, var(--_ink) 2%, transparent);
  stroke: var(--bp-soft);
  stroke-width: calc(1 * var(--bp-sw));
  stroke-dasharray: 5 3;
}

.bp-seq-frame.is-loop .bp-seq-frame-box {
  stroke-dasharray: none;
}

.bp-seq-frame-tab {
  fill: color-mix(in oklab, var(--_ink) 7%, var(--_paper));
  stroke: var(--bp-soft);
  stroke-width: calc(1 * var(--bp-sw));
}

.bp-seq-frame-kind {
  fill: var(--_ink);
  font-family: var(--_mono);
  font-size: 9.5px;
  font-weight: 700;
  text-anchor: middle;
  dominant-baseline: central;
}

.bp-seq-frame-cond {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 10px;
  font-weight: 500;
  dominant-baseline: central;
}

.bp-seq-frame-div {
  stroke: var(--bp-soft);
  stroke-width: calc(1 * var(--bp-sw));
  stroke-dasharray: 4 3;
}

.bp-seq-frame:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  :is(.bp-seq-frame-box, .bp-seq-frame-tab, .bp-seq-frame-div) {
  stroke: var(--_tone);
}

.bp-seq-frame:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-seq-frame-tab {
  fill: color-mix(in oklab, var(--_tone) 12%, var(--_paper));
}

.bp-port-pin {
  fill: var(--_paper);
  stroke: var(--bp-line);
  stroke-width: calc(1.1 * var(--bp-sw));
}

.bp-port-label {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 9px;
  font-weight: 500;
  dominant-baseline: central;
}

.bp-link-cue {
  fill: none;
  stroke: var(--bp-soft);
  stroke-width: calc(1.15 * var(--bp-sw));
  stroke-linecap: round;
  stroke-linejoin: round;
}

.bp-href {
  color: inherit;
  text-decoration: none;
}

.fill-solid .bp-face {
  fill: var(--_ink);
}

.fill-solid :is(.bp-label, .bp-note) {
  fill: var(--_paper);
  stroke: var(--_ink);
}

.fill-solid :is(.bp-store-cap, .bp-bus-stripe, .bp-link-cue) {
  stroke: var(--_paper);
}

.bp-part.is-accent .bp-face {
  stroke: var(--_accent);
  stroke-width: calc(1.65 * var(--bp-sw));
}

.bp-part.is-accent:not(.fill-solid) .bp-face {
  fill: color-mix(in oklab, var(--_accent) 6%, var(--_paper));
}

.bp-part.is-accent:not(.fill-solid) :is(.bp-label, .bp-note) {
  stroke: color-mix(in oklab, var(--_accent) 6%, var(--_paper));
}

.bp-part.is-accent :is(.bp-slab, .bp-slab-wall) {
  fill: color-mix(in oklab, var(--_accent) 32%, var(--_paper));
}

.bp-part.is-accent :is(.bp-slab, .bp-slab-edge) {
  stroke: var(--_accent);
}

.bp-part.is-accent .bp-iso-band {
  stroke: color-mix(in oklab, var(--_accent) 65%, var(--_paper));
}

.bp-part:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-face {
  stroke: var(--_tone);
  stroke-width: calc(1.65 * var(--bp-sw));
}

.bp-part:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted):not(.fill-solid)
  .bp-face {
  fill: color-mix(in oklab, var(--_tone) 6%, var(--_paper));
}

.bp-part:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted):not(.fill-solid)
  :is(.bp-label, .bp-note) {
  stroke: color-mix(in oklab, var(--_tone) 6%, var(--_paper));
}

.bp-part:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-record-header {
  fill: color-mix(in oklab, var(--_tone) 12%, var(--_paper));
}

.bp-part:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  :is(.bp-slab, .bp-slab-wall) {
  fill: color-mix(in oklab, var(--_tone) 32%, var(--_paper));
}

.bp-part:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  :is(.bp-slab, .bp-slab-edge) {
  stroke: var(--_tone);
}

.bp-part:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-iso-band {
  stroke: color-mix(in oklab, var(--_tone) 65%, var(--_paper));
}

.bp-part:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  :is(.bp-state-dot) {
  fill: var(--_tone);
  stroke: var(--_tone);
}

.bp-part:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-state-ring {
  stroke: var(--_tone);
}

.bp-label {
  fill: var(--_ink);
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: -0.01em;
  dominant-baseline: central;
  paint-order: stroke fill;
  stroke: var(--_paper);
  stroke-width: 4.5px;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.bp-record-title {
  stroke: none;
}

.bp-note {
  fill: var(--_muted);
  font-size: 11px;
  dominant-baseline: central;
  paint-order: stroke fill;
  stroke: var(--_paper);
  stroke-width: 4.5px;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.bp-lane {
  fill: var(--_muted);
  font-size: 12px;
  font-weight: 500;
  dominant-baseline: central;
}

.bp-halo {
  fill: var(--_paper);
  stroke: var(--_paper);
  stroke-width: 5px;
  stroke-linejoin: round;
  stroke-linecap: round;
  pointer-events: none;
  user-select: none;
}

.bp-port-label.bp-halo,
.bp-seq-frame-cond.bp-halo {
  stroke-width: 4px;
}

.bp-group-label.bp-halo,
.bp-wire-label.bp-halo {
  stroke-width: 6px;
}

.bp-dim-label.bp-halo {
  stroke-width: 10px;
}

:is(.fill-hatch, .fill-dots, .fill-grid, .fill-accent)
  .bp-note:not(.bp-halo) {
  fill: var(--bp-line);
}

.is-center {
  text-anchor: middle;
}

.bp-dim path,
.bp-dim-ext-group path {
  fill: none;
  stroke: var(--bp-soft);
  stroke-width: calc(1 * var(--bp-sw));
}

.bp-dim .bp-ext,
.bp-dim-ext-group .bp-ext {
  stroke-dasharray: 2 2;
}

.bp-dim.is-accent path,
.bp-dim-ext-group.is-accent path {
  stroke: var(--_accent);
}

.bp-dim:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  path,
.bp-dim-ext-group:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  path {
  stroke: var(--_tone);
}

.bp-dim-label {
  fill: var(--_ink);
  font-size: 11.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  text-anchor: middle;
  dominant-baseline: central;
}

.bp-dim.is-accent .bp-dim-label:not(.bp-halo) {
  fill: var(--_accent);
}

.bp-dim:is(.tone-accent, .tone-ok, .tone-warn, .tone-danger, .tone-info, .tone-muted)
  .bp-dim-label:not(.bp-halo) {
  fill: var(--_tone);
}

.bp-callout path {
  fill: none;
  stroke: var(--bp-soft);
  stroke-width: calc(1 * var(--bp-sw));
}

.bp-pin {
  fill: var(--_accent);
}

.bp-badge {
  fill: var(--_ink);
}

.bp-badge-n {
  fill: var(--_paper);
  font-size: 9.5px;
  font-weight: 600;
  text-anchor: middle;
}

.bp-callout-text {
  fill: var(--_ink);
  font-size: 12.5px;
  font-weight: 500;
}

.bp-callout.is-flip .bp-callout-text {
  text-anchor: end;
}

/* Interactive states: standalone, interruptible bidirectional transitions */
.bp-part,
.bp-group,
.bp-wire,
.bp-wire-label-group,
.bp-callout,
.bp-dim,
.bp-dim-ext-group,
.bp-note,
.bp-mark,
.bp-lifeline,
.bp-seq-frame {
  transition:
    opacity var(--_dur-out) var(--_ease),
    transform var(--_dur-out) var(--_ease);
}

.bp-face,
.bp-part-shape,
.bp-wire path,
.bp-wire-path,
.bp-link path,
.bp-wire-pill,
.bp-group-frame,
.bp-riser-pin,
.bp-lifeline-rail,
.bp-callout path,
.bp-slab,
.bp-slab-wall,
.bp-slab-edge,
.bp-seq-frame-box,
.bp-seq-frame-tab,
.bp-seq-frame-div {
  transition:
    stroke var(--_dur-out) var(--_ease),
    stroke-width var(--_dur-out) var(--_ease),
    fill var(--_dur-out) var(--_ease),
    fill-opacity var(--_dur-out) var(--_ease),
    opacity var(--_dur-out) var(--_ease),
    transform var(--_dur-out) var(--_ease);
}

.bp-part:is(.is-dim, .is-lit, .is-pinned, .is-hidden-layer),
.bp-group:is(.is-dim, .is-lit, .is-hidden-layer),
.bp-wire:is(.is-dim, .is-lit, .is-hidden-layer),
.bp-wire-label-group:is(.is-dim, .is-lit, .is-hidden-layer),
.bp-callout:is(.is-dim, .is-lit, .is-hidden-layer),
.bp-dim:is(.is-dim, .is-lit, .is-hidden-layer),
.bp-dim-ext-group:is(.is-dim, .is-lit, .is-hidden-layer),
.bp-note:is(.is-dim, .is-lit, .is-hidden-layer),
.bp-mark:is(.is-dim, .is-lit, .is-hidden-layer),
.bp-lifeline:is(.is-dim, .is-lit, .is-hidden-layer),
.bp-seq-frame:is(.is-dim, .is-lit, .is-hidden-layer) {
  transition-duration: var(--_dur-in);
}

:is(.is-lit, .is-pinned, .is-dim)
  :is(
    .bp-face,
    .bp-part-shape,
    .bp-draw,
    .bp-wire-path,
    .bp-wire-pill,
    .bp-group-frame,
    .bp-riser-pin,
    .bp-lifeline-rail,
    .bp-slab,
    .bp-slab-wall,
    .bp-slab-edge
  ),
.bp-callout.is-lit path {
  transition-duration: var(--_dur-in);
}

.bp-part {
  cursor: pointer;
  outline: none;
}

.bp-part:focus-visible .bp-face {
  stroke: var(--_accent);
  stroke-width: calc(2.1 * var(--bp-sw));
  filter: drop-shadow(0 0 3px color-mix(in oklab, var(--_accent) 55%, transparent));
}

.bp-part.is-lit .bp-face,
.bp-part.is-pinned .bp-face {
  stroke: var(--_accent);
}

.bp-part.is-pinned .bp-face {
  stroke-width: calc(2 * var(--bp-sw));
}

.bp-wire.is-lit .bp-draw,
.bp-callout.is-lit path {
  stroke: var(--_accent);
}

.bp-wire.is-lit .bp-wire-pill,
.bp-wire-label-group.is-lit .bp-wire-pill {
  stroke: var(--_accent);
}

.is-dim {
  opacity: 0.28;
}

.is-hidden-layer {
  opacity: 0;
  pointer-events: none;
}

/* Scroll-reveal draw-in (transition-driven; opacity is never locked by forwards keyframes) */
.is-armed .bp-draw {
  stroke-dashoffset: 1;
  stroke-dasharray: 1 1;
  transition:
    stroke-dashoffset 1100ms var(--_ease)
      calc(var(--i, 0) * 70ms + 150ms),
    stroke var(--_dur-out) var(--_ease),
    stroke-width var(--_dur-out) var(--_ease),
    fill-opacity var(--_dur-out) var(--_ease),
    opacity var(--_dur-out) var(--_ease),
    transform var(--_dur-out) var(--_ease);
}

.is-armed .bp-mark.is-orbit .bp-draw {
  stroke-dasharray: 0.006 0.008;
  stroke-dashoffset: 0;
  opacity: 0;
  transition:
    opacity 900ms var(--_ease) 300ms,
    stroke var(--_dur-out) var(--_ease),
    stroke-width var(--_dur-out) var(--_ease);
}

.is-armed .bp-wire.is-dashed .bp-draw {
  stroke-dasharray: 4 3;
  stroke-dashoffset: 0;
  opacity: 0;
  transition:
    opacity 600ms var(--_ease) calc(var(--i, 0) * 70ms + 300ms),
    stroke var(--_dur-out) var(--_ease),
    stroke-width var(--_dur-out) var(--_ease);
}

.is-armed .bp-part {
  opacity: 0;
  translate: 0 6px;
  transition:
    opacity var(--_dur-out) var(--_ease),
    translate 650ms var(--_ease) calc(var(--i, 0) * 55ms),
    transform var(--_dur-out) var(--_ease);
}

.is-armed.is-iso .bp-part {
  translate: 0 -18px;
}

.is-live .bp-draw {
  stroke-dashoffset: 0;
}

.is-live :is(.bp-mark.is-orbit .bp-draw, .bp-wire.is-dashed .bp-draw) {
  opacity: 1;
}

.is-armed.is-live .bp-part,
.is-armed.is-live.is-iso .bp-part {
  opacity: 1;
  translate: 0 0;
}

.is-armed.is-live .bp-part.is-dim,
.is-armed.is-live.is-iso .bp-part.is-dim {
  opacity: 0.28;
  transition-duration: var(--_dur-in);
}

.is-armed.is-live .bp-part:is(.is-lit, .is-pinned, .is-hidden-layer),
.is-armed.is-live.is-iso .bp-part:is(.is-lit, .is-pinned, .is-hidden-layer) {
  transition-duration: var(--_dur-in);
}

.is-armed.is-live .bp-wire:is(.is-lit, .is-dim) .bp-draw {
  transition:
    stroke-dashoffset 1100ms var(--_ease)
      calc(var(--i, 0) * 70ms + 150ms),
    stroke var(--_dur-in) var(--_ease),
    stroke-width var(--_dur-in) var(--_ease),
    fill-opacity var(--_dur-in) var(--_ease),
    opacity var(--_dur-in) var(--_ease),
    transform var(--_dur-in) var(--_ease);
}

.bp-svg.has-focus .bp-part .bp-face,
.bp-svg.has-focus .bp-part .bp-fill {
  animation: none;
}

.bp-svg .is-hidden-layer,
.bp-svg.is-armed.is-live .is-hidden-layer,
.bp-svg.is-armed.is-live .bp-part.is-hidden-layer,
.bp-svg.is-armed.is-live.is-iso .bp-part.is-hidden-layer,
.bp-svg.is-armed.is-live .bp-group.is-hidden-layer,
.bp-svg.is-armed.is-live .bp-wire.is-hidden-layer,
.bp-svg.is-armed.is-live .bp-wire-label-group.is-hidden-layer,
.bp-svg.is-armed.is-live .bp-lifeline.is-hidden-layer,
.bp-svg.is-armed.is-live .bp-seq-frame.is-hidden-layer,
.bp-svg.is-armed.is-live .bp-dim-ext-group.is-hidden-layer {
  opacity: 0;
  pointer-events: none;
}

.is-live .bp-pulse {
  animation: bp-run 2.6s linear calc(var(--i, 0) * 420ms + 1200ms) infinite;
}

.bp-ping {
  fill: none;
  stroke: var(--_accent);
  stroke-width: 1.25;
  opacity: 0;
  transform-box: view-box;
}

.is-live .bp-ping {
  animation: bp-ping 7s var(--_ease) calc(var(--k, 0) * 450ms + 2.4s)
    infinite;
}

.is-live.is-iso .bp-part:not(.is-accent) .bp-face {
  animation: bp-scan 7s linear calc(var(--k, 0) * 450ms + 2.2s) infinite;
}

.is-live.is-iso .bp-part.is-accent .bp-fill {
  animation: bp-glow 7s linear calc(var(--k, 0) * 450ms + 2.2s) infinite;
}

.is-live .bp-satellite {
  transform-box: view-box;
  animation: bp-orbit 28s linear infinite;
}

@keyframes bp-scan {
  0%,
  100% {
    stroke: var(--bp-line);
  }
  5% {
    stroke: var(--_accent);
  }
  16% {
    stroke: var(--bp-line);
  }
}

@keyframes bp-glow {
  0%,
  100% {
    opacity: 1;
  }
  6% {
    opacity: 0.45;
  }
  18% {
    opacity: 1;
  }
}

@keyframes bp-ping {
  0% {
    opacity: 0.9;
    scale: 1;
  }
  14%,
  100% {
    opacity: 0;
    scale: 4.5;
  }
}

@keyframes bp-orbit {
  to {
    rotate: 360deg;
  }
}

@keyframes bp-run {
  0% {
    stroke-dashoffset: 1;
    opacity: 1;
  }
  90% {
    opacity: 1;
  }
  100% {
    stroke-dashoffset: 0.08;
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bp-svg {
    --_dur: 0ms;
    --_dur-in: 0ms;
    --_dur-out: 0ms;
  }
  .bp-wire path,
  .bp-wire-path,
  .bp-link path,
  .bp-wire-pill,
  .bp-face,
  .bp-part-shape,
  .bp-group-frame,
  .bp-riser-pin,
  .bp-lifeline-rail,
  .bp-callout path,
  .bp-slab,
  .bp-slab-wall,
  .bp-slab-edge,
  .bp-seq-frame-box,
  .bp-seq-frame-tab,
  .bp-seq-frame-div,
  .bp-part,
  .bp-group,
  .bp-wire,
  .bp-wire-label-group,
  .bp-callout,
  .bp-dim,
  .bp-dim-ext-group,
  .bp-note,
  .bp-mark,
  .bp-lifeline,
  .bp-seq-frame,
  .is-armed .bp-draw,
  .is-armed .bp-mark.is-orbit .bp-draw,
  .is-armed .bp-wire.is-dashed .bp-draw,
  .is-armed .bp-part,
  .is-armed.is-live .bp-wire:is(.is-lit, .is-dim) .bp-draw {
    transition: none;
  }
  .is-live .bp-pulse,
  .is-live .bp-ping,
  .is-live.is-iso .bp-part:not(.is-accent) .bp-face,
  .is-live.is-iso .bp-part.is-accent .bp-fill,
  .is-live .bp-satellite {
    animation: none;
  }
}
`.trim()
