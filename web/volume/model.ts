export type Vec = [number, number, number]
export type Rod = { a: Vec; b: Vec; width: number }
export type Feed = { id: number; wire: number; at: number; amp: number; phase: number }
export const maxFeeds = 16
export const meshSizes = [64, 96, 128, 256, 512]
export type Design = {
  format: 'fluxlab-3d-2'
  n: number
  mhz: number
  rods: Rod[]
  feeds: Feed[]
}
export type VolumeView = { axis: number; alpha: number; rays: number[] }
export type Slice = { normal: number; layer: number; mode: number; gain: number; volume?: VolumeView }
export type Mesh = { a: Vec; b: Vec; axis: number; r: number; gaps: { id: number; cell: number }[] }
export type Core3 = {
  memory: WebAssembly.Memory
  vol_init(n: number, cpu: number): void
  vol_section(n: number, first: number, end: number): void
  vol_magnetic(ghz: number): void
  vol_pack(mode: number): number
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
    feed: number,
  ): number
  vol_shorted(): number
  vol_feed(id: number, amplitude: number, degrees: number): void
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
export const names = ['Dipole', 'Yagi–Uda', 'Folded dipole', 'Bent dipole', 'Blank', 'Phased array']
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
  } else if (id === 5) {
    for (const x of [-180, -60, 60, 180]) add([x, -72, 0], [x, 72, 0])
  }
  const feeds = rods
    .slice(0, id === 5 ? 4 : 1)
    .map((_, wire) => ({ id: wire, wire, at: 0, amp: 1, phase: wire * 45 }))
  return { format: 'fluxlab-3d-2', n, mhz: 1000, rods, feeds }
}
// A legacy gap had no phase offset and a unit drive. Retain its physical
// location when loading a v1 file. mesh() validates both formats after import.
export function decodeProject(json: string): Design {
  const s = JSON.parse(json)
  if (s?.format !== 'fluxlab-3d-1') return s
  const { feed, ...rest } = s
  return {
    ...rest,
    format: 'fluxlab-3d-2',
    feeds: feed === null ? [] : [{ id: 0, wire: feed?.wire, at: feed?.at, amp: feed?.amp ?? 1, phase: 0 }],
  }
}
export function placeFeed(s: Design, wire: number, at: number, move?: number): Design {
  if (move !== undefined) {
    return { ...s, feeds: s.feeds.map((f) => (f.id === move ? { ...f, wire, at } : f)) }
  }
  let id = 0
  while (s.feeds.some((f) => f.id === id)) id++
  if (id >= maxFeeds) throw Error('All 16 feeds are in use. Move or remove an existing feed.')
  return { ...s, feeds: [...s.feeds, { id, wire, at, amp: 1, phase: 0 }] }
}
export function eraseWire(s: Design, wire: number): Design {
  return {
    ...s,
    rods: s.rods.filter((_, i) => i !== wire),
    feeds: s.feeds
      .filter((f) => f.wire !== wire)
      .map((f) => ({ ...f, wire: f.wire - Number(f.wire > wire) })),
  }
}
const validVec = (v: Vec) =>
  Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && Math.abs(x) <= 384)
export function mesh(s: Design): Mesh[] {
  if (
    !s ||
    s.format !== 'fluxlab-3d-2' ||
    !meshSizes.includes(s.n) ||
    !Number.isFinite(s.mhz) ||
    s.mhz < 400 ||
    s.mhz > 1800 ||
    !Array.isArray(s.rods) ||
    s.rods.length > 160 ||
    !Array.isArray(s.feeds) ||
    s.feeds.length > maxFeeds
  )
    throw Error('Use a 3D project with up to 160 wires and 16 feeds.')
  const { n, feeds } = s,
    d = pitch(n)
  const ids = new Set<number>()
  for (const f of feeds) {
    if (
      !f ||
      !Number.isInteger(f.id) ||
      f.id < 0 ||
      f.id >= maxFeeds ||
      ids.has(f.id) ||
      !Number.isInteger(f.wire) ||
      !s.rods[f.wire] ||
      !Number.isFinite(f.at) ||
      !Number.isFinite(f.amp) ||
      f.amp < 0 ||
      f.amp > 2 ||
      !Number.isFinite(f.phase) ||
      f.phase < 0 ||
      f.phase > 360
    )
      throw Error('Invalid feed. Check the wire, label, amplitude and phase.')
    ids.add(f.id)
  }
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
    if (a.some((x, j) => x - (k === j ? 0 : r) < n / 8 || b[j] + (k === j ? 0 : r) >= n - n / 8))
      throw Error('Leave the shaded edge clear for absorbing boundaries.')
    const gaps = feeds
      .filter((f) => f.wire === i)
      .map((f) => ({ id: f.id, cell: Math.round(f.at / d) + n / 2 }))
      .sort((a, b) => a.cell - b.cell)
    for (const [j, gap] of gaps.entries()) {
      if (gap.cell <= a[k] || gap.cell >= b[k]) throw Error('Place the feed between the ends of a wire.')
      if (j && gap.cell - gaps[j - 1].cell < 2)
        throw Error('Leave at least one metal cell between feed gaps.')
    }
    return { a, b, r, axis: k, gaps }
  })
  for (const src of wires)
    for (const { cell: gap } of src.gaps) {
      const { axis: k, a, r } = src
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
  for (const r of rods) {
    const add = (a: Vec, b: Vec, gap = -1, id = 0) => {
      if (!w.vol_rod(...a, ...b, r.r, gap, id)) throw Error('Wire is outside the simulation.')
    }
    if (!r.gaps.length) add(r.a, r.b)
    // Adjacent sections share one metal voxel. The shared PEC edge mask
    // is idempotent, and each section has exactly one driven gap.
    const a: Vec = [...r.a]
    for (const [i, gap] of r.gaps.entries()) {
      const b: Vec = [...r.b]
      if (i + 1 < r.gaps.length) b[r.axis] = gap.cell + 1
      add(a, b, gap.cell, gap.id)
      a[r.axis] = b[r.axis]
    }
  }
  if (w.vol_shorted()) throw Error('Another wire closes this gap.')
}
export function tune(w: Core3, feeds: Feed[]) {
  for (const f of feeds) w.vol_feed(f.id, f.amp, f.phase)
}

export interface Run {
  n: number
  mhz: number
  feeds: Feed[]
  mesh: Mesh[]
  slice: Slice
  cpu: boolean
  epoch: number
}
