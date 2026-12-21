<script lang="ts">
  import { page } from '$app/state'
  import { Lineform, Tab, Tabs } from '@ekesti/prophecy/docs'
  import { strings } from '@ekesti/prophecy/runtime'
  import type { ComponentProps } from 'svelte'

  const t = strings('lineformDocs', {
    view: 'Diagram view',
    diagram: 'Diagram',
    source: 'Source',
  })

  let { children, ...rest }: ComponentProps<typeof Lineform> = $props()

  const showTabs = $derived(Boolean(children) && !page.data?.isLanding)
  const badge = $derived(
    [rest.variant, rest.theme].filter(Boolean).join(' · ') || undefined,
  )
  const tabSeeds = $derived([
    { label: t.diagram(), value: 'diagram' },
    { label: t.source(), value: 'source', badge },
  ])
</script>

{#if showTabs}
  <Tabs label={t.view()} tabs={tabSeeds}>
    <Tab label={t.diagram()} value="diagram">
      <Lineform {...rest} />
    </Tab>
    <Tab label={t.source()} value="source" {badge}>
      {@render children?.()}
    </Tab>
  </Tabs>
{:else}
  <Lineform {...rest} />
{/if}
