import { build } from 'esbuild'
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises'
await mkdir('dist', { recursive: true })
await copyFile('node_modules/lucide/LICENSE', 'dist/icons-license.txt')
await build({
  entryPoints: ['web/app.ts', 'web/worker.ts', 'web/volume/lab.ts', 'web/volume/worker.ts'],
  outdir: 'dist',
  target: 'es2022',
  bundle: true,
  format: 'iife',
  loader: { '.wgsl': 'text' },
  minify: true,
})
for (const name of ['mark.svg', 'style.css']) await copyFile('web/' + name, 'dist/' + name)
await copyFile('target/wasm32-unknown-unknown/release/fluxlab.wasm', 'dist/fluxlab.wasm')
for (const [font, src] of Object.entries({
  inter: '@fontsource-variable/inter/files/inter-latin-wght-normal',
  plex: '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal',
})) {
  await copyFile('node_modules/' + src + '.woff2', 'dist/' + font + '.woff2')
  await copyFile('node_modules/' + src.split('/files/')[0] + '/LICENSE', 'dist/' + font + '-license.txt')
}
// Both entry points work from disk. External modules and fetch() can be
// blocked on file URLs, so embed the worker, WASM and every UI asset.
const read = (name, enc = 'utf8') => readFile('dist/' + name, enc)
const worker =
  'globalThis.fluxWasm="' + (await read('fluxlab.wasm', 'base64')) + '";' + (await read('worker.js'))
const boot =
  'globalThis.fluxWorker=URL.createObjectURL(new Blob([' +
  JSON.stringify(worker) +
  '],{type:"text/javascript"}));'
let css = await read('style.css')
for (const family of ['inter', 'plex'])
  css = css.replace(
    family + '.woff2',
    'data:font/woff2;base64,' + (await read(family + '.woff2', 'base64')),
  )
const script = boot + (await read('app.js'))
const licenses = await Promise.all(['icons', 'inter', 'plex'].map((n) => read(n + '-license.txt')))
const offline = (await readFile('web/shell.html', 'utf8'))
  .replaceAll('./mark.svg', 'data:image/svg+xml;base64,' + (await read('mark.svg', 'base64')))
  .replace('<link rel="stylesheet" href="./style.css">', () => '<style>' + css + '</style>')
  .replace(
    '<script src="./app.js"></script>',
    () => '<script>' + script.replaceAll('</script', '<\\/script') + '</script>',
  )
  .replace('</html>', () => '<!--' + licenses.join('\n').replaceAll('--', '- -') + '-->\n</html>')
if (!offline.includes(boot) || offline.includes('src="./app.js"')) {
  throw Error('Missing embedded Fluxlab runtime')
}
for (const name of ['index.html', 'Fluxlab.html']) await writeFile('dist/' + name, offline)

const worker3 =
  'globalThis.fluxWasm="' + (await read('fluxlab.wasm', 'base64')) + '";' + (await read('volume/worker.js'))
const code3 =
  'globalThis.fluxWorker=URL.createObjectURL(new Blob([' +
  JSON.stringify(worker3) +
  '],{type:"text/javascript"}));' +
  (await read('volume/lab.js'))
const volumeCss = await readFile('web/volume/lab.css', 'utf8')
const lab = (await readFile('web/volume/lab.html', 'utf8'))
  .replaceAll('./mark.svg', 'data:image/svg+xml;base64,' + (await read('mark.svg', 'base64')))
  .replace('<!-- styles -->', () => '<style>' + css + volumeCss + '</style>')
  .replace('<!-- runtime -->', () => '<script>' + code3.replaceAll('</script', '<\\/script') + '</script>')
  .replace('</html>', () => '<!--' + licenses.join('\n').replaceAll('--', '- -') + '-->\n</html>')
await writeFile('dist/Fluxlab-3D.html', lab)
