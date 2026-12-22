import { describe, expect, test } from 'bun:test'

import { VERSION } from '#src'

describe('@lineform/svelte', () => {
  test('re-exports version from core', () => {
    expect(VERSION).toBe('0.4.0')
  })
})
