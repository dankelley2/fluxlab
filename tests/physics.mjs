import { wasm, field, step } from './helpers.mjs'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
const [{ text }] = (
  await build({ entryPoints: ['web/project.ts'], format: 'esm', bundle: true, write: false })
).outputFiles
const { preset, presets, parseProject, resize } = await import(
  'data:text/javascript;base64,' + Buffer.from(text).toString('base64')
)
const w = await wasm()
const n = 256,
  idx = (x, y) => n * y + x
const max = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
const run = (id, phase, grid = n) => {
  const s = preset(id, grid)
  w.init(grid)
  for (const line of s.strokes) w.paint(...line)
  for (const [i, f] of s.feeds.entries()) w.source(f.x, f.y, f.axis, phase?.(i) ?? f.phase, f.amp)
  w.configure(s.freq, s.eps, s.mu, s.sigma, 1)
}
const ring = (r = 82) => new Float32Array(w.memory.buffer, w.polar(128, 128, r), 360).slice()
const energy = () => field(w, n).reduce((sum, a) => sum + a * a, 0)
const material = (x, y) => new Uint32Array(w.memory.buffer, w.buffer(0), n * n)[idx(x, y)]
function check(label, value) {
  assert(value, label)
  console.log('PASS', label)
}
for (const size of [256, 512, 1024, 2048]) {
  for (let i = 0; i < presets.length; i++) {
    const s = preset(i, size)
    assert.deepEqual(parseProject(JSON.stringify(s)), s)
    assert.equal(resize(s, 256).n, 256)
  }
}
assert.throws(() => parseProject('{"version":1,"n":513}'))
check('project JSON round trips at all grid sizes', presets.length === 14)
run(1)
step(w, 36)
check('finite propagation speed', Math.abs(field(w, n)[idx(178, 128)]) < 1e-12)
step(w, 68)
check(
  'free-space circular wavefront',
  Math.abs(field(w, n)[idx(178, 128)]) > 0.001 &&
    Math.abs(field(w, n)[idx(178, 128)] - field(w, n)[idx(128, 178)]) < 1e-5,
)
let before = w.phase()
w.frequency(1.4)
check('frequency change maintains phase', before === w.phase())
w.tune(0, 0, 0)
step(w, 640)
check('outgoing energy absorbed at edges', energy() < 0.03)
run(1)
step(w, 300)
w.edit()
w.paint(1, 1, 1, 146, 0, 146, 255)
w.source(128, 128, 0, 0, 1)
w.configure(1.05, 4, 1, 0, 1)
step(w, 430)
const screened = field(w, n).slice()
check('live PEC wall shields its back side', max(screened.filter((_, i) => i % n > 152)) < 0.001)
check(
  'tangential E suppressed at metal',
  field(w, n, 1)[idx(146, 128)] === 0 && field(w, n, 2)[idx(146, 128)] === 0,
)
run(1)
step(w, 730)
let delta = 0
for (let y = 70; y < 180; y++)
  for (let x = 80; x < 140; x++) delta += (field(w, n)[idx(x, y)] - screened[idx(x, y)]) ** 2
