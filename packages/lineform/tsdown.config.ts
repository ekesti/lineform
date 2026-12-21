import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    analyze: 'src/analyze/index.ts',
    dsl: 'src/dsl/index.ts',
    interact: 'src/interact/index.ts',
    ir: 'src/ir/index.ts',
    layout: 'src/layout/index.ts',
    route: 'src/route/index.ts',
    svg: 'src/svg/index.ts',
  },
  format: 'esm',
  fixedExtension: false,
  dts: true,
  clean: true,
  treeshake: true,
})
