import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { wasm } from './helpers.mjs'

const [{ text }] = (
  await build({
    stdin: {
      contents: "export * from './web/volume/model.ts'; export * from './web/volume/sections.ts'",
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: 'esm',
  })
).outputFiles
const { CpuSections, preset3, stamp, mesh, tune, decodeProject, pitch } = await import(
  'data:text/javascript;base64,' + Buffer.from(text).toString('base64')
)

for (const n of [256, 512]) {
  const p = preset3(5, n)
  assert.equal(pitch(n), n === 512 ? 1.5 : 3)
  p.rods[0].width = 40
  const parts = mesh(decodeProject(JSON.stringify(p)))
  assert(parts[0].r > 2)
  assert(parts.every((r) => r.gaps[0].cell === n / 2))
}
console.log('PASS fine grid dimensions, wide rods, feeds and project reload')

const image = (w, n, axis, layer, mode) =>
  new Uint8Array(w.memory.buffer, w.vol_slice(axis, layer, mode, 80), 4 * n * n).slice()
const four = () => Promise.all(Array.from({ length: 4 }, () => wasm()))

// Cross the split with both metal and a driven gap. Compare every live
// vector and RMS lane on a small reference grid before testing full sizes.
async function seams() {
  const n = 64,
    ref = await wasm(),
    cores = await four()
  const parts = new CpuSections(cores, n)
  ref.vol_init(n, 1)
  const p = preset3(3, n),
    rods = mesh(p)
  stamp(ref, rods)
  tune(ref, p.feeds)
  parts.reset(rods)
  for (let i = 0; i < 6; i++) {
    ref.vol_step(12, 1)
    parts.advance(12, 1, p.feeds, 2)
  }
  assert.equal(cores[0].vol_time(), ref.vol_time())
  for (const kind of [1, 2]) {
    const raw = new Float32Array(ref.memory.buffer, ref.vol_buffer(kind), 4 * n ** 3)
    const len = n ** 3
    cores.forEach((w, i) => {
      const local = new Float32Array(w.memory.buffer, w.vol_buffer(kind) + (i ? 16 * n * n : 0), len)
      assert.deepEqual(local, raw.subarray(i * len, (i + 1) * len))
    })
  }
  for (const mode of [0, 1, 2, 5, 7]) {
    parts.advance(0, 1, p.feeds, mode)
    for (const axis of [0, 1, 2])
      assert.deepEqual(image(cores[0], n, axis, 32, mode), image(ref, n, axis, 32, mode))
  }
  console.log('PASS split CPU fields and all three slice directions match the single-domain reference')
}
await seams()

// Optional, up to six GiB RAM. Check a real wave straddling both halves.
async function large(n) {
  const start = performance.now()
  const p = preset3(0, n)
  const [w, ...rest] = n === 512 ? await four() : [await wasm()]
  const parts = n === 512 ? new CpuSections([w, ...rest], n) : null
  if (parts) parts.reset(mesh(p))
  else {
    w.vol_init(n, 1)
    stamp(w, mesh(p))
    tune(w, p.feeds)
  }
  const ready = performance.now()
  if (parts) parts.advance(4, 1, p.feeds, 3)
  else w.vol_step(4, 1)
  const rgba = image(w, n, 1, n / 2, 3)
  const lit = (x, z) => rgba[4 * (x + n * (n - 1 - z)) + 2] + rgba[4 * (x + n * (n - 1 - z))]
  assert(lit(n / 2, n / 2 - 1) > 0 && lit(n / 2, n / 2 + 2) > 0)
  assert(Math.abs(w.vol_time() - (4 * 0.5 * pitch(n)) / 299.792458) < 1e-9)
  console.log(
    'PASS ' + n + '³ CPU, 4 steps and full slice, init / run ms',
    Math.round(ready - start),
    Math.round(performance.now() - ready),
  )
}
if (process.argv.includes('--large')) {
  await large(256)
  await large(512)
}
