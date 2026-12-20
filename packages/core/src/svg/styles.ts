/**
 * Self-contained Blueprint SVG stylesheet with `--bp-*` design tokens,
 * variant styling, smooth drafting animations, interactive focus/dim
 * states, and `prefers-reduced-motion` support.
 */

export const BLUEPRINT_CSS = `
.bp-svg {
  --_ink: var(--bp-ink, light-dark(#1e1e1e, #e4e4e4));
  --_paper: var(--bp-paper, light-dark(#ffffff, #181818));
  --_accent: var(--bp-accent, light-dark(#2563eb, #60a5fa));
  --_border: var(--bp-border, color-mix(in oklab, var(--_ink) 22%, transparent));
  --_muted: var(--bp-muted, color-mix(in oklab, var(--_ink) 64%, var(--_paper)));
  --_overlay: var(--bp-overlay, #0f1115);
  --_overlay-fg: var(--bp-overlay-fg, #f4f4f5);
  --_font: var(--bp-font, ui-sans-serif, system-ui, sans-serif);
  --_mono: var(--bp-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  --_dur: var(--bp-dur, 180ms);
  --_ease: var(--bp-ease, cubic-bezier(0.2, 0.9, 0.3, 1));
  --bp-line: color-mix(in oklab, var(--_ink) 78%, var(--_paper));
  --bp-soft: color-mix(in oklab, var(--_ink) 45%, var(--_paper));
  --bp-minor: color-mix(in oklab, var(--_ink) 6%, transparent);
  --bp-major: color-mix(in oklab, var(--_ink) 13%, transparent);
  --bp-sw: 1;
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
  color: var(--_ink);
  font-family: var(--_font);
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

.bp-ruler-tick {
  fill: none;
  stroke: var(--bp-soft);
  stroke-width: calc(0.9 * var(--bp-sw));
}

.bp-ruler-label {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 9px;
  font-variant-numeric: tabular-nums;
}

.bp-hatch {
  fill: none;
  stroke: color-mix(in oklab, var(--_ink) 40%, transparent);
  stroke-width: calc(1 * var(--bp-sw));
}

.bp-hatch.is-accent {
  stroke: var(--_accent);
  stroke-width: calc(1.3 * var(--bp-sw));
}

.bp-dot {
  fill: color-mix(in oklab, var(--_ink) 52%, transparent);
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

.bp-group-label {
  fill: var(--_muted);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.bp-group-badge-bg {
  fill: color-mix(in oklab, var(--_ink) 8%, var(--_paper));
  stroke: var(--_border);
  stroke-width: calc(0.85 * var(--bp-sw));
}

.bp-group-badge {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 9.5px;
  font-weight: 600;
  text-anchor: middle;
}

.bp-mark :is(circle, path) {
  fill: none;
  stroke: var(--bp-soft);
  stroke-width: calc(1 * var(--bp-sw));
}

.bp-mark.is-orbit .bp-draw {
  stroke-dasharray: 0.006 0.008;
}

.bp-mark.is-accent :is(circle, path) {
  stroke: var(--_accent);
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

.bp-wire path,
.bp-link path {
  fill: none;
  stroke: var(--bp-line);
  stroke-width: calc(1.25 * var(--bp-sw));
  stroke-linecap: round;
  stroke-linejoin: round;
  transition:
    stroke var(--_dur) var(--_ease),
    opacity var(--_dur) var(--_ease);
}

.bp-wire.is-accent .bp-draw,
.bp-link.is-accent .bp-draw {
  stroke: var(--_accent);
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

.bp-riser-pin {
  fill: var(--_paper);
  stroke: var(--bp-line);
  stroke-width: calc(1.25 * var(--bp-sw));
}

.bp-wire.is-accent .bp-riser-pin,
.bp-wire.is-lit .bp-riser-pin {
  stroke: var(--_accent);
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

.bp-face {
  fill: var(--_paper);
  stroke: var(--bp-line);
  stroke-width: calc(1.25 * var(--bp-sw));
  stroke-linecap: round;
  stroke-linejoin: round;
  transition:
    stroke var(--_dur) var(--_ease),
    fill var(--_dur) var(--_ease);
}

.bp-fill {
  stroke: none;
  pointer-events: none;
}

.bp-slab {
  fill: color-mix(in oklab, var(--_ink) 16%, var(--_paper));
  stroke: var(--bp-line);
  stroke-width: calc(1.25 * var(--bp-sw));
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
}

.fill-solid :is(.bp-store-cap, .bp-bus-stripe, .bp-link-cue) {
  stroke: var(--_paper);
}

.bp-part.is-accent .bp-face {
  stroke: var(--_accent);
  stroke-width: calc(1.65 * var(--bp-sw));
}

.bp-part.is-accent .bp-slab {
  fill: color-mix(in oklab, var(--_accent) 38%, var(--_paper));
  stroke: var(--_accent);
}

.bp-label {
  fill: var(--_ink);
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: -0.01em;
  stroke: none;
}

.bp-note {
  fill: var(--_muted);
  font-size: 11px;
  stroke: none;
}

.bp-lane {
  fill: var(--_muted);
  font-size: 12px;
  font-weight: 500;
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

.bp-group-label.bp-halo,
.bp-wire-label.bp-halo {
  stroke-width: 6px;
}

.bp-dim-label.bp-halo {
  stroke-width: 10px;
}

:is(.fill-hatch, .fill-dots, .fill-grid, .fill-accent)
  :is(.bp-label, .bp-note).bp-halo {
  stroke-width: 7px;
}

:is(.fill-hatch, .fill-dots, .fill-grid, .fill-accent)
  .bp-note:not(.bp-halo) {
  fill: var(--bp-line);
}

.is-center {
  text-anchor: middle;
}

.bp-dim path {
  fill: none;
  stroke: var(--bp-soft);
  stroke-width: calc(1 * var(--bp-sw));
}

.bp-dim .bp-ext {
  stroke-dasharray: 2 2;
}

.bp-dim.is-accent path {
  stroke: var(--_accent);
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

/* Interactive states: hover, pin, dim, hidden layers, focus ring */
.bp-part,
.bp-group,
.bp-wire,
.bp-wire-label-group,
.bp-callout,
.bp-dim,
.bp-mark {
  transition: opacity var(--_dur) var(--_ease);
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

/* Scroll-reveal draw-in */
.is-armed .bp-draw {
  stroke-dashoffset: 1;
  stroke-dasharray: 1 1;
  transition: stroke-dashoffset 1100ms var(--_ease)
    calc(var(--i, 0) * 70ms + 150ms);
}

.is-armed .bp-mark.is-orbit .bp-draw {
  stroke-dasharray: 0.006 0.008;
  stroke-dashoffset: 0;
  opacity: 0;
  transition: opacity 900ms var(--_ease) 300ms;
}

.is-armed .bp-wire.is-dashed .bp-draw {
  stroke-dasharray: 4 3;
  stroke-dashoffset: 0;
  opacity: 0;
  transition: opacity 600ms var(--_ease) calc(var(--i, 0) * 70ms + 300ms);
}

.is-armed .bp-part {
  opacity: 0;
  translate: 0 6px;
  transition:
    opacity 600ms var(--_ease) calc(var(--i, 0) * 60ms),
    translate 700ms var(--_ease) calc(var(--i, 0) * 60ms);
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
}

.bp-svg .is-hidden-layer,
.bp-svg.is-armed.is-live .is-hidden-layer,
.bp-svg.is-armed.is-live .bp-part.is-hidden-layer,
.bp-svg.is-armed.is-live.is-iso .bp-part.is-hidden-layer,
.bp-svg.is-armed.is-live .bp-group.is-hidden-layer,
.bp-svg.is-armed.is-live .bp-wire.is-hidden-layer,
.bp-svg.is-armed.is-live .bp-wire-label-group.is-hidden-layer {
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
  }
  .bp-wire path,
  .bp-link path,
  .bp-face,
  .bp-part,
  .bp-group,
  .bp-wire-label-group,
  .bp-callout,
  .bp-dim,
  .bp-mark,
  .is-armed .bp-draw,
  .is-armed .bp-mark.is-orbit .bp-draw,
  .is-armed .bp-wire.is-dashed .bp-draw,
  .is-armed .bp-part {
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
