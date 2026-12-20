import { readFileSync } from 'node:fs'

import { plugin } from 'bun'
import { compile } from 'svelte/compiler'

plugin({
  name: 'svelte-ssr-test-loader',
  setup(build) {
    build.onLoad({ filter: /\.svelte$/ }, ({ path }) => {
      const source = readFileSync(path, 'utf8')
      const { js } = compile(source, {
        filename: path,
        generate: 'server',
        css: 'injected',
      })
      return { contents: js.code, loader: 'js' }
    })
  },
})
