import { execSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { build } from 'esbuild'

rmSync('dist-worker', { recursive: true, force: true })

await build({
  entryPoints: ['worker/index.ts'],
  outfile: 'dist-worker/worker.js',
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  mainFields: ['module', 'main'],
  conditions: ['workerd', 'worker', 'browser', 'import'],
  external: ['cloudflare:workers'],
  logLevel: 'info',
})

execSync('npx vite build', { stdio: 'inherit' })
