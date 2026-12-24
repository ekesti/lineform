import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'

import { defineConfig } from 'tsdown'
import {
  API,
  DiagnosticCategory,
  formatDiagnostics,
} from 'typescript/async'
import { createFileSystemLayer } from 'typescript/fs'

const require = createRequire(import.meta.url)

function build_dts_project(config: Record<string, unknown>) {
  const compilerOptions =
    (config.compilerOptions as Record<string, unknown> | undefined) ?? {}
  return {
    ...config,
    include: ['src'],
    contentMappers: [
      {
        package: dirname(
          require.resolve('@sveltejs/ts-content-mapper/package.json'),
        ),
        include: ['src/**/*.svelte'],
        options: { mode: 'dts' },
      },
    ],
    compilerOptions: {
      ...compilerOptions,
      noEmit: false,
      declaration: true,
      emitDeclarationOnly: true,
      rootDir: 'src',
      declarationDir: 'dist/types',
    },
  }
}

async function write_output_files(
  files: ReadonlyMap<string, { readonly text: string }>,
): Promise<void> {
  await Promise.all(
    [...files.entries()].map(async ([file, { text }]) => {
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, text, 'utf8')
    }),
  )
}

async function emit_snapshot_dts(
  api: API,
  tsconfig: string,
  project: Record<string, unknown>,
): Promise<void> {
  const snapshot = await api.createSnapshot({
    openProjects: [tsconfig],
    fileSystem: createFileSystemLayer([
      [tsconfig, JSON.stringify(project)],
    ]),
  })
  try {
    const program = snapshot.getConfiguredProject(tsconfig)?.program
    if (!program) throw new Error(`Failed to load ${tsconfig}`)
    const result = await program.emitToString()
    const errors = result.diagnostics.filter(
      (d) => d.category === DiagnosticCategory.Error,
    )
    if (errors.length > 0) throw new Error(formatDiagnostics(errors, api))
    await write_output_files(result.outputFiles)
  } finally {
    await snapshot.dispose()
  }
}

async function emit_svelte_dts(): Promise<void> {
  const cwd = process.cwd()
  const tsconfig = resolve(cwd, 'tsconfig.json')
  const api = new API({ cwd, runExternalCode: true })
  try {
    const { config } = await api.readConfigFile(tsconfig)
    const project = build_dts_project(
      (config ?? {}) as Record<string, unknown>,
    )
    await emit_snapshot_dts(api, tsconfig, project)
  } finally {
    await api.close()
  }
}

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
  onSuccess: emit_svelte_dts,
})
