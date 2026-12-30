import { GridGPU } from './gpu'
import { stamp, type Core3, type Run } from './model'

let w: Core3,
  epoch = -1,
  grid: GridGPU | undefined
let texture: GPUTexture,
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
  w = (await WebAssembly.instantiate(wasm)).instance.exports as unknown as Core3
  if (!run.cpu && navigator.gpu) {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (adapter) {
      const d = await adapter.requestDevice()
      d.lost.then((info) => failure(info.message))
      d.onuncapturederror = (e) => failure(e.error.message)
      grid = new GridGPU(d, n)
      texture = d.createTexture({
        size: [n, n],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      })
      pixels = d.createBuffer({
        size: Math.ceil(n / 64) * 256 * n,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      })
    }
  }
  w.vol_init(n, Number(!grid))
}

// The UI requests one frame at a time. Geometry and coefficients stay resident
// between edits. The only readback is an n × n RGBA plane, never the volume.
async function update({ run, count, recycle }: { run: Run; count: number; recycle?: ArrayBuffer }) {
  if (!w) await boot(run)
  const { slice, n } = run
  if (epoch !== run.epoch) {
    stamp(w, run.mesh)
    grid?.reset(w)
    epoch = run.epoch
  }
  const len = n * n * 4
  const rgba = new Uint8ClampedArray(recycle?.byteLength === len ? recycle : new ArrayBuffer(len))
  const start = performance.now()
  if (grid) {
    await grid.frame(w, count, run.mhz / 1000, slice, texture, pixels)
    await pixels.mapAsync(GPUMapMode.READ)
    const data = new Uint8Array(pixels.getMappedRange())
    const stride = Math.ceil(n / 64) * 256
    for (let row = 0; row < n; row++)
      rgba.set(data.subarray(row * stride, row * stride + n * 4), row * n * 4)
    pixels.unmap()
  } else {
    w.vol_step(count, run.mhz / 1000)
    const ptr = w.vol_slice(slice.normal, slice.layer, slice.mode, slice.gain)
    rgba.set(new Uint8Array(w.memory.buffer, ptr, len))
  }
  send(
    {
      rgba,
      epoch,
      slice,
      ms: performance.now() - start,
      time: w.vol_time(),
      count,
      backend: grid ? 'WebGPU' : 'WASM CPU',
    },
    [rgba.buffer],
  )
}
onmessage = (event) => update(event.data).catch(failure)
