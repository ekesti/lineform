import { describe, expect, test } from 'bun:test'

import { BLUEPRINT_SVELTE_VERSION } from '#src/index.ts'

describe('@ekesti/blueprint-svelte', () => {
  test('re-exports version from core', () => {
    expect(BLUEPRINT_SVELTE_VERSION).toBe('0.1.0')
  })
})
