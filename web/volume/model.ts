export type Vec = [number, number, number]
export type Rod = { a: Vec; b: Vec; width: number }
export type Design = {
  format: 'fluxlab-3d-1'
  n: number
  mhz: number
  rods: Rod[]
  feed: { wire: number; at: number } | null
}
export type VolumeView = { axis: number; alpha: number; rays: number[] }
export type Slice = { normal: number; layer: number; mode: number; gain: number; volume?: VolumeView }
export type Mesh = { a: Vec; b: Vec; axis: number; r: number; gap: number }
export type Core3 = {
  memory: WebAssembly.Memory
  vol_init(n: number, cpu: number): void
  vol_reset(geometry: number): void
  vol_rod(
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    w: number,
    radius: number,
    gap: number,
  ): number
  vol_shorted(): number
  vol_step(count: number, ghz: number): number
  vol_time(): number
  vol_buffer(k: number): number
  vol_slice(normal: number, layer: number, mode: number, gain: number): number
  vol_camera(): number
  vol_render(axis: number, mode: number, gain: number, alpha: number, size: number): number
}
export const planes = [
  [1, 2, 0],
  [0, 2, 1],
  [0, 1, 2],
] as const
export const names = ['Dipole', 'Yagi–Uda', 'Folded dipole', 'Bent dipole', 'Blank']
export const pitch = (n: number) => 768 / n
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(x, lo))
export const point = (a: Vec, fn: (x: number, k: number) => number) => a.map(fn) as Vec
export const index = (a: Vec, n: number) => point(a, (x) => Math.round(x / pitch(n)) + n / 2)
export const physical = (a: Vec, n: number) => point(a, (x) => (x - n / 2) * pitch(n))
export const axis = (rod: Rod) => rod.a.findIndex((x, i) => x !== rod.b[i])
export function preset3(id: number, n = 96): Design {
  const rods: Rod[] = []
  const add = (a: Vec, b: Vec) => rods.push({ a, b, width: 8 })
  if (id === 0 || id === 1) add([0, -72, 0], [0, 72, 0])
  if (id === 1) {
    add([-64, -80, 0], [-64, 80, 0])
    for (const x of [56, 120, 184]) add([x, -64, 0], [x, 64, 0])
  } else if (id === 2) {
    add([0, -72, -16], [0, 72, -16])
    add([0, -72, 16], [0, 72, 16])
    for (const y of [-72, 72]) add([0, y, -16], [0, y, 16])
  } else if (id === 3) {
    add([0, 0, -32], [0, 0, 32])
    add([0, 0, 32], [40, 0, 32])
    add([0, 0, -32], [0, 40, -32])
  }
  return { format: 'fluxlab-3d-1', n, mhz: 1000, rods, feed: rods.length ? { wire: 0, at: 0 } : null }
}
const validVec = (v: Vec) =>
  Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && Math.abs(x) <= 384)
export function mesh(s: Design): Mesh[] {
  if (
    !s ||
    s.format !== 'fluxlab-3d-1' ||
    ![64, 96, 128].includes(s.n) ||
    !Number.isFinite(s.mhz) ||
    s.mhz < 400 ||
    s.mhz > 1800 ||
    !Array.isArray(s.rods) ||
    s.rods.length > 160 ||
    (s.feed !== null &&
      (!s.feed || !Number.isInteger(s.feed.wire) || !s.rods[s.feed.wire] || !Number.isFinite(s.feed.at)))
  )
    throw Error('Use a 3D project with up to 160 wires.')
  const { n, feed } = s,
    d = pitch(n)
  const wires = s.rods.map((rod, i) => {
    if (
      !rod ||
      !validVec(rod.a) ||
      !validVec(rod.b) ||
      !Number.isFinite(rod.width) ||
      rod.width <= 0 ||
      rod.width > 60 ||
      rod.a.filter((x, k) => x !== rod.b[k]).length !== 1
    )
      throw Error('Draw one straight X, Y or Z segment at a time.')
    const k = axis(rod)
    const a = index(rod.a, n),
      b = index(rod.b, n)
    if (a[k] > b[k]) [a[k], b[k]] = [b[k], a[k]]
    if (a[k] === b[k]) throw Error('A wire collapses on this grid. Use a finer mesh.')
    const r = Math.max(0, Math.round((rod.width / d - 1) / 2))
    if (r > 2) throw Error('This wire spans more than five cells. Reduce its width or use a coarser mesh.')
    if (a.some((x, j) => x - (k === j ? 0 : r) < n / 8 || b[j] + (k === j ? 0 : r) >= n - n / 8))
      throw Error('Leave the shaded edge clear for absorbing boundaries.')
    let gap = -1
    if (feed?.wire === i) {
      gap = Math.round(feed.at / d) + n / 2
      if (gap <= a[k] || gap >= b[k]) throw Error('Place the feed between the ends of a wire.')
    }
    return { a, b, r, axis: k, gap }
  })
  const src = wires.find((w) => w.gap >= 0)
  if (src) {
    const { axis: k, gap, a, r } = src
    for (const other of wires) {
      if (other === src) continue
      if (
        a.every((x, i) => {
          const center = i === k ? gap : x
          const span = (i === k ? 0 : r + 1) + (other.axis === i ? 0 : other.r)
          return center >= other.a[i] - span && center <= other.b[i] + span
        })
      )
        throw Error('Metal crosses the feed gap. Move the feed away from the junction.')
    }
  }
  return wires
}
export function stamp(w: Core3, rods: Mesh[]) {
  w.vol_reset(1)
  for (const r of rods)
    if (!w.vol_rod(...r.a, ...r.b, r.r, r.gap)) throw Error('Wire is outside the simulation.')
  if (w.vol_shorted()) throw Error('Another wire closes this gap.')
}

export interface Run {
  n: number
  mhz: number
  mesh: Mesh[]
  slice: Slice
  cpu: boolean
  epoch: number
}
