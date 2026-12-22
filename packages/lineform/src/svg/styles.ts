/**
 * Self-contained Lineform SVG stylesheet with Cosmofi default & 8 curated
 * ANSI color themes, custom CSS color support, variant styling, glyph-tight
 * text halos, natural display scale caps, smooth drafting animations,
 * interactive focus/dim states, and `prefers-reduced-motion` support.
 */

import { BUILTIN_THEMES_CSS } from './themes'

export const LINEFORM_CSS = `
.lf-svg {
  --_ink: var(--lf-ink, light-dark(#1e1e1e, #e4e4e4));
  --_paper: var(--lf-paper, light-dark(#ffffff, #181818));
  --_border: var(--lf-border, color-mix(in oklab, var(--_ink) 22%, transparent));
  --_muted: var(--lf-muted, color-mix(in oklab, var(--_ink) 64%, var(--_paper)));
  --_overlay: var(--lf-overlay, #0f1115);
  --_overlay-fg: var(--lf-overlay-fg, #f4f4f5);
  --_font: var(--lf-font, ui-sans-serif, system-ui, sans-serif);
  --_mono: var(--lf-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  --_dur: var(--lf-dur, 220ms);
  --_dur-in: var(--lf-dur-in, 220ms);
  --_dur-out: var(--lf-dur-out, 340ms);
  --_ease: var(--lf-ease, cubic-bezier(0.22, 1, 0.36, 1));
  --lf-line: color-mix(in oklab, var(--_ink) 78%, var(--_paper));
  --lf-soft: color-mix(in oklab, var(--_ink) 45%, var(--_paper));
  --lf-minor: color-mix(in oklab, var(--_ink) 6%, transparent);
  --lf-major: color-mix(in oklab, var(--_ink) 13%, transparent);
  --lf-sw: 1;
  display: block;
  width: 100%;
  max-width: min(100%, calc(var(--lf-w, 720px) * 1.15));
  max-height: var(--lf-max-h, 520px);
  height: auto;
  margin-inline: auto;
  overflow: visible;
  color: var(--_ink);
  font-family: var(--_font);
}

:where(.lf-svg) text {
  stroke: none;
  paint-order: stroke fill;
}

${BUILTIN_THEMES_CSS}

.lf-fs-canvas .lf-svg,
.lf-fs-stage .lf-svg {
  max-width: none;
  max-height: none;
  height: 100%;
}

/* Standard ANSI & accent color bindings */
.color-black {
  --_color: var(--lf-ansi-black);
}
.color-red {
  --_color: var(--lf-ansi-red);
}
.color-green {
  --_color: var(--lf-ansi-green);
}
.color-yellow {
  --_color: var(--lf-ansi-yellow);
}
.color-blue {
  --_color: var(--lf-ansi-blue);
}
.color-magenta {
  --_color: var(--lf-ansi-magenta);
}
.color-cyan {
  --_color: var(--lf-ansi-cyan);
}
.color-white {
  --_color: var(--lf-ansi-white);
}
.color-accent {
  --_color: var(--_accent);
}

.lf-variant-technical {
  font-family: var(--_mono);
  --lf-minor: color-mix(in oklab, var(--_ink) 7%, transparent);
  --lf-major: color-mix(in oklab, var(--_ink) 16%, transparent);
}

.lf-variant-minimal {
  --lf-line: color-mix(in oklab, var(--_ink) 56%, var(--_paper));
  --lf-soft: color-mix(in oklab, var(--_ink) 42%, var(--_paper));
}

.lf-minor {
  fill: none;
  stroke: var(--lf-minor);
  stroke-width: calc(1 * var(--lf-sw));
}

.lf-major {
  fill: none;
  stroke: var(--lf-major);
  stroke-width: calc(1 * var(--lf-sw));
}

.lf-iso-grid.is-dashed {
  stroke-dasharray: 3 3;
}

.lf-ruler-frame {
  fill: none;
  stroke: color-mix(in oklab, var(--_ink) 20%, transparent);
  stroke-width: calc(0.8 * var(--lf-sw));
}

.lf-ruler-minor {
  fill: none;
  stroke: color-mix(in oklab, var(--_ink) 28%, transparent);
  stroke-width: calc(0.75 * var(--lf-sw));
}

.lf-ruler-tick {
  fill: none;
  stroke: var(--lf-soft);
  stroke-width: calc(0.95 * var(--lf-sw));
}

.lf-ruler-label {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 9px;
  font-variant-numeric: tabular-nums;
}

.lf-ruler-label.is-y {
  dominant-baseline: central;
}

.lf-hatch {
  fill: none;
  stroke: color-mix(in oklab, var(--_ink) 20%, transparent);
  stroke-width: calc(1 * var(--lf-sw));
}

.lf-grid {
  fill: none;
  stroke: color-mix(in oklab, var(--_ink) 16%, transparent);
  stroke-width: calc(1 * var(--lf-sw));
}

.lf-hatch.is-accent {
  stroke: color-mix(in oklab, var(--_accent) 42%, transparent);
  stroke-width: calc(1.2 * var(--lf-sw));
}

.lf-dot {
  fill: color-mix(in oklab, var(--_ink) 28%, transparent);
}

.lf-arrow {
  fill: none;
  stroke: var(--lf-line);
  stroke-width: calc(1.4 * var(--lf-sw));
  stroke-linecap: round;
  stroke-linejoin: round;
}

.lf-arrow.is-accent {
  stroke: var(--_accent);
}

.lf-arrow.has-color {
  stroke: var(--_color);
}

.lf-marker-dot {
  fill: var(--lf-line);
}

.lf-marker-dot.is-accent {
  fill: var(--_accent);
}

.lf-marker-dot.has-color {
  fill: var(--_color);
}

.lf-group-frame {
  fill: none;
  stroke: var(--lf-soft);
  stroke-width: calc(1 * var(--lf-sw));
}

.lf-group.is-dashed .lf-group-frame {
  stroke-dasharray: 5 4;
}

.lf-group.is-borderless .lf-group-frame {
  stroke: none;
}

.lf-group.is-accent .lf-group-frame {
  stroke: var(--_accent);
}

.lf-group.has-color .lf-group-frame {
  stroke: var(--_color);
}

.lf-group-label {
  --_halo-w: 5.5px;
  fill: var(--_muted);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.01em;
  dominant-baseline: central;
}

.lf-group.has-color .lf-group-label {
  fill: var(--_color);
}

.lf-group-badge-bg,
.lf-node-badge-bg {
  fill: color-mix(in oklab, var(--_paper) 92%, var(--_ink));
  stroke: var(--_border);
  stroke-width: calc(0.85 * var(--lf-sw));
}

.lf-group-badge,
.lf-node-badge {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 9px;
  font-weight: 600;
  text-anchor: middle;
  dominant-baseline: central;
}

.lf-part.has-color .lf-node-badge-bg,
.lf-group.has-color .lf-group-badge-bg {
  fill: color-mix(in oklab, var(--_paper) 94%, var(--_color));
  stroke: color-mix(in oklab, var(--_color) 55%, var(--_paper));
}

.lf-part.has-color .lf-node-badge,
.lf-group.has-color .lf-group-badge {
  fill: var(--_color);
}

.lf-mark :is(circle, path) {
  fill: none;
  stroke: var(--lf-soft);
  stroke-width: calc(1 * var(--lf-sw));
}

.lf-mark .lf-lane-guide {
  stroke: var(--lf-soft);
  stroke-width: calc(0.85 * var(--lf-sw));
  stroke-dasharray: 2 3;
  opacity: 0.25;
}

.lf-mark.is-orbit .lf-draw {
  stroke-dasharray: 0.006 0.008;
}

.lf-mark.is-accent :is(circle, path) {
  stroke: var(--_accent);
}

.lf-mark.has-color :is(circle, path) {
  stroke: var(--_color);
}

.lf-mark .lf-satellite {
  fill: var(--_accent);
  stroke: none;
}

.lf-tick {
  fill: var(--_muted);
  font-size: 10.5px;
  text-anchor: middle;
}

.lf-tick.is-vertical {
  text-anchor: unset;
  dominant-baseline: central;
}

.lf-wire path,
.lf-link path {
  fill: none;
  stroke: var(--lf-line);
  stroke-width: calc(1.25 * var(--lf-sw));
  stroke-linecap: round;
  stroke-linejoin: round;
}

.lf-wire.is-accent .lf-draw,
.lf-link.is-accent .lf-draw {
  stroke: var(--_accent);
}

.lf-wire.has-color .lf-draw {
  stroke: var(--_color);
}

.lf-wire.is-dashed .lf-draw,
.lf-link.is-dashed .lf-draw {
  stroke-dasharray: 4 3;
}

.lf-wire.is-dotted .lf-draw,
.lf-link.is-dotted .lf-draw {
  stroke-dasharray: 2 4;
  stroke-linecap: round;
}

.lf-wire-mid.is-dot {
  fill: var(--_paper);
  stroke: var(--lf-line);
  stroke-width: calc(1.3 * var(--lf-sw));
}

.lf-wire-mid.is-chevron path {
  fill: none;
  stroke: var(--lf-line);
  stroke-width: calc(1.4 * var(--lf-sw));
  stroke-linecap: round;
  stroke-linejoin: round;
}

.lf-wire.is-accent .lf-wire-mid.is-dot,
.lf-wire.is-accent .lf-wire-mid.is-chevron path {
  stroke: var(--_accent);
}

.lf-wire.has-color .lf-wire-mid.is-dot,
.lf-wire.has-color .lf-wire-mid.is-chevron path {
  stroke: var(--_color);
}

.lf-wire:not(.has-color).is-lit .lf-wire-mid.is-dot,
.lf-wire:not(.has-color).is-lit .lf-wire-mid.is-chevron path {
  stroke: var(--_ink);
}

.lf-wire .lf-pulse,
.lf-link .lf-pulse {
  stroke: var(--_accent);
  stroke-width: calc(2.4 * var(--lf-sw));
  stroke-linecap: round;
  stroke-dasharray: 0.08 0.92;
  stroke-dashoffset: 1;
  opacity: 0;
}

.lf-wire.has-color .lf-pulse {
  stroke: var(--_color);
}

.lf-riser-pin {
  fill: var(--_paper);
  stroke: var(--lf-line);
  stroke-width: calc(1.25 * var(--lf-sw));
}

.lf-wire.is-accent .lf-riser-pin {
  stroke: var(--_accent);
}

.lf-wire.has-color .lf-riser-pin {
  stroke: var(--_color);
}

.lf-wire:not(.has-color).is-lit .lf-riser-pin {
  stroke: var(--_ink);
}

.lf-wire-pill {
  fill: var(--_paper);
  stroke: var(--_border);
  stroke-width: calc(0.85 * var(--lf-sw));
}

.lf-wire-label,
.lf-link-label {
  fill: var(--_muted);
  font-size: 10.5px;
  font-weight: 500;
  text-anchor: middle;
  dominant-baseline: central;
}

.lf-wire-label-group.has-color .lf-wire-pill {
  stroke: color-mix(in oklab, var(--_color) 55%, var(--_paper));
}

.lf-wire-label-group.has-color .lf-wire-label {
  fill: var(--_color);
}

.lf-part {
  --_stroke: var(--lf-line);
  --_stroke-w: calc(1.25 * var(--lf-sw));
  --_surface: var(--_paper);
  cursor: pointer;
  outline: none;
}

.lf-face {
  fill: var(--_surface, var(--_paper));
  stroke: var(--_stroke, var(--lf-line));
  stroke-width: var(--_stroke-w, calc(1.25 * var(--lf-sw)));
  stroke-linecap: round;
  stroke-linejoin: round;
}

.lf-face.is-surface {
  stroke: none;
}

.lf-face.is-frame {
  fill: none;
  pointer-events: none;
}

.lf-fill {
  stroke: none;
  pointer-events: none;
}

.lf-slab {
  fill: color-mix(in oklab, var(--_ink) 16%, var(--_paper));
  stroke: var(--lf-line);
  stroke-width: calc(1.25 * var(--lf-sw));
  stroke-linejoin: round;
}

.lf-slab-wall {
  fill: color-mix(in oklab, var(--_ink) 16%, var(--_paper));
  stroke: none;
}

.lf-slab-wall.is-wall-left {
  fill: color-mix(in oklab, var(--_ink) 12%, var(--_paper));
}

.lf-slab-wall.is-wall-right {
  fill: color-mix(in oklab, var(--_ink) 22%, var(--_paper));
}

.lf-wall-dots {
  stroke: none;
  pointer-events: none;
}

.lf-slab-crease {
  fill: none;
  stroke: color-mix(in oklab, var(--lf-line) 55%, var(--_paper));
  stroke-width: calc(0.95 * var(--lf-sw));
  stroke-linecap: round;
}

.lf-slab-layer-line {
  fill: none;
  stroke: color-mix(in oklab, var(--lf-line) 65%, var(--_paper));
  stroke-width: calc(0.95 * var(--lf-sw));
  stroke-linecap: round;
}

.lf-shadow.is-dots {
  stroke: none;
  opacity: 0.72;
}

.lf-shadow.is-soft {
  fill: color-mix(in oklab, var(--_ink) 14%, transparent);
  stroke: none;
}

.lf-chrome-bar {
  fill: color-mix(in oklab, var(--_ink) 4%, var(--_paper));
  stroke: none;
}

.lf-chrome-sep {
  fill: none;
  stroke: color-mix(in oklab, var(--_stroke, var(--lf-line)) 45%, var(--_paper));
  stroke-width: calc(0.85 * var(--lf-sw));
}

.lf-chrome-dot {
  fill: color-mix(in oklab, var(--_stroke, var(--lf-soft)) 55%, var(--_paper));
  stroke: none;
}

.lf-chrome-title {
  font-size: 11px;
  font-weight: 600;
}

.lf-skeleton-line {
  fill: color-mix(in oklab, var(--_stroke, var(--_ink)) 16%, var(--_paper));
  stroke: none;
}

.lf-part-divider {
  fill: none;
  stroke: color-mix(in oklab, var(--_stroke, var(--lf-line)) 35%, transparent);
  stroke-width: calc(0.85 * var(--lf-sw));
}

.lf-icon {
  color: var(--_stroke, var(--_ink));
  overflow: visible;
  pointer-events: none;
}

.lf-art {
  color: var(--_ink);
  overflow: hidden;
  pointer-events: none;
}

.lf-symbol-path {
  fill: currentColor;
  stroke: none;
}

.lf-axis-line {
  fill: none;
  stroke: var(--_stroke, var(--lf-line));
  stroke-width: calc(1.25 * var(--lf-sw));
  stroke-linecap: round;
}

.lf-axis-tick {
  fill: none;
  stroke: var(--_stroke, var(--lf-soft));
  stroke-width: calc(1.05 * var(--lf-sw));
  stroke-linecap: round;
}

.lf-axis-label {
  fill: var(--_muted);
  font-size: 10.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  dominant-baseline: central;
}

.lf-axis-unit {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 9.5px;
  font-weight: 600;
  dominant-baseline: central;
}

.lf-axis-title {
  fill: var(--_ink);
  font-size: 11.5px;
  font-weight: 600;
  dominant-baseline: central;
}

.lf-slab-edge {
  fill: none;
  stroke: var(--lf-line);
  stroke-width: calc(1.3 * var(--lf-sw));
  stroke-linecap: round;
}

.lf-iso-band {
  stroke: color-mix(in oklab, var(--lf-line) 55%, var(--_paper));
  stroke-width: calc(0.9 * var(--lf-sw));
}

.lf-store-cap {
  fill: none;
  stroke: var(--_stroke, var(--lf-line));
  stroke-width: calc(1.15 * var(--lf-sw));
  stroke-linecap: round;
}

.lf-bus-stripe,
.lf-chip-pin {
  fill: none;
  stroke: var(--_stroke, var(--lf-line));
  stroke-width: calc(1 * var(--lf-sw));
  stroke-linecap: round;
}

.lf-chip-notch {
  fill: color-mix(in oklab, var(--_stroke, var(--lf-soft)) 75%, var(--_paper));
  stroke: none;
}

/* New shapes: region, cards, state circles, record, packet */
.lf-part.is-region {
  --_stroke: var(--lf-soft);
  --_surface: color-mix(in oklab, var(--_ink) 2.5%, var(--_paper));
}

.lf-part.is-region .lf-face {
  stroke-dasharray: 5 4;
}

.lf-part.is-region.is-solid-border .lf-face {
  stroke-dasharray: none;
}

.lf-part.is-region.is-borderless .lf-face {
  stroke: none;
}

.lf-cards-back {
  fill: color-mix(in oklab, var(--_stroke, var(--_ink)) 4%, var(--_paper));
  stroke: color-mix(in oklab, var(--_stroke, var(--lf-soft)) 65%, var(--_paper));
  stroke-width: calc(1.1 * var(--lf-sw));
}

.lf-cards-back.is-surface {
  stroke: none;
}

.lf-cards-back.is-frame {
  fill: none;
  pointer-events: none;
}

.lf-part.is-state-initial {
  --_stroke: var(--_color, var(--_ink));
  --_surface: var(--_color, var(--_ink));
}

.lf-part.is-state-terminal {
  --_stroke: var(--_color, var(--_ink));
  --_stroke-w: calc(1.5 * var(--lf-sw));
}

.lf-state-dot {
  fill: var(--_stroke, var(--_ink));
  stroke: var(--_stroke, var(--_ink));
}

.lf-state-ring {
  fill: var(--_paper);
  stroke: var(--_stroke, var(--_ink));
  stroke-width: var(--_stroke-w, calc(1.5 * var(--lf-sw)));
}

.lf-record-header {
  fill: color-mix(in oklab, var(--_ink) 6%, var(--_paper));
  stroke: none;
}

.lf-record-title {
  font-family: var(--_font);
  font-weight: 600;
  stroke: none;
}

.lf-record-sep,
.lf-packet-sep {
  fill: none;
  stroke: color-mix(in oklab, var(--_stroke, var(--lf-line)) 78%, var(--_paper));
  stroke-width: calc(1 * var(--lf-sw));
}

.lf-record-row-sep {
  fill: none;
  stroke: color-mix(in oklab, var(--_stroke, var(--_ink)) 22%, transparent);
  stroke-width: calc(0.75 * var(--lf-sw));
}

.lf-record-name {
  fill: var(--_ink);
  font-size: 11.5px;
  font-weight: 500;
  dominant-baseline: central;
}

.lf-record-type {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 10px;
  text-anchor: end;
  dominant-baseline: central;
}

.lf-packet-tick {
  fill: none;
  stroke: color-mix(in oklab, var(--_stroke, var(--lf-soft)) 65%, var(--_paper));
  stroke-width: calc(0.85 * var(--lf-sw));
}

.lf-packet-offset {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 8.5px;
  font-variant-numeric: tabular-nums;
  text-anchor: middle;
}

.lf-packet-title {
  fill: var(--_muted);
  font-size: 10.5px;
  font-weight: 600;
  text-anchor: middle;
  dominant-baseline: central;
}

.lf-packet-name {
  fill: var(--_ink);
  font-size: 11.5px;
  font-weight: 600;
  text-anchor: middle;
  dominant-baseline: central;
}

.lf-packet-bits {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 9px;
  text-anchor: middle;
  dominant-baseline: central;
}

.lf-record-row-tint,
.lf-packet-cell-tint {
  fill: color-mix(in oklab, var(--_color, var(--_accent)) 8%, transparent);
  stroke: none;
}

.lf-record-badge-bg,
.lf-packet-badge-bg {
  fill: color-mix(in oklab, var(--_color, var(--_ink)) 10%, var(--_paper));
  stroke: color-mix(in oklab, var(--_color, var(--_ink)) 38%, transparent);
  stroke-width: calc(0.8 * var(--lf-sw));
}

.lf-record-badge,
.lf-packet-badge {
  fill: var(--_color, var(--_muted));
  font-family: var(--_mono);
  font-size: 8.5px;
  font-weight: 600;
  text-anchor: middle;
  dominant-baseline: central;
}

/* Sequence diagrams: lifelines & combined fragment frames */
.lf-lifeline-rail {
  stroke: var(--lf-soft);
  stroke-width: calc(1.1 * var(--lf-sw));
  stroke-dasharray: 5 4;
}

.lf-lifeline.is-lit .lf-lifeline-rail {
  stroke-width: calc(1.5 * var(--lf-sw));
}

.lf-lifeline:not(.has-color).is-lit .lf-lifeline-rail {
  stroke: var(--_ink);
}

.lf-lifeline.has-color .lf-lifeline-rail {
  stroke: var(--_color);
}

.lf-seq-frame-box {
  fill: color-mix(in oklab, var(--_ink) 2%, transparent);
  stroke: var(--lf-soft);
  stroke-width: calc(1 * var(--lf-sw));
  stroke-dasharray: 5 3;
}

.lf-seq-frame.is-loop .lf-seq-frame-box {
  stroke-dasharray: none;
}

.lf-seq-frame-tab {
  fill: color-mix(in oklab, var(--_ink) 7%, var(--_paper));
  stroke: var(--lf-soft);
  stroke-width: calc(1 * var(--lf-sw));
}

.lf-seq-frame-kind {
  fill: var(--_ink);
  font-family: var(--_mono);
  font-size: 9.5px;
  font-weight: 700;
  text-anchor: middle;
  dominant-baseline: central;
}

.lf-seq-frame-cond {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 10px;
  font-weight: 500;
  dominant-baseline: central;
}

.lf-seq-frame-div {
  stroke: var(--lf-soft);
  stroke-width: calc(1 * var(--lf-sw));
  stroke-dasharray: 4 3;
}

.lf-seq-frame.has-color
  :is(.lf-seq-frame-box, .lf-seq-frame-tab, .lf-seq-frame-div) {
  stroke: var(--_color);
}

.lf-seq-frame.has-color .lf-seq-frame-tab {
  fill: color-mix(in oklab, var(--_color) 12%, var(--_paper));
}

.lf-port-pin {
  fill: var(--_paper);
  stroke: var(--_stroke, var(--lf-line));
  stroke-width: calc(1.1 * var(--lf-sw));
}

.lf-port-label {
  fill: var(--_muted);
  font-family: var(--_mono);
  font-size: 9px;
  font-weight: 500;
  dominant-baseline: central;
}

.lf-link-cue {
  fill: none;
  stroke: color-mix(in oklab, var(--_stroke, var(--lf-soft)) 75%, var(--_paper));
  stroke-width: calc(1.15 * var(--lf-sw));
  stroke-linecap: round;
  stroke-linejoin: round;
}

.lf-href {
  color: inherit;
  text-decoration: none;
}

.lf-part.fill-solid {
  --_surface: var(--_ink);
}

.fill-solid :is(.lf-label, .lf-note, .lf-record-name, .lf-packet-name) {
  fill: var(--_paper);
}

.fill-solid .lf-record-header {
  fill: color-mix(in oklab, var(--_paper) 10%, var(--_ink));
}

.fill-solid :is(.lf-store-cap, .lf-bus-stripe, .lf-link-cue, .lf-record-sep, .lf-packet-sep, .lf-chrome-sep, .lf-part-divider) {
  stroke: var(--_paper);
}

.fill-solid :is(.lf-icon, .lf-art) {
  color: var(--_paper);
}

.fill-solid .lf-skeleton-line {
  fill: color-mix(in oklab, var(--_paper) 28%, var(--_ink));
}

.lf-part.is-accent {
  --_stroke: var(--_accent);
  --_stroke-w: calc(1.65 * var(--lf-sw));
}

.lf-part.is-accent:not(.fill-solid):not(.is-state-initial) {
  --_surface: color-mix(in oklab, var(--_accent) 6%, var(--_paper));
}

.lf-part.has-color {
  --_stroke: var(--_color);
  --_stroke-w: calc(1.65 * var(--lf-sw));
}

.lf-part.has-color:not(.fill-solid):not(.is-state-initial) {
  --_surface: color-mix(in oklab, var(--_color) 6%, var(--_paper));
}

.lf-part:is(.is-accent, .has-color):not(.fill-solid) .lf-record-header {
  fill: color-mix(in oklab, var(--_stroke) 12%, var(--_paper));
}

.lf-part:is(.is-accent, .has-color) :is(.lf-slab, .lf-slab-wall) {
  fill: color-mix(in oklab, var(--_stroke) 32%, var(--_paper));
}

.lf-part:is(.is-accent, .has-color) .lf-slab-wall.is-wall-left {
  fill: color-mix(in oklab, var(--_stroke) 22%, var(--_paper));
}

.lf-part:is(.is-accent, .has-color) .lf-slab-wall.is-wall-right {
  fill: color-mix(in oklab, var(--_stroke) 38%, var(--_paper));
}

.lf-part:is(.is-accent, .has-color) :is(.lf-slab, .lf-slab-edge, .lf-slab-crease, .lf-slab-layer-line) {
  stroke: var(--_stroke);
}

.lf-part:is(.is-accent, .has-color) .lf-iso-band {
  stroke: color-mix(in oklab, var(--_stroke) 65%, var(--_paper));
}

.lf-part :is(.lf-label, .lf-note) {
  --_halo: var(--_surface, var(--_paper));
}

.lf-label {
  fill: var(--_ink);
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: -0.01em;
  dominant-baseline: central;
}

.lf-part.is-mono .lf-label,
.lf-label.is-mono,
.lf-lane.is-mono,
.lf-axis-label.is-mono,
.lf-axis-title.is-mono {
  font-family: var(--_mono);
}

.lf-part .lf-label.is-external {
  --_halo: var(--_paper);
  font-size: 11.5px;
  font-weight: 600;
}

.lf-note {
  fill: var(--_muted);
  font-size: 11px;
  font-weight: 400;
  dominant-baseline: central;
}

.lf-lane {
  fill: var(--_muted);
  font-size: 12px;
  font-weight: 500;
  dominant-baseline: central;
}

.lf-halo {
  paint-order: stroke fill;
  stroke: var(--_halo, var(--_paper));
  stroke-width: var(--_halo-w, 3.8px);
  stroke-linejoin: round;
  stroke-linecap: round;
}

:is(.fill-hatch, .fill-dots, .fill-grid, .fill-accent) .lf-note {
  fill: var(--lf-line);
}

.is-center {
  text-anchor: middle;
}

.lf-dim path,
.lf-dim-ext-group path {
  fill: none;
  stroke: var(--lf-soft);
  stroke-width: calc(1 * var(--lf-sw));
}

.lf-dim .lf-ext,
.lf-dim-ext-group .lf-ext {
  stroke-dasharray: 2 2;
}

.lf-dim.is-accent path,
.lf-dim-ext-group.is-accent path {
  stroke: var(--_accent);
}

.lf-dim.has-color path,
.lf-dim-ext-group.has-color path {
  stroke: var(--_color);
}

.lf-dim-label {
  --_halo-w: 8px;
  fill: var(--_ink);
  font-size: 11.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  text-anchor: middle;
  dominant-baseline: central;
}

.lf-dim.is-accent .lf-dim-label {
  fill: var(--_accent);
}

.lf-dim.has-color .lf-dim-label {
  fill: var(--_color);
}

.lf-callout path {
  fill: none;
  stroke: var(--lf-soft);
  stroke-width: calc(1 * var(--lf-sw));
}

.lf-pin {
  fill: var(--_accent);
}

.lf-badge {
  fill: var(--_ink);
}

.lf-badge-n {
  fill: var(--_paper);
  font-size: 8.5px;
  font-weight: 600;
  text-anchor: middle;
  dominant-baseline: central;
}

.lf-callout-text {
  fill: var(--_ink);
  font-size: 12.5px;
  font-weight: 500;
  dominant-baseline: central;
}

.lf-callout.is-flip .lf-callout-text {
  text-anchor: end;
}

/* Interactive states: standalone, interruptible bidirectional transitions */
.lf-part,
.lf-group,
.lf-wire,
.lf-wire-label-group,
.lf-callout,
.lf-dim,
.lf-dim-ext-group,
.lf-note,
.lf-mark,
.lf-lifeline,
.lf-seq-frame {
  transition:
    opacity var(--_dur-out) var(--_ease),
    transform var(--_dur-out) var(--_ease);
}

.lf-face,
.lf-part-shape,
.lf-record-header,
.lf-record-sep,
.lf-record-row-sep,
.lf-packet-sep,
.lf-packet-tick,
.lf-store-cap,
.lf-bus-stripe,
.lf-chip-pin,
.lf-cards-back,
.lf-port-pin,
.lf-link-cue,
.lf-wire path,
.lf-wire-path,
.lf-link path,
.lf-wire-pill,
.lf-group-frame,
.lf-riser-pin,
.lf-lifeline-rail,
.lf-callout path,
.lf-slab,
.lf-slab-wall,
.lf-slab-edge,
.lf-seq-frame-box,
.lf-seq-frame-tab,
.lf-seq-frame-div {
  transition:
    stroke var(--_dur-out) var(--_ease),
    stroke-width var(--_dur-out) var(--_ease),
    fill var(--_dur-out) var(--_ease),
    fill-opacity var(--_dur-out) var(--_ease),
    opacity var(--_dur-out) var(--_ease),
    transform var(--_dur-out) var(--_ease);
}

.lf-part:is(.is-dim, .is-lit, .is-pinned, .is-target, .is-hidden-layer),
.lf-group:is(.is-dim, .is-lit, .is-hidden-layer),
.lf-wire:is(.is-dim, .is-lit, .is-hidden-layer),
.lf-wire-label-group:is(.is-dim, .is-lit, .is-hidden-layer),
.lf-callout:is(.is-dim, .is-lit, .is-hidden-layer),
.lf-dim:is(.is-dim, .is-lit, .is-hidden-layer),
.lf-dim-ext-group:is(.is-dim, .is-lit, .is-hidden-layer),
.lf-note:is(.is-dim, .is-lit, .is-hidden-layer),
.lf-mark:is(.is-dim, .is-lit, .is-hidden-layer),
.lf-lifeline:is(.is-dim, .is-lit, .is-hidden-layer),
.lf-seq-frame:is(.is-dim, .is-lit, .is-hidden-layer) {
  transition-duration: var(--_dur-in);
}

:is(.is-lit, .is-pinned, .is-target, .is-dim)
  :is(
    .lf-face,
    .lf-part-shape,
    .lf-record-header,
    .lf-record-sep,
    .lf-record-row-sep,
    .lf-packet-sep,
    .lf-packet-tick,
    .lf-store-cap,
    .lf-bus-stripe,
    .lf-chip-pin,
    .lf-cards-back,
    .lf-port-pin,
    .lf-link-cue,
    .lf-draw,
    .lf-wire-path,
    .lf-wire-pill,
    .lf-group-frame,
    .lf-riser-pin,
    .lf-lifeline-rail,
    .lf-slab,
    .lf-slab-wall,
    .lf-slab-edge
  ),
.lf-callout.is-lit path {
  transition-duration: var(--_dur-in);
}

/* Connected lit parts keep 100% of their original color */
.lf-part.is-lit {
  --_stroke-w: calc(1.65 * var(--lf-sw));
}

.lf-part.has-color.is-lit {
  --_stroke: var(--_color);
}

.lf-part.has-color.is-lit:not(.fill-solid):not(.is-state-initial) {
  --_surface: color-mix(in oklab, var(--_color) 11%, var(--_paper));
}

.lf-part:not(.has-color).is-lit {
  --_stroke: var(--_ink);
}

.lf-part:not(.has-color).is-lit:not(.fill-solid):not(.is-state-initial) {
  --_surface: color-mix(in oklab, var(--_ink) 4%, var(--_paper));
}

/* Directly hovered/pinned target emphasizes in its own color */
.lf-part:is(.is-pinned, .is-target),
.lf-part.has-color:is(.is-pinned, .is-target) {
  --_stroke: var(--_color, var(--_accent));
  --_stroke-w: calc(2 * var(--lf-sw));
}

.lf-part:is(.is-pinned, .is-target):not(.fill-solid):not(.is-state-initial),
.lf-part.has-color:is(.is-pinned, .is-target):not(.fill-solid):not(
    .is-state-initial
  ) {
  --_surface: color-mix(
    in oklab,
    var(--_color, var(--_accent)) 14%,
    var(--_paper)
  );
}

.lf-part:is(.is-pinned, .is-target):not(.fill-solid) .lf-record-header {
  fill: color-mix(
    in oklab,
    var(--_color, var(--_accent)) 18%,
    var(--_paper)
  );
}

.lf-part:focus-visible,
.lf-part.has-color:focus-visible {
  --_stroke: var(--_color, var(--_accent));
  --_stroke-w: calc(2.1 * var(--lf-sw));
}

.lf-part:focus-visible .lf-face:not(.is-surface) {
  filter: drop-shadow(
    0 0 3px color-mix(in oklab, var(--_color, var(--_accent)) 55%, transparent)
  );
}

/* Connected lit wires preserve their original color */
.lf-wire.is-lit .lf-draw {
  stroke-width: calc(1.8 * var(--lf-sw));
}

.lf-wire.has-color.is-lit .lf-draw {
  stroke: var(--_color);
}

.lf-wire:not(.has-color).is-lit .lf-draw {
  stroke: var(--_ink);
}

.lf-callout.is-lit path {
  stroke: var(--_ink);
}

.lf-wire.has-color.is-lit .lf-wire-pill,
.lf-wire-label-group.has-color.is-lit .lf-wire-pill {
  stroke: var(--_color);
}

.lf-wire:not(.has-color).is-lit .lf-wire-pill,
.lf-wire-label-group:not(.has-color).is-lit .lf-wire-pill {
  stroke: var(--_ink);
}

.is-dim {
  opacity: 0.22;
}

.is-hidden-layer {
  opacity: 0;
  pointer-events: none;
}

/* Scroll-reveal draw-in (transition-driven; opacity is never locked by forwards keyframes) */
.is-armed .lf-draw {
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

.is-armed .lf-mark.is-orbit .lf-draw {
  stroke-dasharray: 0.006 0.008;
  stroke-dashoffset: 0;
  opacity: 0;
  transition:
    opacity 900ms var(--_ease) 300ms,
    stroke var(--_dur-out) var(--_ease),
    stroke-width var(--_dur-out) var(--_ease);
}

.is-armed .lf-wire.is-dashed .lf-draw {
  stroke-dasharray: 4 3;
  stroke-dashoffset: 0;
  opacity: 0;
  transition:
    opacity 600ms var(--_ease) calc(var(--i, 0) * 70ms + 300ms),
    stroke var(--_dur-out) var(--_ease),
    stroke-width var(--_dur-out) var(--_ease);
}

.is-armed .lf-wire.is-dotted .lf-draw {
  stroke-dasharray: 2 4;
  stroke-dashoffset: 0;
  opacity: 0;
  transition:
    opacity 600ms var(--_ease) calc(var(--i, 0) * 70ms + 300ms),
    stroke var(--_dur-out) var(--_ease),
    stroke-width var(--_dur-out) var(--_ease);
}

.is-armed .lf-part {
  opacity: 0;
  translate: 0 6px;
  transition:
    opacity var(--_dur-out) var(--_ease),
    translate 650ms var(--_ease) calc(var(--i, 0) * 55ms),
    transform var(--_dur-out) var(--_ease);
}

.is-armed.is-iso .lf-part {
  translate: 0 -18px;
}

.is-live .lf-draw {
  stroke-dashoffset: 0;
}

.is-live :is(.lf-mark.is-orbit .lf-draw, .lf-wire.is-dashed .lf-draw, .lf-wire.is-dotted .lf-draw) {
  opacity: 1;
}

.is-armed.is-live .lf-part,
.is-armed.is-live.is-iso .lf-part {
  opacity: 1;
  translate: 0 0;
}

.is-armed.is-live .lf-part.is-dim,
.is-armed.is-live.is-iso .lf-part.is-dim {
  opacity: 0.22;
  transition-duration: var(--_dur-in);
}

.is-armed.is-live .lf-part:is(.is-lit, .is-pinned, .is-target, .is-hidden-layer),
.is-armed.is-live.is-iso .lf-part:is(.is-lit, .is-pinned, .is-target, .is-hidden-layer) {
  transition-duration: var(--_dur-in);
}

.is-armed.is-live .lf-wire:is(.is-lit, .is-dim) .lf-draw {
  transition:
    stroke-dashoffset 1100ms var(--_ease)
      calc(var(--i, 0) * 70ms + 150ms),
    stroke var(--_dur-in) var(--_ease),
    stroke-width var(--_dur-in) var(--_ease),
    fill-opacity var(--_dur-in) var(--_ease),
    opacity var(--_dur-in) var(--_ease),
    transform var(--_dur-in) var(--_ease);
}

.lf-svg.has-focus .lf-part .lf-face,
.lf-svg.has-focus .lf-part .lf-fill {
  animation: none;
}

.lf-svg .is-hidden-layer,
.lf-svg.is-armed.is-live .is-hidden-layer,
.lf-svg.is-armed.is-live .lf-part.is-hidden-layer,
.lf-svg.is-armed.is-live.is-iso .lf-part.is-hidden-layer,
.lf-svg.is-armed.is-live .lf-group.is-hidden-layer,
.lf-svg.is-armed.is-live .lf-wire.is-hidden-layer,
.lf-svg.is-armed.is-live .lf-wire-label-group.is-hidden-layer,
.lf-svg.is-armed.is-live .lf-lifeline.is-hidden-layer,
.lf-svg.is-armed.is-live .lf-seq-frame.is-hidden-layer,
.lf-svg.is-armed.is-live .lf-dim-ext-group.is-hidden-layer {
  opacity: 0;
  pointer-events: none;
}

.is-live .lf-pulse {
  animation: lf-run 2.6s linear calc(var(--i, 0) * 420ms + 1200ms) infinite;
}

.lf-ping {
  fill: none;
  stroke: var(--_accent);
  stroke-width: 1.25;
  opacity: 0;
  transform-box: view-box;
}

.is-live .lf-ping {
  animation: lf-ping 7s var(--_ease) calc(var(--k, 0) * 450ms + 2.4s)
    infinite;
}

.is-live.is-iso .lf-part:not(.is-accent) .lf-face:not(.is-surface) {
  animation: lf-scan 7s linear calc(var(--k, 0) * 450ms + 2.2s) infinite;
}

.is-live.is-iso .lf-part.is-accent .lf-fill {
  animation: lf-glow 7s linear calc(var(--k, 0) * 450ms + 2.2s) infinite;
}

.is-live .lf-satellite {
  transform-box: view-box;
  animation: lf-orbit 28s linear infinite;
}

@keyframes lf-scan {
  0%,
  100% {
    stroke: var(--lf-line);
  }
  5% {
    stroke: var(--_accent);
  }
  16% {
    stroke: var(--lf-line);
  }
}

@keyframes lf-glow {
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

@keyframes lf-ping {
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

@keyframes lf-orbit {
  to {
    rotate: 360deg;
  }
}

@keyframes lf-run {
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
  .lf-svg {
    --_dur: 0ms;
    --_dur-in: 0ms;
    --_dur-out: 0ms;
  }
  .lf-wire path,
  .lf-wire-path,
  .lf-link path,
  .lf-wire-pill,
  .lf-face,
  .lf-part-shape,
  .lf-record-header,
  .lf-record-sep,
  .lf-record-row-sep,
  .lf-packet-sep,
  .lf-packet-tick,
  .lf-store-cap,
  .lf-bus-stripe,
  .lf-chip-pin,
  .lf-cards-back,
  .lf-port-pin,
  .lf-link-cue,
  .lf-group-frame,
  .lf-riser-pin,
  .lf-lifeline-rail,
  .lf-callout path,
  .lf-slab,
  .lf-slab-wall,
  .lf-slab-edge,
  .lf-seq-frame-box,
  .lf-seq-frame-tab,
  .lf-seq-frame-div,
  .lf-part,
  .lf-group,
  .lf-wire,
  .lf-wire-label-group,
  .lf-callout,
  .lf-dim,
  .lf-dim-ext-group,
  .lf-note,
  .lf-mark,
  .lf-lifeline,
  .lf-seq-frame,
  .is-armed .lf-draw,
  .is-armed .lf-mark.is-orbit .lf-draw,
  .is-armed .lf-wire.is-dashed .lf-draw,
  .is-armed .lf-wire.is-dotted .lf-draw,
  .is-armed .lf-part,
  .is-armed.is-live .lf-wire:is(.is-lit, .is-dim) .lf-draw {
    transition: none;
  }
  .is-live .lf-pulse,
  .is-live .lf-ping,
  .is-live.is-iso .lf-part:not(.is-accent) .lf-face:not(.is-surface),
  .is-live.is-iso .lf-part.is-accent .lf-fill,
  .is-live .lf-satellite {
    animation: none;
  }
}
`.trim()
