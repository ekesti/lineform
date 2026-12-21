<script lang="ts">
  import type {
    PlannedLayer,
    PlannedStep,
    TraceMode,
  } from '@ekesti/blueprint-core'

  import { captionSwap, slideFade } from './motion.ts'
  import type { ResolvedBlueprintLabels } from './types.ts'

  interface Props {
    readonly steps: readonly PlannedStep[]
    readonly layers: readonly PlannedLayer[]
    readonly activeStepIndex: number
    readonly activeStep: PlannedStep | undefined
    readonly pinnedPart: string | undefined
    readonly traceMode: TraceMode
    readonly hiddenLayers: ReadonlySet<string>
    readonly labels: ResolvedBlueprintLabels
    readonly onPrevStep: () => void
    readonly onNextStep: () => void
    readonly onGoToStep: (index: number) => void
    readonly onResetStep: () => void
    readonly onTraceMode: (mode: TraceMode) => void
    readonly onClearPin: () => void
    readonly onToggleLayer: (layerId: string) => void
  }

  let {
    steps,
    layers,
    activeStepIndex,
    activeStep,
    pinnedPart,
    traceMode,
    hiddenLayers,
    labels,
    onPrevStep,
    onNextStep,
    onGoToStep,
    onResetStep,
    onTraceMode,
    onClearPin,
    onToggleLayer,
  }: Props = $props()

  const traceModes = $derived<
    readonly { readonly id: TraceMode; readonly label: string }[]
  >([
    { id: 'direct', label: labels.traceDirect },
    { id: 'upstream', label: labels.traceUpstream },
    { id: 'downstream', label: labels.traceDownstream },
    { id: 'all', label: labels.traceAll },
  ])

  const stepCounter = $derived(
    activeStepIndex >= 0
      ? `${activeStepIndex + 1} / ${steps.length}`
      : `${steps.length} steps`,
  )
</script>

