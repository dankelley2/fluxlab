import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { wasm } from './helpers.mjs'

const [{ text }] = (
  await build({
    stdin: {
      contents: "export * from './web/volume/model.ts';export * from './web/volume/scene.ts'",
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: 'esm',
  })
).outputFiles
const { mesh, preset3, projection, stamp, xyz, volumeView } = await import(
  'data:text/javascript;base64,' + Buffer.from(text).toString('base64')
)
for (const n of [64, 96, 128]) {
  for (let id = 0; id < 6; id++) {
    const p = preset3(id, n)
    assert.deepEqual(mesh(JSON.parse(JSON.stringify(p))), mesh(p))
    assert.equal(mesh(p).flatMap((w) => w.gaps).length, id === 4 ? 0 : id === 5 ? 4 : 1)
  }
  for (const face of [true, false])
    for (const normal of [0, 1, 2]) {
      const cam = { normal, layer: n / 2 + 3, yaw: -1.12, tilt: 0.63, zoom: 1.7, pan: [-20, 33], face }
      const view = projection(n, cam, 781, 502)
      const p = xyz(normal, 12, 17, cam.layer)
      assert.deepEqual(view.pick(view.screen(p)), p)
      const { axis, rays } = volumeView(cam, n, 50)
      const center = view.screen([(n - 1) / 2, (n - 1) / 2, (n - 1) / 2])
      const [du, dv] = view.screen(p).map((v, k) => (v - center[k]) / (view.scale * n * 1.75))
      const layer = Math.abs(rays[2] - p[axis])
      for (let k = 0; k < 3; k++) {
        const sample = rays[k] + rays[k + 4] * du + rays[k + 8] * dv + rays[k + 12] * layer
        assert(
          Math.abs(sample - p[(axis + k + 1) % 3]) < 1e-6,
          'Volume ray must pass through the projected wire',
        )
      }
    }
}
const blank = preset3(4)
assert.throws(() => mesh({ ...blank, rods: [{ a: [0, 0, 0], b: [16, 16, 0], width: 8 }] }))
assert.throws(() => mesh({ ...blank, rods: [{ a: [0, 0, 0], b: [320, 0, 0], width: 8 }] }))
assert.throws(() => mesh({ ...blank, format: 'v1' }))
assert.throws(() => mesh({ ...blank, n: 1000 }))
const overlapped = preset3(0)
overlapped.rods.push({ a: [-32, 0, 0], b: [32, 0, 0], width: 8 })
assert.throws(() => mesh(overlapped), /crosses/)
console.log('PASS 3D remeshing, project round trips, plane picking and feed validation')

const w = await wasm()
const n = 64,
  c = n / 2
w.vol_init(n, 1)
const index = (x, y, z) => c + x + n * (c + y + n * (c + z))
const get = (which) => new Float32Array(w.memory.buffer, w.vol_buffer(which), n ** 3 * 4)
const rms = (x, y, z) => Math.sqrt(get(2)[4 * index(x, y, z) + 3])
const advance = (count, freq = 1) => {
  for (let k = 0; k < count; k += 12) w.vol_step(Math.min(12, count - k), freq)
}
const axisResults = []
for (const axis of [0, 1, 2]) {
  const design = preset3(0, n)
  const a = [0, 0, 0],
    b = [0, 0, 0]
  a[axis] = -72
  b[axis] = 72
  design.rods = [{ a, b, width: 36 }]
  stamp(w, mesh(design))
  const cells = new Uint32Array(w.memory.buffer, w.vol_buffer(0), n ** 3 * 2)
  let driven = 0
  for (let j = 0; j < n ** 3; j++) {
    const mask = cells[2 * j]
    if (mask >> 3) {
      assert.equal(mask >> 3, 1 << axis)
      assert(!(mask & (1 << axis)))
      driven++
    }
  }
  assert.equal(driven, 16)
  advance(110)
  const e = get(1)
  for (let i = 0; i < n ** 3; i++)
    for (let k = 0; k < 3; k++) if (cells[i * 2] & (1 << k)) assert.equal(e[i * 4 + k], 0)
  const coords = [0, 0, 0]
  coords[(axis + 1) % 3] = 13
  axisResults.push(rms(...coords))
}
assert(Math.min(...axisResults) > 1e-4)
assert(Math.max(...axisResults) - Math.min(...axisResults) < 1e-5)
console.log(
  'PASS Ex/Ey/Ez auto-oriented gaps through three-cell rods, PEC edge constraints and axis symmetry',
)

stamp(w, mesh(preset3(0, n)))
advance(8)
assert.equal(rms(0, 0, 18), 0)
advance(210)
const x = rms(18, 0, 0),
  z = rms(0, 0, 18),
  y = rms(0, 18, 0)
assert(x > 0.001 && Math.abs(x - z) < 0.00001 && y < 0.1 * x)
console.log('PASS finite wave transit, 3D broadside symmetry and axial null', { x, y, z })
const time = w.vol_time()
advance(6, 1.8)
assert(w.vol_time() > time)
w.vol_reset(0)
assert.equal(w.vol_time(), 0)
assert(get(1).every((q) => q === 0) && get(2).every((q) => q === 0))
advance(120)
assert(rms(0, 0, 18) > 0.001)
stamp(w, mesh(preset3(3, n)))
advance(750, 1.8)
for (const field of [get(1), get(2)]) assert(field.every((v) => Number.isFinite(v) && Math.abs(v) < 25))
for (let normal = 0; normal < 3; normal++)
  for (let channel = 0; channel < 8; channel++) {
    const pixels = new Uint8Array(w.memory.buffer, w.vol_slice(normal, c, channel, 20), 4 * n * n)
    assert(pixels.some((x, i) => i % 4 !== 3 && x > 0))
  }
console.log('PASS all field slices, reset, retune and stability with a nonplanar antenna')
stamp(w, mesh(preset3(4, n)))
advance(5)
assert(get(1).every((q) => q === 0) && get(2).every((q) => q === 0))
console.log('PASS empty volume remains dark')

// A face-on 112px viewport has exactly one pixel per cell at 64³.
// Put two opposite-signed samples on the first and last layer of one ray.
const side = 112
for (const normal of [0, 1, 2]) {
  const render = (opacity) => {
    const { axis, rays, alpha } = volumeView({ normal, face: true }, n, opacity)
    assert.equal(axis, normal)
    new Float32Array(w.memory.buffer, w.vol_camera(), 16).set(rays)
    const ptr = w.vol_render(axis, 2, 1, alpha, side)
    const offset = 4 * (side * (side / 2 - 1) + side / 2)
    return new Uint8Array(w.memory.buffer, ptr + offset, 4).slice()
  }
  const set = (depth, q) => {
    const [x, y, z] = xyz(normal, 0, 0, depth - c)
    get(1)[4 * index(x, y, z)] = q
  }
  w.vol_reset(1)
  assert.equal(render(100)[3], 0)
  const near = normal === 1 ? 0 : n - 1,
    far = n - 1 - near
  set(far, -0.5)
  const back = render(50)
  assert(back[0] > back[2] && back[3] > 0)
  set(near, 0.5)
  const both = render(50)
  assert(both[3] > back[3] && both[2] > both[0])
  assert(Math.abs(both[3] - (2 * back[3] - back[3] ** 2 / 255)) < 2)
  assert(render(25)[3] < both[3])
  assert.equal(render(0)[3], 0)
  set(far, 0)
  assert(render(50)[0] < both[0])
  set(near, 0)
  for (let layer = 0; layer < n; layer++) set(layer, 0.05)
  assert(Math.abs(render(50)[3] - 255 * (1 - (1 - 1.125 * 0.05 ** 2) ** n)) < 1)
}
console.log('PASS all depth layers, ray alignment, front-to-back blending and opacity on X, Y and Z')

// Sample two equidistant points near a driven dipole, then add passive rods.
// This tests local directionality and makes no far-field gain assumption.
w.vol_init(96, 1)
const center = 48
const onAxis = (x) => {
  const i = center + x + 96 * (center + 96 * center)
  return new Float32Array(w.memory.buffer, w.vol_buffer(2) + 16 * i, 4)[3]
}
const ratio = (id) => {
  stamp(w, mesh(preset3(id, 96)))
  advance(380)
  return onAxis(28) / onAxis(-28)
}
const dipole = ratio(0),
  yagi = ratio(1)
assert(Math.abs(dipole - 1) < 0.15 && yagi > 3)
console.log('PASS passive 3D rods change local magnetic mean-square ratio', { dipole, yagi })
