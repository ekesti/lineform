import { createRequire } from 'node:module'
import { resolve } from 'node:path'

import { emitDts } from 'svelte2tsx'
import { defineConfig } from 'tsdown'

const require = createRequire(import.meta.url)

export default defineConfig({
  entry: ['src/**/*.ts'],
  format: 'esm',
  fixedExtension: false,
  unbundle: true,
  dts: false,
  clean: true,
  deps: {
    neverBundle: [/^lineform(\/|$)/, 'svelte', /^svelte\//, /\.svelte$/],
  },
  copy: [{ from: 'src/**/*.svelte', to: 'dist', flatten: false }],
  async onSuccess() {
    await emitDts({
      libRoot: resolve('src'),
      svelteShimsPath: require.resolve('svelte2tsx/svelte-shims-v4.d.ts'),
      declarationDir: resolve('dist'),
      tsconfig: resolve('tsconfig.json'),
    })
  },
})
