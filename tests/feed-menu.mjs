import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { build } from 'esbuild'
import { wasm } from './helpers.mjs'

// Isolated DOM fixture. Include the hidden drafting controls in document
// order, as they can intercept a selector even while the panel is hidden.
const { window } = new JSDOM(readFileSync('web/shell.html', 'utf8'))
const { document } = window
Object.assign(globalThis, { window, document, innerWidth: 960, innerHeight: 720 })
const [{ text }] = (
  await build({
    stdin: {
      contents: "export * from './web/oscillator.ts'; export * from './web/help.ts'",
      resolveDir: process.cwd(),
    },
    format: 'esm',
    bundle: true,
    write: false,
  })
).outputFiles
const { oscillator, showHelp } = await import(
  'data:text/javascript;base64,' + Buffer.from(text).toString('base64')
)
const line = document.querySelector('[aria-label="Line direction"]')
const feeds = [
  { id: 0, x: 80, y: 80, axis: 0, phase: 35, amp: 0.9 },
  { id: 1, x: 160, y: 160, axis: 0, phase: 70, amp: 0.7 },
]
const w = await wasm()
w.init(256)
w.paint(1, 1, 2, 40, 80, 120, 80)
w.paint(1, 1, 2, 160, 120, 160, 200)
const sent = []
function edit() {
  w.edit()
  for (const f of feeds) w.source(f.x, f.y, f.axis, f.phase, f.amp)
  w.configure(1.2, 4, 1, 0, 1)
  sent.push(feeds.map((f) => f.axis))
}
edit()
let saves = 0
const noop = () => {}
oscillator({ feeds, freq: 1.2 }, () => saves++, noop, edit, noop, noop)
const open = (i) => {
  document.querySelectorAll('#rows button')[i].click()
  return document.querySelector('#menu select')
}
function set(select, i) {
  select.selectedIndex = i
  select.dispatchEvent(new window.Event('change', { bubbles: true }))
}
function checkGap(x, y, alongX, enabled) {
  const tags = new Uint32Array(w.memory.buffer, w.buffer(0), 256 * 256)
  for (let along = -2; along <= 2; along++) {
    for (let across = -2; across <= 2; across++) {
      const dx = alongX ? along : across
      const dy = alongX ? across : along
      const tag = tags[(y + dy) * 256 + x + dx]
      const gap = along === 0 && (enabled || across === 0)
      assert.equal(tag & 3, gap ? 0 : 1, 'unexpected material at ' + [x + dx, y + dy])
      if (along === 0 && across === 0) assert.equal(tag >>> 16, enabled ? (alongX ? 1 : 2) : 0)
    }
  }
}
const first = open(0)
set(first, 1)
assert.equal(feeds[0].axis, 1, 'Horizontal Ex must change the point feed')
assert.deepEqual(sent.at(-1), [1, 0])
assert.equal(line.selectedIndex, 0)
checkGap(80, 80, true, true)
checkGap(160, 160, false, false)
set(line, 1)
const second = open(1)
set(second, 2)
assert.deepEqual(sent.at(-1), [1, 2])
assert.equal(line.selectedIndex, 1)
checkGap(160, 160, false, true)
set(line, 0)
assert.deepEqual(
  feeds.map((f) => f.axis),
  [1, 2],
)
assert.equal(saves, 2)
assert.equal(open(0).selectedIndex, 1)
const reopened = open(1)
assert.equal(reopened.selectedIndex, 2)
assert.equal(line.selectedIndex, 0)
set(reopened, 0)
checkGap(160, 160, false, false)
checkGap(80, 80, true, true)
set(open(0), 0)
checkGap(80, 80, true, false)
assert.deepEqual(sent, [
  [0, 0],
  [1, 0],
  [1, 2],
  [1, 0],
  [0, 0],
])
assert.equal(saves, 4)
const ids = Array.from(document.querySelectorAll('[id]'), (el) => el.id)
assert.equal(new Set(ids).size, ids.length, 'feed menu must not duplicate any control ID')
console.log('PASS feed selection, reopening, independent drafting and one-cell gap cuts on both axes')

const modal = document.querySelector('#modal')
modal.showModal = () => {
  modal.open = true
}
modal.close = () => {
  modal.open = false
}
for (const [n, freq, dx, dt, cells] of [
  [256, 1.2, 10, 21.682, 25],
  [2048, 0.4, 1.25, 2.71, 599.6],
]) {
  showHelp({ n, freq, eps: 3, mu: 1, sigma: 0.025 })
  const [quick, assumptions, equations] = modal.querySelectorAll('#helpTopics button')
  const region = modal.querySelector('#helpContent')
  assert.equal(modal.open, true)
  assert.match(region.textContent, /Draw a measured antenna/)
  assumptions.click()
  assert.match(region.textContent, /perfect electric conductor/)
  assert.match(region.textContent, /0.025 S\/m/)
  region.scrollTop = 431
  equations.click()
  assert.equal(region.scrollTop, 0)
  assert.equal(assumptions.getAttribute('aria-pressed'), 'false')
  assert.equal(equations.getAttribute('aria-pressed'), 'true')
  assert(region.textContent.includes('Δ = ' + dx + ' mm'))
  assert(region.textContent.includes('Δt = ' + dt + ' ps'))
  assert(region.textContent.includes('≈ ' + cells.toFixed(1) + ' cells'))
  assert.match(region.textContent, /Maxwell/)
  quick.click()
  assert.match(region.textContent, /Drive an antenna/)
  modal.querySelector('.heading button').click()
  assert.equal(modal.open, false)
}
window.close()
console.log('PASS Help navigation and project-specific grid, material, time step and wavelength values')
