import { describe, expect, test } from 'bun:test'

import { LINEFORM_SVELTE_VERSION } from '#src'

describe('@lineform/svelte', () => {
  test('re-exports version from core', () => {
    expect(LINEFORM_SVELTE_VERSION).toBe('0.2.0')
  })
})
