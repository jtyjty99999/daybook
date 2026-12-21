import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('.', import.meta.url))
if (process.platform === 'darwin' && !process.env.ESBUILD_BINARY_PATH) {
  const paths = [process.arch, 'arm64', 'x64'].map(
    (a) => root + 'node_modules/@esbuild/darwin-' + a + '/bin/esbuild'
  )
  const binary = paths.find((p) => existsSync(p))
  if (binary) process.env.ESBUILD_BINARY_PATH = binary
}
const { build } = await import('esbuild')
export async function bundle(write = true) {
  return build({
    write,
    absWorkingDir: root,
    entryPoints: ['src/app.jsx'],
    bundle: true,
    outfile: 'public/app.js',
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await bundle()
