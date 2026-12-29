import { wasm, field, step, setup } from './helpers.mjs'
import { create, globals } from 'webgpu'
import { build } from 'esbuild'
import assert from 'node:assert/strict'
Object.assign(globalThis, globals)
const [{ text }] = (
  await build({
    entryPoints: ['web/gpu.ts'],
    format: 'esm',
    bundle: true,
    loader: { '.wgsl': 'text' },
    write: false,
  })
).outputFiles
const { GPU } = await import('data:text/javascript;base64,' + Buffer.from(text).toString('base64'))
const gpu = create([])
const adapter = await gpu.requestAdapter()
if (!adapter) throw Error('WebGPU adapter unavailable')
console.log(adapter.info.description)
const device = await adapter.requestDevice()
device.onuncapturederror = (e) => {
  console.error(e.error.message)
  process.exit(1)
}
const a = await wasm(),
  b = await wasm()
const view = { mode: 3, c: 0, gain: 50, log: 1, wire: 1, dim: 0, ring: [128, 128, 68] }
// Give throughput its own native device and process. On Windows the Dawn
// test adapter can crash on new submissions after texture readback.
if (process.argv.includes('--throughput')) await throughput()
else await verify()
device.destroy()

async function verify() {
  const n = 256
  // Reconfigure a running pair of initially point-driven wires, without
  // resetting either solver. Compare both the uploaded slots and the fields.
  for (const w of [a, b]) {
    w.init(n)
    w.paint(1, 1, 2, 40, 80, 120, 80)
    w.paint(1, 1, 2, 160, 120, 160, 200)
  }
  const wires = new GPU(device, b, n)
  for (const [horizontal, vertical] of [
    [0, 0],
    [1, 0],
    [1, 2],
    [0, 2],
    [0, 0],
  ]) {
    for (const w of [a, b]) {
      w.edit()
      w.source(80, 80, horizontal, 0, 0.8)
      w.source(160, 160, vertical, 70, 0.65)
      w.configure(0.95, 4, 1, 0, Number(w === a))
    }
    wires.upload()
    const tags = new Uint32Array((await wires.inspect(3)).buffer)
    assert.deepEqual(tags, new Uint32Array(a.memory.buffer, a.buffer(0), n * n))
    for (const offset of [-2, -1, 1, 2]) {
      assert.equal(tags[(80 + offset) * n + 80] & 3, horizontal ? 0 : 1)
      assert.equal(tags[160 * n + 160 + offset] & 3, vertical ? 0 : 1)
    }
    step(a, 32)
    await wires.frame(32, { ...view, mode: 0 }, true, -1, false)
    const e = await wires.inspect(1)
    compare(e, field(a, n, 1), 2)
    compare(e, field(a, n, 2), 2, 1)
    compare(await wires.inspect(2), field(a, n))
    if (horizontal) assert(Math.abs(e[2 * (80 * n + 80)]) > 0.001)
    if (vertical) assert(Math.abs(e[2 * (160 * n + 160) + 1]) > 0.001)
  }
  wires.close()
  console.log('PASS CPU/WebGPU live feed changes, one-cell wire gaps and restored metal')
  setup(a, n, 1)
  setup(b, n, 0)
  const g = new GPU(device, b, n)
  g.upload()
  for (const [mode, c] of [
    [0, 0],
    [1, 1],
    [2, 2],
    [3, 0],
  ]) {
    view.mode = mode
    view.c = c
    a.clear_stats()
    b.clear_stats()
    g.reset(false)
    for (let i = 0; i < 4; i++) {
      step(a, 32, c, mode)
      const polar = await g.frame(32, view, true, 0, true)
      if (polar) compare(polar, new Float32Array(a.memory.buffer, a.polar(...view.ring), 360), 1, 0, 2e-5)
    }
    const e = await g.inspect(1),
      h = await g.inspect(2)
    console.log(
      'mode',
      mode,
      'max abs error Hz,Ex,Ey,wire power,trace',
      compare(h, field(a, n)),
      compare(e, field(a, n, 1), 2),
      compare(e, field(a, n, 2), 2, 1),
      compare(await g.inspect(5), field(a, n, 3), 4, 3, 1e-5),
      compare(
        new Float32Array(b.memory.buffer, b.buffer(3), 512),
        new Float32Array(a.memory.buffer, a.buffer(3), 512),
      ),
    )
  }
  function compare(x, y, stride = 1, start = 0, tol = 0.0001) {
    let max = 0
    for (let i = 0; i < y.length; i++) max = Math.max(max, Math.abs(x[i * stride + start] - y[i]))
    assert(max < tol, 'max abs error ' + max + ' exceeds ' + tol)
    return max.toExponential(2)
  }
  // The test backend renders to a readable RGBA texture. Check the final
  // conductor colors independently of just comparing the physics buffers.
  for (const wire of [0, 1, 2]) {
    const pixels = device.createBuffer({
      size: 4 * n * n,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    })
    view.wire = wire
    await g.frame(0, view, true, -1, false)
    const enc = device.createCommandEncoder()
    enc.copyTextureToBuffer({ texture: g.target }, { buffer: pixels, bytesPerRow: n * 4 }, [n, n])
    device.queue.submit([enc.finish()])
    await pixels.mapAsync(GPUMapMode.READ)
    const rendered = new Uint8Array(pixels.getMappedRange()).slice()
    pixels.unmap()
    pixels.destroy()
    const ptr = a.draw(view.c, view.mode, view.gain, view.log, wire, 0)
    const cpu = new Uint8Array(a.memory.buffer, ptr, 4 * n * n)
    const metal = new Uint32Array(a.memory.buffer, a.buffer(0), n * n)
    let error = 0,
      count = 0
    for (let j = 0; j < n * n; j++)
      if (metal[j] === 1) {
        count++
        for (let c = 0; c < 4; c++) error = Math.max(error, Math.abs(rendered[4 * j + c] - cpu[4 * j + c]))
      }
    assert(count > 0 && error <= 2, 'wire ' + wire + ' color mismatch ' + error)
    console.log('PASS wire mode', wire, 'max color error', error, 'across', count, 'conductor cells')
  }
  g.close()
}
async function throughput() {
  view.mode = 0
  console.log('grid | CPU steps/s | GPU 8x8 | GPU 16x16 | GPU 32x8 (batch 16 with render)')
  for (const n of [256, 512, 1024, 2048]) {
    setup(a, n, 1)
    step(a, 8)
    const count = Math.max(8, (1024 * 256 ** 2) / n ** 2)
    let t = performance.now()
    step(a, count)
    const rates = [n, Math.round((count * 1000) / (performance.now() - t))]
    setup(b, n, 0)
    for (const [x, y] of [
      [8, 8],
      [16, 16],
      [32, 8],
    ]) {
      const g = new GPU(device, b, n, undefined, x, y)
      g.upload()
      for (let j = 0; j < 3; j++) await g.frame(16, view, true, -1, false)
      t = performance.now()
      let total = 0
      do {
        await g.frame(16, view, true, -1, false)
        total += 16
      } while (performance.now() - t < 280)
      rates.push(Math.round((total * 1000) / (performance.now() - t)))
      g.close()
    }
    console.log(rates.join(' | '))
  }
}
