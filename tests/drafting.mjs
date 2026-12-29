import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { wasm, step, field } from './helpers.mjs'
const { outputFiles } = await build({
  stdin: {
    contents: "export * from './web/drafting.ts'; export * from './web/project.ts'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: 'esm',
  write: false,
})
const {
  snap,
  cells,
  offset,
  intersection,
  preset,
  parseProject,
  resize,
  validGuide,
  segment,
  distance,
  signedDistance,
} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'))
const s = preset(-1, 512)
s.freq = 0.5
const near = (a, b) => assert(Math.abs(a - b) < 1e-6, a + ' vs ' + b)
for (const input of [
  'λ/4',
  '0.25λ',
  'lambda * .25',
  '1/4 wavelength',
  'wavelen × 0.25',
  'λ * 0.5 / 2',
  '149.896229 mm',
])
  near(cells(input, s), 29.9792458)
for (const input of [
  'λ//4',
  '0/0',
  'λ/0',
  '2λ*λ',
  'bad',
  'NaN',
  '1.2.5',
  '3mm 2mm',
  '1e3',
  'alert(1)',
  'λ+1',
])
  assert(Number.isNaN(cells(input, s)), input)
near(cells('2 in', s), 10.16)
near(cells('2.5cm', s), 5)
near(cells('4 cells', s), 4)
near(cells('-40', s), -8)
near(cells('1.2m', s), 240)
console.log('PASS units, fractions, wavelength multiplication and invalid input')
const leg = [
    [252, 226],
    [252, 286],
  ],
  boom = [
    [200, 256],
    [300, 256],
  ]
const other = offset(leg, cells('40mm', s))
assert.deepEqual(other, [
  [260, 226],
  [260, 286],
])
assert.deepEqual(offset([leg[1], leg[0]], 8), [other[1], other[0]])
const diagonal = [
  [130, 130],
  [245, 261],
]
near(signedDistance(diagonal, offset(diagonal, 55)[0]), 55)
assert.deepEqual(intersection(other, boom), [260, 256])
assert.equal(intersection(other, leg), undefined)
assert(!validGuide(offset(leg, 400), 512))
assert.deepEqual(snap([252.1, 254.6], 512, 4, [leg, other, boom], 2).p, [252, 256])
assert.deepEqual(snap([259.6, 227], 512, 4, [leg, other], 2).p, [260, 226])
assert.deepEqual(snap([252.1, 255.9], 512, 0, [leg], 2).p, [252, 256])
assert.deepEqual(snap([251.7, 270.8], 512, 4, [leg], 2).p, [252, 272])
assert.deepEqual(snap([237, 230], 512, 8, [], 3).p, [240, 232])
assert.deepEqual(snap([237, 230], 512, 0, [], 3).p, [237, 230])
assert.deepEqual(segment([252, 256], [253, 310], 2, false, cells('λ/2', s), true), leg)
assert.deepEqual(segment([252, 226], [290, 226], 1, false, 8, false), [leg[0], other[0]])
assert.deepEqual(segment([252, 226], [292, 263], 0, true, 0, false), [
  [252, 226],
  [291, 265],
])
near(distance(...segment([200, 200], [250, 200], 1, false, 25, true)), 25)
console.log(
  'PASS angled and axis-aligned offsets, grid snapping, intersections, midpoints and centered lengths',
)
s.guides = [leg, other, boom]
for (const g of [leg, other, [leg[0], other[0]], [leg[1], other[1]]])
  s.strokes.push([1, 1, 0, ...g[0], ...g[1]])
s.feeds.push({ x: 252, y: 256, id: 0, axis: 2, amp: 0.46, phase: 0 })
assert.deepEqual(parseProject(JSON.stringify(s)), s)
const missing = JSON.stringify({ ...s, feeds: [{ ...s.feeds[0], axis: null }] })
const recovered = []
assert.throws(() => parseProject(missing))
const repaired = parseProject(missing, (id) => recovered.push(id))
assert.deepEqual(recovered, [s.feeds[0].id])
assert.deepEqual(repaired.feeds, [{ ...s.feeds[0], axis: 0 }])
for (const axis of [undefined, -1, 3, 'x']) {
  assert.throws(() => parseProject(JSON.stringify({ ...s, feeds: [{ ...s.feeds[0], axis }] }), () => {}))
}
assert.deepEqual(resize(resize(s, 1024), 512), s)
const legacy = parseProject(JSON.stringify({ ...s, guides: undefined, strokes: [[5, 0, 1, 5, 5, 10, 10]] }))
assert.deepEqual(legacy.guides, [])
assert.equal(legacy.strokes[0][0], 0)
for (const guides of [
  null,
  [
    [
      [1, 2],
      [1, 2],
    ],
  ],
  [
    [
      [0, 0],
      ['1', 1],
    ],
  ],
  Array(129).fill(leg),
])
  assert.throws(() => parseProject(JSON.stringify({ ...s, guides })))
const w = await wasm()
w.init(s.n)
for (const v of s.strokes) w.paint(...v)
assert.equal(w.source(252, 256, 2, 0, 0.46), 0)
w.configure(0.5, 4, 1, 0, 1)
step(w, 1120)
for (const [x, y] of [
  [260, 256],
  [252, 245],
  [256, 226],
  [256, 286],
])
  assert(field(w, s.n, 3)[y * s.n + x] > 1e-6)
console.log(
  'PASS old and new saves, resizing, simulated current on all four sides of a measured folded dipole',
)
