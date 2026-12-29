import type { Guide, Point, Scene } from './types'

export const wavelength = (freq: number) => 299.792458 / freq
export const cellMM = (n: number) => 2560 / n
export const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
export const compact = (n: number) => String(+n.toFixed(3))
export const describe = (cells: number, s: Scene) =>
  compact(cells * cellMM(s.n)) + ' mm · ' + compact((cells * cellMM(s.n)) / wavelength(s.freq)) + 'λ'

// A deliberately small measurement grammar. Products, quotients, and one
// unit are sufficient for wavelength fractions. Never execute input as code.
export function cells(text: string, s: Pick<Scene, 'freq' | 'n'>) {
  const units: Record<string, number> = {
    mm: 1,
    cm: 10,
    m: 1000,
    in: 25.4,
    cell: cellMM(s.n),
    λ: wavelength(s.freq),
  }
  let t = text
    .toLowerCase()
    .trim()
    .replace(/wavelength|wavelen|lambda/g, 'λ')
    .replace(/cells|px/g, 'cell')
    .replace(/inches|inch|"/g, 'in')
    .replace(/[×·]/g, '*')
    .replace(/−/g, '-')
  const sign = t.startsWith('-') ? -1 : 1
  t = t.replace(/^[+-]/, '').trim()
  const tokens = t.match(/\d+(?:\.\d*)?|\.\d+|mm|cm|m|in|cell|λ|[*/]|\S/g) ?? []
  let value = 1,
    unit = false,
    op = '*',
    last = ''
  for (const token of tokens) {
    if (token === '/' || token === '*') {
      if (op) return NaN
      op = token
      continue
    }
    const isUnit = Object.hasOwn(units, token)
    if (isUnit && (unit || op === '/')) return NaN
    if (!op && !isUnit && last !== 'unit') return NaN
    const num = isUnit ? units[token] : Number(token)
    value = op === '/' ? value / num : value * num
    unit ||= isUnit
    last = isUnit ? 'unit' : 'number'
    op = ''
  }
  return op || !Number.isFinite(value) ? NaN : (sign * value) / cellMM(s.n)
}

export function normal([[x, y], [a, b]]: Guide): Point {
  const dx = a - x,
    dy = b - y
  const d = Math.hypot(dx, dy)
  const sign = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) : -Math.sign(dy)
  return [(-dy * sign) / d, (dx * sign) / d]
}
export function offset(g: Guide, amount: number): Guide {
  const [u, v] = normal(g)
  const move = ([x, y]: Point): Point => [x + u * amount, y + v * amount]
  return [move(g[0]), move(g[1])]
}
export function signedDistance(g: Guide, p: Point) {
  const [nx, ny] = normal(g)
  return (p[0] - g[0][0]) * nx + (p[1] - g[0][1]) * ny
}
export function validGuide(g: Guide, n: number) {
  if (
    !Array.isArray(g) ||
    g.length !== 2 ||
    !g.every(
      (p) =>
        Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v) && Math.abs(v) < 4 * n),
    ) ||
    distance(...g) < 0.001
  )
    return false
  const d = [
    signedDistance(g, [0, 0]),
    signedDistance(g, [n - 1, 0]),
    signedDistance(g, [0, n - 1]),
    signedDistance(g, [n - 1, n - 1]),
  ]
  return Math.min(...d) < 1 && Math.max(...d) > -1
}
export function intersection(a: Guide, b: Guide): Point | undefined {
  const d0 = signedDistance(b, a[0])
  const d1 = signedDistance(b, a[1])
  if (Math.abs(d1 - d0) < 1e-8) return
  const k = d0 / (d0 - d1)
  return [a[0][0] + k * (a[1][0] - a[0][0]), a[0][1] + k * (a[1][1] - a[0][1])]
}
export const midpoint = ([a, b]: Guide): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
export function within(p: Point, n: number) {
  return p.every((v) => v >= 0 && v < n)
}
const rounded = (p: Point, n: number): Point =>
  [0, 1].map((i) => Math.min(n - 1, Math.max(0, Math.round(p[i])))) as Point
export interface Snap {
  p: Point
  type: string
  id?: number
}

export function snap(raw: Point, n: number, pitch: number, guides: Guide[], tol: number): Snap {
  const grid = (x: number) => n / 2 + pitch * Math.round((x - n / 2) / pitch)
  const base: Point = pitch ? [grid(raw[0]), grid(raw[1])] : raw
  let found: Snap = { p: rounded(base, n), type: pitch ? 'Grid' : '' }
  const near = guides
    .map((g, id) => ({ g, id, d: signedDistance(g, raw) }))
    .filter((t) => Math.abs(t.d) <= tol)
    .sort((a, b) => Math.abs(a.d) - Math.abs(b.d))
  if (!near.length) return found
  const { g, d, id } = near[0]
  const [nx, ny] = normal(g)
  const proj: Point = [raw[0] - nx * d, raw[1] - ny * d]
  // Keep the grid pitch along a horizontal or vertical construction line.
  if (pitch && nx === 0) proj[0] = base[0]
  if (pitch && ny === 0) proj[1] = base[1]
  found = { p: rounded(proj, n), type: 'G' + (id + 1), id }
  let best = tol
  function consider(p: Point | undefined, type: string, k: number) {
    if (!p || !within(p, n)) return
    const r = distance(p, raw)
    if (r <= best) {
      best = r
      found = { p: rounded(p, n), type, id: k }
    }
  }
  for (const t of near) {
    consider(t.g[0], 'End', t.id)
    consider(t.g[1], 'End', t.id)
    consider(midpoint(t.g), 'Mid', t.id)
    if (id !== t.id) consider(intersection(g, t.g), 'Cross', id)
  }
  return found
}

// A measured line always has integer endpoints. For an odd span the center
// falls between two cells and the dragged end gets the extra cell.
export function segment(
  start: Point,
  end: Point,
  axis: number,
  shift: boolean,
  length: number,
  centered: boolean,
): Guide {
  let dx = end[0] - start[0],
    dy = end[1] - start[1]
  if (axis === 1) dy = 0
  else if (axis === 2) dx = 0
  else if (shift) {
    const a = (Math.round((Math.atan2(dy, dx) * 4) / Math.PI) * Math.PI) / 4
    const l = Math.hypot(dx, dy)
    dx = l * Math.cos(a)
    dy = l * Math.sin(a)
  } else if (Math.abs(dx) > Math.abs(dy) * 12) dy = 0
  else if (Math.abs(dy) > Math.abs(dx) * 12) dx = 0
  if (length > 0) {
    if (!dx && !dy) {
      if (axis === 2) dy = 1
      else dx = 1
    }
    const scale = length / Math.hypot(dx, dy)
    dx *= scale
    dy *= scale
  } else if (centered) {
    dx *= 2
    dy *= 2
  }
  dx = Math.round(dx)
  dy = Math.round(dy)
  const a: Point = centered ? [start[0] - Math.trunc(dx / 2), start[1] - Math.trunc(dy / 2)] : start
  return [a, [a[0] + dx, a[1] + dy]]
}
