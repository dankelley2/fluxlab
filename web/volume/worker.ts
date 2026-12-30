import { GridGPU, meshLimits } from './gpu'
import { CpuSections } from './sections'
import { stamp, tune, type Core3, type Run } from './model'

let w: Core3,
  epoch = -1,
  grid: GridGPU | undefined
let sections: CpuSections | undefined
const gpuSide = 384,
  cpuSide = 192
let texture: GPUTexture,
  projection: GPUTexture,
  pixels: GPUBuffer,
  failed = false
const send = (msg: object, transfer: Transferable[] = []) => postMessage(msg, { transfer })
function failure(error: unknown) {
  if (failed) return
  failed = true
  send({ error: String(error) })
}
async function boot(run: Run) {
  const { n } = run
  const base64 = (globalThis as { fluxWasm?: string }).fluxWasm
  const wasm = base64
    ? Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    : await (await fetch('./fluxlab.wasm')).arrayBuffer()
  const module = await WebAssembly.compile(wasm)
  const instance = () => new WebAssembly.Instance(module).exports as unknown as Core3
  w = instance()
  if (!run.cpu && navigator.gpu) {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
    const requiredLimits = meshLimits(n)
    if (
      adapter &&
      adapter.limits.maxStorageBufferBindingSize >= requiredLimits.maxStorageBufferBindingSize &&
      adapter.limits.maxBufferSize >= requiredLimits.maxBufferSize
    ) {
      const d = await adapter.requestDevice({ requiredLimits })
      d.lost.then((info) => failure(info.message))
      d.onuncapturederror = (e) => failure(e.error.message)
      d.pushErrorScope('out-of-memory')
      grid = new GridGPU(d, n)
      const image = (side: number) =>
        d.createTexture({
          size: [side, side],
          format: 'rgba8unorm',
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
        })
      texture = image(n)
      projection = image(gpuSide)
      pixels = d.createBuffer({
        size: Math.max(gpuSide, n) ** 2 * 4,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      })
      const error = await d.popErrorScope()
      if (error) {
        grid.destroy()
        d.destroy()
        throw Error('Insufficient graphics memory for this mesh.')
      }
    }
  }
  if (!grid && n === 512) {
    send({ status: 'WASM CPU · Preparing 512³…' })
    sections = new CpuSections([w, instance(), instance(), instance()], n)
  } else w.vol_init(n, Number(!grid))
}

// The UI requests one frame at a time. Geometry and coefficients stay resident
// between edits. Only the final RGBA image leaves the GPU.
async function update({ run, count, recycle }: { run: Run; count: number; recycle?: ArrayBuffer }) {
  if (!w) await boot(run)
  const { slice, n } = run
  if (epoch !== run.epoch) {
    if (sections) sections.reset(run.mesh)
    else {
      stamp(w, run.mesh)
      await grid?.reset(w)
    }
    epoch = run.epoch
  }
  if (!sections) tune(w, run.feeds)
  const volume = slice.volume
  const size = volume ? (grid ? gpuSide : count && n < 128 ? 160 : cpuSide) : n
  const len = size * size * 4
  const rgba = new Uint8ClampedArray(recycle?.byteLength === len ? recycle : new ArrayBuffer(len))
  const start = performance.now()
  let stepMs: number | undefined
  if (grid) {
    await grid.frame(w, count, run.mhz / 1000, slice, volume ? projection : texture, pixels)
    const stride = Math.ceil(size / 64) * 256
    await pixels.mapAsync(GPUMapMode.READ, 0, stride * size)
    const data = new Uint8Array(pixels.getMappedRange(0, stride * size))
    if (stride === size * 4) rgba.set(data)
    else
      for (let row = 0; row < size; row++)
        rgba.set(data.subarray(row * stride, row * stride + size * 4), row * size * 4)
    pixels.unmap()
  } else {
    if (sections) sections.advance(count, run.mhz / 1000, run.feeds, slice.mode)
    else w.vol_step(count, run.mhz / 1000)
    // Measure CPU stepping separately so a costly projection doesn't force
    // the scheduler to pay that cost again for every individual timestep.
    stepMs = performance.now() - start
    if (volume) new Float32Array(w.memory.buffer, w.vol_camera(), 16).set(volume.rays)
    const ptr = volume
      ? w.vol_render(volume.axis, slice.mode, slice.gain, volume.alpha, size)
      : w.vol_slice(slice.normal, slice.layer, slice.mode, slice.gain)
    rgba.set(new Uint8Array(w.memory.buffer, ptr, len))
  }
  send(
    {
      rgba,
      size,
      epoch,
      slice,
      ms: stepMs ?? performance.now() - start,
      time: w.vol_time(),
      count,
      backend: grid ? 'WebGPU' : 'WASM CPU',
    },
    [rgba.buffer],
  )
}
onmessage = (event) => update(event.data).catch(failure)