check('reflected field on illuminated side', delta > 0.08)
run(2)
step(w, 540, 0, 3)
const constructive = ring()[90]
w.tune(1, 180, 1)
step(w, 1100, 0, 3)
const destructive = ring()[90]
console.log('  Null / peak power', destructive / constructive)
check('phase inversion produces a deep null', constructive > 1e-5 && destructive < constructive * 0.003)
run(7)
check('dielectric fill stops at the sloped boundary', material(170, 130) === 2 && material(100, 130) === 0)
w.paint(2, 1, 0, 23, 30, 40, 50)
w.paint(4, 3, 0, 25, 34, 25, 34)
check(
  'rectangle, flood fill and air outside',
  material(23, 34) === 1 && material(30, 40) === 3 && material(15, 35) === 0,
)
w.paint(3, 1, 1, 66, 60, 81, 60)
check('circle brush', material(66, 75) === 1)
w.edit()
w.paint(1, 1, 2, 95, 90, 95, 120)
w.source(95, 105, 2, 0, 1)
check(
  'directional feed opens a gap through the conductor',
  material(93, 105) === 0 && material(97, 105) === 0 && material(96, 104) === 1,
)
w.edit()
check('moving feed restores the conductor', material(93, 105) === 1 && material(95, 105) === 1)
w.paint(1, 1, 0, 90, 60, 150, 60)
assert.equal(w.source(120, 60, 2, 0, 1), 1)
check(
  'perpendicular feed leaves the rest of the wire intact',
  Array.from({ length: 61 }, (_, k) => k === 30 || material(90 + k, 60) === 1).every(Boolean),
)
w.edit()
assert.equal(w.source(120, 60, 1, 0, 1), 0)
check(
  'horizontal gap keeps both arms',
  material(119, 60) === 1 && material(121, 60) === 1 && !(material(120, 60) & 3),
)
function ratio(id) {
  run(id)
  step(w, 550, 0, 3)
  const power = ring()
  let front = 0,
    back = 0
  for (let a = -60; a <= 60; a++) {
    front += power[(360 + a) % 360]
    back += power[180 + a]
  }
  return front / back
}
const dipole = ratio(8),
  yagi = ratio(9),
  reflector = ratio(10)
check(
  'passive reflector and Yagi change directionality',
  Math.abs(dipole - 1) < 0.09 && reflector > 3 && yagi > 4,
)
console.log('  Forward/back sector ratios', { dipole, yagi, reflector })
function angle(offset) {
  run(
    presets.findIndex((p) => p.name === 'Linear phased array'),
    (i) => (i - 2) * offset,
  )
  step(w, 550, 0, 3)
  const power = ring()
  let best = 0
  for (let a = -65; a <= 65; a++) if (power[(a + 360) % 360] > power[(best + 360) % 360]) best = a
  return best
}
const l = angle(60),
  r = angle(-60)
check('array steers to opposite sides of broadside', l < -15 && r > 15 && Math.abs(l + r) < 5)
console.log('  Lobe angles (screen coordinates)', l, r)
run(presets.findIndex((p) => p.name === 'Folded dipole'))
const rgbAt = (x, y, wire = 1) => {
  const ptr = w.draw(0, 0, 20, 0, wire, 0)
  return new Uint32Array(w.memory.buffer, ptr, n * n)[idx(x, y)]
}
const quiet = rgbAt(130, 128)
step(w, 470)
const currentColors = new Set()
for (let i = 0; i < 32; i++) {
  step(w, 4)
  currentColors.add(rgbAt(130, 128))
}
check(
  'passive folded return leg has both current signs',
  [...currentColors].some((c) => (c & 255) < 160) && [...currentColors].some((c) => (c & 255) > 190),
)
check(
  'RMS builds on passive metal and plain mode remains available',
  field(w, n, 3)[idx(130, 128)] > 1e-5 && rgbAt(130, 128, 2) !== quiet && rgbAt(130, 128, 0) === 0xffe4d8c9,
)
w.reset()
check('reset clears conductor colors and averages', quiet === rgbAt(130, 128) && max(field(w, n, 3)) === 0)
run(0)
w.probe(120, 100)
step(w, 830)
const p = w.analyze(0, 512)
const trace = new Float32Array(w.memory.buffer, p, 772)
const freq = trace[771] / ((512 * 0.65 * 0.01) / 0.299792458)
check(
  'probe waveform, RMS, lock-in phase, interpolated FFT',
  trace[769] > 0.0001 && Number.isFinite(trace[770]) && Math.abs(freq - 1.5) < 0.005,
)
console.log('  Estimated GHz', freq)
for (let id = 0; id < presets.length; id++) {
  run(id)
  step(w, id === 3 ? 6500 : 1150, 0, 2)
  for (let c = 0; c < 3; c++) assert(max(field(w, n, c)) < 32, 'unbounded field: ' + id)
  for (let mode = 0; mode < 4; mode++) {
    const ptr = w.draw(0, mode, 20, 0)
    const rgb = new Uint32Array(w.memory.buffer, ptr, n * n)
    assert(rgb.some((v) => v !== rgb[0]))
  }
}
check('all presets and field views bounded and non-empty', true)
run(0)
w.reset()
check('field reset', w.time() === 0 && energy() === 0)
