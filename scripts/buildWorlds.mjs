import { writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { z } from 'zod'

// Keep validation out of the viewer that runs on a creator's website.
const outdir = 'dist'
await build({
  entryPoints: ['src/creator.ts', 'src/host.ts', 'src/manifest.ts'],
  bundle: true,
  format: 'esm',
  outdir,
  outExtension: { '.js': '.mjs' },
  external: ['zod'],
  logLevel: 'info',
})
const { worldManifestV1 } = await import('../dist/manifest.mjs')
await writeFile(
  `${outdir}/atlas.schema.json`,
  `${JSON.stringify(z.toJSONSchema(worldManifestV1), null, 2)}\n`,
)