<div class="bp-controls" transition:slideFade={{ duration: 230, y: -4 }}>
  {#if steps.length > 0}
    <div class="bp-stepper" role="group" aria-label="Walkthrough steps">
      <div class="bp-stepper-nav">
        <button
          type="button"
          class="bp-btn"
          aria-label={labels.prevStep}
          onclick={onPrevStep}
        >
          <span aria-hidden="true">←</span>
        </button>

        <div class="bp-step-dots" role="tablist" aria-label="Steps">
          {#each steps as step, index (step.id)}
            <button
              type="button"
              role="tab"
              class={[
                'bp-step-dot',
                { 'is-active': index === activeStepIndex },
              ]}
              aria-selected={index === activeStepIndex}
              aria-label="{index + 1}. {step.title}"
              title="{index + 1}. {step.title}"
              onclick={() => onGoToStep(index)}
            >
              <span class="bp-step-pip" aria-hidden="true"></span>
            </button>
          {/each}
        </div>

        <button
          type="button"
          class="bp-btn"
          aria-label={labels.nextStep}
          onclick={onNextStep}
        >
          <span aria-hidden="true">→</span>
        </button>

        <span class="bp-step-count">{stepCounter}</span>

        {#if activeStepIndex >= 0}
          <button
            type="button"
            class="bp-chip bp-reset-chip"
            transition:captionSwap={{ duration: 180, y: 0 }}
            onclick={onResetStep}
          >
            {labels.reset}
          </button>
        {/if}
      </div>

      <div class="bp-step-caption" aria-live="polite">
        {#key activeStep?.id ?? '__idle__'}
          {#if activeStep}
            <div
              class="bp-step-caption-item"
              in:captionSwap={{ duration: 220, y: 4 }}
              out:captionSwap={{ duration: 130, y: -3 }}
            >
              <strong class="bp-step-title">{activeStep.title}</strong>
              {#if activeStep.caption}
                <span class="bp-step-sep" aria-hidden="true">—</span>
                <span class="bp-step-text">{activeStep.caption}</span>
              {/if}
            </div>
          {/if}
        {/key}
      </div>
    </div>
  {/if}

  {#if pinnedPart !== undefined || layers.length > 0}
    <div
      class="bp-pill-rows"
      transition:slideFade={{ duration: 220, y: -4 }}
    >
      {#if pinnedPart !== undefined}
        <div
          class="bp-pill-group bp-trace-bar"
          role="group"
          aria-label="Path trace mode"
          transition:slideFade={{ duration: 220, y: -4 }}
        >
          <span class="bp-group-caption">Trace</span>
          {#each traceModes as mode (mode.id)}
            <button
              type="button"
              class={[
                'bp-chip',
                'bp-trace-chip',
                { 'is-active': traceMode === mode.id },
              ]}
              aria-pressed={traceMode === mode.id}
              onclick={() => onTraceMode(mode.id)}
            >
              {mode.label}
            </button>
          {/each}
          <button
            type="button"
            class="bp-chip is-clear"
            aria-label={labels.clearPin}
            onclick={onClearPin}
          >
            {labels.clearPin}
          </button>
        </div>
      {/if}

      {#if layers.length > 0}
        <div class="bp-pill-group" role="group" aria-label={labels.layers}>
          <span class="bp-group-caption">{labels.layers}</span>
          {#each layers as layer (layer.id)}
            <button
              type="button"
              class={[
                'bp-chip',
                'bp-layer-chip',
                {
                  'is-active': !hiddenLayers.has(layer.id),
                  'is-off': hiddenLayers.has(layer.id),
                },
              ]}
              aria-pressed={!hiddenLayers.has(layer.id)}
              onclick={() => onToggleLayer(layer.id)}
            >
              <span class="bp-layer-dot" aria-hidden="true"></span>
              <span>{layer.label ?? layer.id}</span>
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .bp-controls {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-top: 0.5rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--_border);
    color: var(--_ink);
    font-family: var(--_font);
  }

  .bp-stepper {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
  }

  .bp-stepper-nav {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }

  .bp-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 1.65rem;
    height: 1.65rem;
    padding: 0 0.35rem;
    border: 1px solid var(--_border);
    border-radius: 4px;
    background: var(--_paper);
    color: var(--_ink);
    font-family: var(--_mono);
    font-size: 0.75rem;
    line-height: 1;
    cursor: pointer;
    transition:
      border-color 180ms var(--_ease),
      color 180ms var(--_ease),
      background-color 180ms var(--_ease),
      transform 140ms var(--_ease);
  }

  .bp-btn:is(:hover, :focus-visible) {
    border-color: var(--_accent);
    background: color-mix(in oklab, var(--_accent) 7%, var(--_paper));
    color: var(--_accent);
    outline: none;
  }

  .bp-btn:active {
    transform: translateY(1px) scale(0.96);
  }

  .bp-step-dots {
    display: inline-flex;
    align-items: center;
    gap: 0.125rem;
  }

  .bp-step-dot {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 1.35rem;
    height: 1.65rem;
    padding: 0 0.25rem;
    border: 0;
    background: transparent;
    cursor: pointer;
  }

  .bp-step-pip {
    width: 7px;
    height: 7px;
    border: 1px solid var(--_muted);
    border-radius: 999px;
    background: transparent;
    transition:
      width 220ms var(--_ease),
      background-color 220ms var(--_ease),
      border-color 220ms var(--_ease),
      transform 220ms var(--_ease);
  }

  .bp-step-dot.is-active .bp-step-pip {
    width: 20px;
    border-color: var(--_accent);
    background: var(--_accent);
  }

  .bp-step-dot:is(:hover, :focus-visible) .bp-step-pip {
    border-color: var(--_accent);
    transform: scale(1.12);
  }

  .bp-step-dot.is-active:is(:hover, :focus-visible) .bp-step-pip {
    transform: none;
  }

  .bp-step-dot:focus-visible {
    outline: 1px solid var(--_accent);
    border-radius: 3px;
  }

  .bp-step-count {
    padding: 0 0.25rem;
    color: var(--_muted);
    font-family: var(--_mono);
    font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
  }

  .bp-step-caption {
    display: grid;
    align-items: center;
    flex: 1 1 14rem;
    min-height: 1.25rem;
    color: var(--_muted);
    font-size: 0.8rem;
    line-height: 1.4;
  }

  .bp-step-caption-item {
    grid-area: 1 / 1;
  }

  .bp-step-title {
    color: var(--_ink);
    font-weight: 600;
  }

  .bp-step-sep {
    margin: 0 0.3rem;
    opacity: 0.6;
  }

  .bp-pill-rows {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem 0.75rem;
  }

  .bp-pill-group {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem;
  }

  .bp-group-caption {
    margin-right: 0.1rem;
    color: var(--_muted);
    font-family: var(--_mono);
    font-size: 0.675rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .bp-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    height: 1.55rem;
    padding: 0 0.5rem;
    border: 1px solid var(--_border);
    border-radius: 4px;
    background: transparent;
    color: var(--_muted);
    font-family: var(--_mono);
    font-size: 0.7rem;
    font-weight: 500;
    cursor: pointer;
    transition:
      border-color 180ms var(--_ease),
      background-color 180ms var(--_ease),
      color 180ms var(--_ease),
      opacity 180ms var(--_ease),
      transform 140ms var(--_ease);
  }

  .bp-layer-chip {
    transition:
      border-color 200ms var(--_ease),
      background-color 200ms var(--_ease),
      color 200ms var(--_ease),
      opacity 200ms var(--_ease),
      transform 140ms var(--_ease);
  }

  .bp-layer-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--_accent);
    flex-shrink: 0;
    transition:
      transform 200ms var(--_ease),
      opacity 200ms var(--_ease),
      background-color 200ms var(--_ease);
  }

  .bp-chip:is(:hover, :focus-visible) {
    border-color: var(--_accent);
    color: var(--_ink);
    outline: none;
  }

  .bp-chip:active {
    transform: scale(0.97);
  }

  .bp-chip.is-active {
    border-color: color-mix(in oklab, var(--_accent) 55%, var(--_border));
    background: color-mix(in oklab, var(--_accent) 11%, var(--_paper));
    color: var(--_ink);
  }

  .bp-chip.is-off {
    opacity: 0.58;
    text-decoration: line-through;
  }

  .bp-chip.is-off .bp-layer-dot {
    background: var(--_muted);
    opacity: 0.35;
    transform: scale(0.45);
  }

  .bp-chip.is-clear {
    color: var(--_muted);
  }

  @media (prefers-reduced-motion: reduce) {
    .bp-btn,
    .bp-step-pip,
    .bp-chip,
    .bp-layer-chip,
    .bp-layer-dot {
      transition: none;
    }
  }
</style>
