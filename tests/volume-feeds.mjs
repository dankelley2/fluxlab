import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { wasm } from './helpers.mjs'

const [{ text }] = (
  await build({ entryPoints: ['web/volume/model.ts'], bundle: true, write: false, format: 'esm' })
).outputFiles
const { preset3, decodeProject, mesh, stamp, tune, placeFeed, eraseWire } = await import(
  'data:text/javascript;base64,' + Buffer.from(text).toString('base64')
)
const n = 64,
  c = n / 2
const single = preset3(0, n)
const legacy = { ...single, format: 'fluxlab-3d-1', feeds: undefined, feed: { wire: 0, at: 0 } }
assert.deepEqual(decodeProject(JSON.stringify(legacy)), single)
const array = preset3(5, n)
array.feeds[1].amp = 0.33
assert.deepEqual(decodeProject(JSON.stringify(array)), array)
const erased = eraseWire(array, 0)
assert.equal(erased.feeds[0].wire, 0)
assert.equal(erased.feeds[0].id, 1)
const moved = placeFeed(erased, 0, 24, 1)
assert.equal(moved.feeds[0].amp, 0.33)
assert.equal(moved.feeds[0].phase, 45)
assert.equal(placeFeed(moved, 0, -24).feeds.at(-1).id, 0)
assert.throws(() => mesh(placeFeed(single, 0, 12)), /metal cell/)
assert.throws(() => mesh({ ...single, feeds: [...single.feeds, ...single.feeds] }), /Invalid feed/)
console.log('PASS old and new project formats, moving and removing feeds, stable labels and spacing')

const w = await wasm()
w.vol_init(n, 1)
const index = (x, y, z) => x + c + n * (y + c + n * (z + c))
const e = new Float32Array(w.memory.buffer, w.vol_buffer(1), 4 * n ** 3)
const ey = (x, y, z) => e[index(x, y, z) * 4 + 1]
const rod = placeFeed(single, 0, -24)
rod.feeds[1].amp = 0.5
rod.feeds[1].phase = 180
stamp(w, mesh(rod))
tune(w, rod.feeds)
for (let i = 0; i < 6; i++) w.vol_step(12, 1)
assert(Math.abs(ey(0, 0, 0)) > 0.05)
assert(Math.abs(ey(0, -2, 0) + 0.5 * ey(0, 0, 0)) < 1e-6)
assert.equal(ey(0, -1, 0), 0)
const before = w.vol_time()
w.vol_feed(1, 0, 90)
w.vol_step(1, 1)
assert(w.vol_time() > before && Math.abs(ey(0, 0, 0)) > 0.05)
assert.equal(Math.abs(ey(0, -2, 0)), 0)
w.vol_feed(1, 2, 90)
w.vol_step(1, 1)
const angle = w.vol_time() * Math.PI * 2
assert(Math.abs(ey(0, 0, 0) - (n / 96) * Math.sin(angle)) < 1e-6)
assert(Math.abs(ey(0, -2, 0) - ((2 * n) / 96) * Math.cos(angle)) < 1e-6)
stamp(w, mesh(single))
w.vol_step(12, 1)
assert.equal(ey(0, -2, 0), 0)
console.log(
  'PASS two gaps on one wire, independent amplitude, mute, continuous phase and metal restoration',
)

// Sum the two central Ey edges to sample the symmetry plane of two rods.
const pair = {
  ...array,
  rods: array.rods.slice(1, 3),
  feeds: array.feeds.slice(0, 2).map((f) => ({ ...f, amp: 1, phase: 0 })),
}
function centerPower(phase) {
  pair.feeds[1].phase = phase
  stamp(w, mesh(pair))
  tune(w, pair.feeds)
  let power = 0
  for (let j = 0; j < 12; j++) {
    w.vol_step(12, 1)
    if (j >= 6) power += (ey(0, 0, 10) + ey(1, 0, 10)) ** 2
  }
  return power
}
const peak = centerPower(0),
  nullPower = centerPower(180)
assert(peak > 1e-5 && nullPower < peak * 1e-5)
console.log('PASS opposite-phase feeds cancel central Ey', { peak, nullPower })
