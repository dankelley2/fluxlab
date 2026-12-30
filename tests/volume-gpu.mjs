import { create, globals } from 'webgpu'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { wasm } from './helpers.mjs'
Object.assign(globalThis, globals)
const [{ text }] = (
  await build({
    stdin: {
      contents:
        "export * from './web/volume/gpu.ts'; export * from './web/volume/model.ts';export * from './web/volume/scene.ts'",
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: 'esm',
    loader: { '.wgsl': 'text' },
  })
).outputFiles
const { GridGPU, stamp, mesh, preset3, volumeView, tune } = await import(
  'data:text/javascript;base64,' + Buffer.from(text).toString('base64')
)
const provider = create([])
const adapter = await provider.requestAdapter()
if (!adapter) throw Error('No WebGPU adapter')
const device = await adapter.requestDevice()
device.onuncapturederror = (e) => {
  console.error(e.error.message)
  process.exit(1)
}
const a = await wasm(),
  b = await wasm()
async function read(size, copy) {
  const buffer = device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
  const encoder = device.createCommandEncoder()
  copy(encoder, buffer)
  device.queue.submit([encoder.finish()])
  await buffer.mapAsync(GPUMapMode.READ)
  const bytes = buffer.getMappedRange().slice(0)
  buffer.unmap()
  buffer.destroy()
  return bytes
}
function error(x, y) {
  assert.equal(x.length, y.length)
  let max = 0
  for (let i = 0; i < x.length; i++) max = Math.max(max, Math.abs(x[i] - y[i]))
  return max
}
// Batch the small reference images into a single final readback. Some
// Windows Dawn builds fail when interleaving texture and field mappings.
const sizes = process.argv.includes('--feeds') ? [64] : [128, 96, 64],
  size = 128
const angles = [
  [2, 7, 0.79, -0.47],
  [0, 0, 1.1, 2.1],
  [1, 1, 1.2, 0.3],
  [2, 4, 0.24, 1.12],
]
const images = []
const buffer = device.createBuffer({
  size: 4 * (64 * 64 + sizes.length * angles.length * size * size),
  usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
})
let offset = 0
function capture(texture, cpuImage, label) {
  const encoder = device.createCommandEncoder()
  encoder.copyTextureToBuffer({ texture }, { buffer, offset, bytesPerRow: texture.width * 4 }, [
    texture.width,
    texture.height,
  ])
  device.queue.submit([encoder.finish()])
  images.push({ offset, cpuImage: cpuImage.slice(), label })
  offset += cpuImage.length
}
for (const n of sizes) {
  a.vol_init(n, 1)
  b.vol_init(n, 0)
  const grid = new GridGPU(device, n)
  const texture = device.createTexture({
    size: [n, n],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  })
  const scene = preset3(n === 64 ? 5 : 1, n)
  // Drive all axes and all four sample vectors on the smallest grid.
  if (n === 64) {
    scene.rods.push(
      { a: [-72, 144, 0], b: [72, 144, 0], width: 12 },
      { a: [0, -144, -72], b: [0, -144, 72], width: 12 },
    )
    scene.feeds.push(
      { id: 9, wire: 4, at: 0, amp: 0.25, phase: 30 },
      { id: 15, wire: 5, at: 0, amp: 1.6, phase: 280 },
    )
    scene.feeds[3].id = 5
  }
  stamp(a, mesh(scene))
  stamp(b, mesh(scene))
  tune(a, scene.feeds)
  tune(b, scene.feeds)
  await grid.reset(b)
  const change = [
    { ...scene.feeds[0], amp: 0, phase: 90 },
    { ...scene.feeds[1], amp: 0.55, phase: 233 },
  ]
  const view = { normal: 1, layer: n / 2, mode: 4, gain: 20 }
  let start = performance.now()
  for (let i = 0; i < 8; i++) {
    if (n === 64 && i === 4) tune(a, change)
    a.vol_step(12, 1)
  }
  const cpu = 96000 / (performance.now() - start)
  await grid.frame(b, 0, 1, view, texture)
  start = performance.now()
  for (let i = 0; i < 8; i++) {
    if (n === 64 && i === 4) tune(b, change)
    await grid.frame(b, 12, 1, view, texture)
  }
  const gpu = 96000 / (performance.now() - start)
  let peak = 0
  for (const [index, field] of [
    [1, grid.e],
    [2, grid.h],
  ]) {
    const result = new Float32Array(
      await read(field.size, (encoder, dest) => encoder.copyBufferToBuffer(field, 0, dest, 0, field.size)),
    )
    const reference = new Float32Array(a.memory.buffer, a.vol_buffer(index), n ** 3 * 4)
    assert(reference.some((x) => Math.abs(x) > 1e-4))
    peak = Math.max(peak, error(reference, result))
    assert(peak < 0.0001, '3D mismatch ' + peak)
  }
  console.log(
    n + ' cubed · max six-field and mean-square error',
    peak,
    '· CPU / GPU steps/s',
    Math.round(cpu),
    Math.round(gpu),
  )
  if (n === 64) {
    const cpuImage = new Uint8Array(
      a.memory.buffer,
      a.vol_slice(view.normal, view.layer, view.mode, view.gain),
      4 * n * n,
    )
    capture(texture, cpuImage, 'XZ slice')
  }
  const output = device.createTexture({
    size: [size, size],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  })
  for (const [normal, mode, tilt, yaw] of angles) {
    const volume = volumeView({ normal, tilt, yaw, face: false }, n, 48)
    const { axis, alpha, rays } = volume
    new Float32Array(a.memory.buffer, a.vol_camera(), 16).set(rays)
    await grid.frame(b, 0, 1, { ...view, normal, volume, mode }, output)
    const cpuImage = new Uint8Array(
      a.memory.buffer,
      a.vol_render(axis, mode, view.gain, alpha, size),
      4 * size * size,
    )
    capture(output, cpuImage, n + '³ volume, axis ' + axis + ' mode ' + mode)
  }
  output.destroy()
  texture.destroy()
  grid.destroy()
}
await buffer.mapAsync(GPUMapMode.READ)
const mapped = buffer.getMappedRange()
for (const { offset, cpuImage, label } of images) {
  const gpuImage = new Uint8Array(mapped, offset, cpuImage.length)
  let worst = 0,
    visible = 0
  for (let i = 0; i < cpuImage.length; i += 4) {
    const ca = cpuImage[i + 3],
      ga = gpuImage[i + 3]
    visible += Number(ca > 2)
    worst = Math.max(worst, Math.abs(ca - ga))
    for (let j = i; j < i + 3; j++)
      worst = Math.max(worst, Math.abs(cpuImage[j] * ca - gpuImage[j] * ga) / 255)
  }
  assert(visible > 40, 'Expected visible volume')
  assert(worst <= 3, label + ' projected RGBA mismatch ' + worst)
  console.log('PASS ' + label + ', peak premultiplied channel difference', worst.toFixed(2))
}
buffer.unmap()
buffer.destroy()
device.destroy()
