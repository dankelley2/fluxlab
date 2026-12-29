import presets from './presets.json'
import { Guide, Scene, Stroke } from './types'
import { validGuide } from './drafting'
export { presets }
export const sizes = [256, 512, 1024, 2048]
export const colors = [
  '#58efd0',
  '#ffbd60',
  '#ec86ff',
  '#83b9ff',
  '#ff808d',
  '#a3e562',
  '#ff9b78',
  '#ceacff',
  '#68d9ff',
  '#ff8cbd',
  '#ccde81',
  '#52f0a2',
  '#f68981',
  '#d4c5ff',
  '#eff08b',
  '#afcddd',
]
export const letter = (k: number) => String.fromCharCode(65 + k)
export const axes = ['Point · Hz', 'Horizontal · Ex', 'Vertical · Ey']
export function preset(id: number, n: number): Scene {
  const p = presets[id] ?? { name: 'Untitled', feeds: [], freq: 1.2 }
  const strokes: Stroke[] = (p.lines ?? []).map(([m, r, x, y, a, b]) => [1, m, r, x, y, a, b])
  if (p.fill) {
    const [m, x, y] = p.fill
    strokes.push([4, m, 0, x, y, x, y])
  }
  return resize(
    {
      version: 1,
      n: 256,
      name: p.name,
      eps: 4,
      mu: 1,
      sigma: 0,
      freq: p.freq,
      probes: [],
      guides: (p.guides ?? []).map(
        ([x, y, a, b]): Guide => [
          [x, y],
          [a, b],
        ],
      ),
      strokes,
      feeds: p.feeds.map(([x, y, axis, phase, amp], id) => ({ id, x, y, axis, phase, amp })),
    },
    n,
  )
}
export function resize(scene: Scene, n: number): Scene {
  const s = n / scene.n
  const map = (x: number) => (x === scene.n - 1 ? n - 1 : Math.min(n - 1, Math.round(x * s)))
  const clamp = (x: number) => Math.max(1, Math.min(n - 2, map(x)))
  const feeds = scene.feeds.map((f) => ({ ...f, x: clamp(f.x), y: clamp(f.y) }))
  if (new Set(feeds.map((f) => f.y * n + f.x)).size !== feeds.length)
    throw Error('Move overlapping feeds apart before reducing the grid.')
  return {
    ...scene,
    n,
    feeds,
    guides: scene.guides.map(([[x, y], [a, b]]) => [
      [x * s, y * s],
      [a * s, b * s],
    ]),
    probes: scene.probes.map(([x, y]) => [map(x), map(y)]),
    strokes: scene.strokes.map(([k, m, r, x, y, a, b]) => [
      k,
      m,
      Math.min(128, Math.round(r * s)),
      map(x),
      map(y),
      map(a),
      map(b),
    ]),
  }
}
export function parseProject(text: string, onMissingAxis?: (id: number) => void): Scene {
  const s: Scene = JSON.parse(text)
  function num(x: number, a: number, b: number, i = true) {
    return Number.isFinite(x) && x >= a && x <= b && (!i || Number.isInteger(x))
  }
  const xy = (v: number) => num(v, 0, s.n - 1)
  if (
    !s ||
    s.version !== 1 ||
    !sizes.includes(s.n) ||
    typeof s.name !== 'string' ||
    s.name.length > 64 ||
    !num(s.freq, 0.4, 1.8, false) ||
    !num(s.eps, 1, 4, false) ||
    !num(s.mu, 1, 2, false) ||
    s.eps * s.mu > 4.00001 ||
    !num(s.sigma, 0, 0.1, false) ||
    !Array.isArray(s.feeds) ||
    s.feeds.length > 16 ||
    !s.feeds.every(
      (f) =>
        num(f.id, 0, 15) &&
        num(f.x, 1, s.n - 2) &&
        num(f.y, 1, s.n - 2) &&
        (num(f.axis, 0, 2) || (onMissingAxis && f.axis === null)) &&
        num(f.phase, 0, 360, false) &&
        num(f.amp, 0, 2, false),
    ) ||
    new Set(s.feeds.map((f) => f.id)).size !== s.feeds.length ||
    new Set(s.feeds.map((f) => f.x + f.y * s.n)).size !== s.feeds.length ||
    !Array.isArray(s.probes) ||
    s.probes.length > 8 ||
    !s.probes.every((p) => Array.isArray(p) && p.length === 2 && p.every(xy)) ||
    (s.guides !== undefined &&
      (!Array.isArray(s.guides) || s.guides.length > 128 || !s.guides.every((g) => validGuide(g, s.n)))) ||
    !Array.isArray(s.strokes) ||
    s.strokes.length > 80000 ||
    !s.strokes.every(
      (v) =>
        Array.isArray(v) &&
        v.length === 7 &&
        (num(v[0], 0, 4) || (v[0] === 5 && v[1] === 0)) &&
        num(v[1], 0, 3) &&
        num(v[2], 0, 128) &&
        v.slice(3).every(xy),
    )
  )
    throw Error('This file is not a valid Fluxlab project.')
  // The old line-direction handler could write NaN to a feed, saved as null.
  // Recover only that case and let the user know which feeds need a direction.
  for (const feed of s.feeds) {
    if (feed.axis === null) {
      feed.axis = 0
      onMissingAxis?.(feed.id)
    }
  }
  s.guides ??= []
  for (const v of s.strokes) if (v[0] === 5) v[0] = 0
  return s
}
export function ring(s: Scene) {
  let cx = 0,
    cy = 0
  for (const f of s.feeds) {
    cx += f.x
    cy += f.y
  }
  cx = s.feeds.length ? Math.round(cx / s.feeds.length) : s.n / 2
  cy = s.feeds.length ? Math.round(cy / s.feeds.length) : s.n / 2
  const r = Math.round(Math.min(s.n * 0.32, Math.min(cx, cy, s.n - 1 - cx, s.n - 1 - cy) * 0.9))
  return [cx, cy, r]
}
