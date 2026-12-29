import { Backend, Core, Scene, View, Metrics, Stroke, floats } from './types'
import { GPU } from './gpu'
import { CPU } from './cpu'

let w: Core,
  backend: Backend,
  grid = 512,
  active = -1,
  available = 0
let view: View = { mode: 0, c: 0, gain: 20, log: 0, wire: 1, dim: 0, ring: [256, 256, 160] }
let warning = ''
let speed = 1,
  single = 0,
  deadline = 0,
  timer = 0,
  sleeping = false
let frameTime = 0,
  sampleTime = 0,
  steps = 0,
  frames = 0,
  fps = 0,
  sps = 0,
  credit = 0
let cost = 0.25,
  dirty = true,
  lastTime = 0
function edit(scene: Scene, lines?: Stroke[]) {
  w.edit()
  if (!lines) w.clear()
  for (const v of lines ?? scene.strokes) w.paint(...v)
  let next = ''
  for (const f of scene.feeds) {
    if (w.source(f.x, f.y, f.axis, f.phase, f.amp))
      next = `Feed ${String.fromCharCode(65 + f.id)} crosses the wire. Try ${f.axis === 2 ? 'Horizontal · Ex' : 'Vertical · Ey'} along it.`
  }
  if (next && next !== warning) postMessage({ warning: next })
  warning = next
  for (const p of scene.probes) w.probe(...p)
  w.configure(scene.freq, scene.eps, scene.mu, scene.sigma, +(backend.name === 'WASM SIMD'))
  backend.upload()
  dirty = true
}
async function init(m: any) {
  grid = m.scene.n
  const packed = (globalThis as { fluxWasm?: string }).fluxWasm
  const bytes = packed
    ? Uint8Array.from(atob(packed), (ch) => ch.charCodeAt(0))
    : await (await fetch('./fluxlab.wasm')).arrayBuffer()
  const wasm = await WebAssembly.instantiate(bytes)
  w = wasm.instance.exports as unknown as Core
  w.init(grid)
  const canvas: OffscreenCanvas = m.canvas
  if (!m.cpu && navigator.gpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
      if (adapter) {
        const d = await adapter.requestDevice()
        d.lost.then(() => postMessage({ fallback: 'WebGPU device lost' }))
        d.onuncapturederror = (e) => postMessage({ fallback: e.error.message })
        backend = new GPU(d, w, grid, canvas)
      }
    } catch (e) {
      postMessage({ fallback: String(e) })
      return
    }
  }
  if (!backend) backend = new CPU(w, grid, canvas)
  view = m.view
  active = m.active
  edit(m.scene)
  if (m.warm) {
    let n = grid === 512 ? 448 : Math.min(240, grid)
    const start = performance.now()
    while (n > 0 && performance.now() - start < 390) {
      const j = Math.min(32, n)
      await backend.frame(j, view, false, active, false)
      n -= j
      available += j
    }
  }
  await backend.frame(0, view, true, active, false)
  dirty = false
  frameTime = lastTime = deadline = performance.now()
  postMessage({ ready: backend.name, phase: w.phase(), simTime: w.time() })
  speed = m.speed
  schedule()
}
// The solver clock lives in this worker, independent of UI animation frames.
// Bound work per submission and skip missed display deadlines on slow devices.
function schedule() {
  if (sleeping) return
  const now = performance.now()
  deadline = Math.max(now, deadline + 1000 / 60)
  timer = setTimeout(() => enqueue({ kind: 'tick' }), Math.max(0, deadline - now))
}
async function tick() {
  if (sleeping) return
  const t = performance.now()
  const dt = Math.min(70, t - lastTime)
  lastTime = t
  const rate = ((0.075 * grid) / 256) * speed
  credit = speed ? Math.min(32, credit + dt * rate) : 0
  const budget = Math.max(1, Math.min(32, Math.floor(12 / cost)))
  const count = single ? 1 : Math.min(budget, Math.floor(credit))
  if (single) single--
  else credit -= count
  let trace, polar
  const measure = (active >= 0 || view.mode === 3) && (t - sampleTime > 80 || dirty)
  const draw = dirty || count > 0
  if (draw || measure) {
    polar = await backend.frame(count, view, draw, active, measure)
    available = Math.min(512, available + count)
    if (measure) {
      sampleTime = t
      if (active >= 0) trace = floats(w, w.analyze(active, available), 772).slice()
    }
    if (count) cost = 0.9 * cost + (0.1 * (performance.now() - t)) / count
    dirty = false
  }
  steps += count
  frames += +draw
  const elapsed = t - frameTime
  if (elapsed >= 600) {
    fps = (frames * 1000) / elapsed
    sps = (steps * 1000) / elapsed
    steps = frames = 0
    frameTime = t
  }
  if (draw || measure || elapsed >= 600)
    postMessage({
      fps,
      sps,
      name: backend.name,
      phase: w.phase(),
      simTime: w.time(),
      trace,
      polar,
    } satisfies Metrics)
  schedule()
}
async function receive(m: any) {
  switch (m.kind) {
    case 'init':
      await init(m)
      break
    case 'tick':
      await tick()
      break
    case 'play':
      speed = m.speed
      if (m.single) single++
      break
    case 'visibility':
      clearTimeout(timer)
      sleeping = m.hidden
      lastTime = deadline = frameTime = performance.now()
      steps = frames = 0
      schedule()
      break
    case 'reset':
      w.reset()
      backend.reset(true)
      dirty = true
      available = single = 0
      break
    case 'edit':
      edit(m.scene, m.lines)
      if (m.probes || !m.lines || m.lines.length > 0) {
        available = 0
        w.clear_stats()
        backend.reset(false)
      }
      active = m.active
      view.ring = m.ring
      break
    case 'tune':
      w.tune(m.k, m.phase, m.amp)
      break
    case 'frequency':
      w.frequency(m.value)
      break
    case 'view':
      if (m.view.c !== view.c || m.view.mode !== view.mode) {
        w.clear_stats()
        backend.reset(false)
        available = 0
      }
      active = m.active
      view = m.view
      dirty = true
      break
  }
}
let queue = Promise.resolve()
function enqueue(m: any) {
  queue = queue
    .then(() => receive(m))
    .catch((err) => {
      if (backend?.name === 'WebGPU') postMessage({ fallback: String(err) })
      else postMessage({ error: String(err) })
    })
}
self.onmessage = (e) => enqueue(e.data)
