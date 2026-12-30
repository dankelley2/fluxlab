import { clamp, planes, pitch, point, type Mesh, type Vec, type VolumeView } from './model'
import { colors as feedColors, letter } from '../project'

export type XY = [number, number]
export type Camera = {
  normal: number
  layer: number
  yaw: number
  tilt: number
  zoom: number
  face: boolean
  grid: boolean
  pan: XY
}
export const xyz = (normal: number, u: number, v: number, w: number) => {
  const [i, j, k] = planes[normal]
  const out: Vec = [0, 0, 0]
  out[i] = u
  out[j] = v
  out[k] = w
  return out
}

function orientation({ normal, face, yaw: azimuth, tilt: elevation }: Camera) {
  const yaw = face ? 0 : azimuth,
    tilt = face ? Math.PI / 2 : elevation
  // XZ has a negative Y normal for a right-handed local basis.
  const sign = normal === 1 ? -1 : 1
  const a = Math.cos(yaw),
    b = Math.sin(yaw),
    c = Math.cos(tilt),
    d = Math.sin(tilt)
  return { a, b, c, d, sign }
}

// Enclose the cube's diagonal from every angle. Intersect the orthographic
// camera rays with successive layers along the most face-on axis. For an XY
// face view each ray samples every Z layer, even at the two ends of the cube.
const span = 1.75
export function volumeView(cam: Camera, n: number, opacity: number): VolumeView {
  const { a, b, c, d, sign } = orientation(cam)
  const right = xyz(cam.normal, a, -b, 0)
  const down = xyz(cam.normal, -d * b, -d * a, -sign * c)
  const front = xyz(cam.normal, -c * b, -c * a, sign * d)
  const speed = Math.max(...front.map(Math.abs))
  const axis = front.findIndex((v) => Math.abs(v) === speed)
  const march = point(front, (v) => -v / speed)
  const origin = point(march, (v) => (n - 1) * 0.5 * (1 - v))
  const delta = (vec: Vec) => point(vec, (v, k) => n * span * (v - (march[k] * vec[axis]) / march[axis]))
  // Pack the two interpolated axes first, then the integer march axis.
  const pack = (v: Vec) => [v[(axis + 1) % 3], v[(axis + 2) % 3], v[axis], 0]
  const rays = [origin, delta(right), delta(down), march].flatMap(pack)
  return { axis, rays, alpha: (3 * (opacity / 100) ** 2 * 96) / (n * speed) }
}

// An orthographic projection keeps the drawing plane affine. Use its inverse
// for picking, so dragging a wire operates on exactly the visible slice.
export function projection(n: number, cam: Camera, width: number, height: number) {
  const { normal, layer, face } = cam,
    [i, j, k] = planes[normal]
  const { a, b, c, d, sign } = orientation(cam)
  const scale =
    Math.max(
      0.5,
      Math.min((width - 20) / (face ? 1.12 : 1.54), (height - 100) / (face ? 1.12 : 1.22)) / n,
    ) * cam.zoom
  const mid = n / 2,
    ox = width / 2 + cam.pan[0],
    oy = height / 2 - 12 + cam.pan[1]
  function depth(p: Vec) {
    return d * sign * (p[k] - mid) - c * (b * (p[i] - mid) + a * (p[j] - mid))
  }
  function screen(p: Vec): XY {
    const u = p[i] - mid,
      v = p[j] - mid,
      w = sign * (p[k] - mid)
    return [ox + scale * (a * u - b * v), oy - scale * (d * (b * u + a * v) + c * w)]
  }
  function pick([x, y]: XY) {
    const s = (x - ox) / scale,
      t = ((oy - y) / scale - c * sign * (layer - mid)) / d
    return xyz(normal, Math.round(mid + a * s + b * t), Math.round(mid - b * s + a * t), layer)
  }
  function nearest(mouse: XY, parts: Mesh[]) {
    let best = Infinity,
      hit: { wire: number; p: Vec } | null = null
    parts.forEach(({ a, b, axis, r }, wire) => {
      if (face && (a[k] > layer || b[k] < layer)) return
      const [x, y] = screen(a),
        [x2, y2] = screen(b)
      const dx = x2 - x,
        dy = y2 - y
      const t =
        face && axis === k
          ? (layer - a[k]) / (b[k] - a[k])
          : clamp(((mouse[0] - x) * dx + (mouse[1] - y) * dy) / (dx * dx + dy * dy || 1), 0, 1)
      const distance = Math.hypot(x + t * dx - mouse[0], y + t * dy - mouse[1])
      if (distance > 10 + scale * (r + 0.5)) return
      const p = point(a, (v, l) => Math.round(v + t * (b[l] - v)))
      const score = distance - depth(p) * 0.0001
      if (score < best) {
        hit = { wire, p }
        best = score
      }
    })
    return hit as { wire: number; p: Vec } | null
  }
  return { screen, pick, depth, scale, nearest }
}

type Frame = {
  cam: Camera
  n: number
  parts: Mesh[]
  slice: HTMLCanvasElement | null
  volume: boolean
  preview: Vec[] | null
  highlight: number
  selected: number
}
const axes = ['X', 'Y', 'Z'],
  colors = ['#ff9283', '#75ebc3', '#79aeff']
export function draw(
  canvas: HTMLCanvasElement,
  { cam, n, parts, slice, volume, preview, highlight, selected }: Frame,
) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    ctx = canvas.getContext('2d')!
  const ratio = Math.min(devicePixelRatio, 2)
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(h * ratio)
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, w, h)
  const { normal, layer } = cam
  const [i, , k] = planes[normal]
  const { screen, scale, depth } = projection(n, cam, w, h)
  const mid = n / 2
  const p = (u: number, v: number, z = layer) => xyz(normal, u, v, z)
  function line(pts: Vec[], color: string, size = 1, fill = '') {
    ctx.beginPath()
    pts.forEach((pt, k) => (k ? ctx.lineTo(...screen(pt)) : ctx.moveTo(...screen(pt))))
    if (fill) {
      ctx.closePath()
      ctx.fillStyle = fill
      ctx.fill()
    }
    ctx.lineWidth = size
    ctx.strokeStyle = color
    ctx.stroke()
  }
  function label(text: string, [x, y]: XY, ink: string) {
    ctx.font = '500 12px Plex, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const width = ctx.measureText(text).width + 14
    ctx.fillStyle = '#0a131ff2'
    ctx.beginPath()
    ctx.roundRect(x - width / 2, y - 11, width, 22, 5)
    ctx.fill()
    ctx.fillStyle = ink
    ctx.fillText(text, x, y)
  }
  const lo = -0.5,
    hi = n - 0.5
  const corners = (z: number) => [p(lo, lo, z), p(hi, lo, z), p(hi, hi, z), p(lo, hi, z), p(lo, lo, z)]
  if (!cam.face) {
    const lower = corners(lo),
      upper = corners(hi)
    line(lower, '#50769955')
    line(upper, '#50769955')
    for (let k = 0; k < 4; k++) line([lower[k], upper[k]], '#50769955')
  }
  if (!volume || cam.grid || cam.face) line(corners(layer), '#5889a8aa', 1, volume ? '' : '#0c1a29')
  if (slice && volume) {
    const m = (n - 1) / 2
    const [x, y] = screen([m, m, m]),
      side = span * n * scale
    ctx.drawImage(slice, x - side / 2, y - side / 2, side, side)
  } else if (slice) {
    const [x, y] = screen(p(lo, hi)),
      [u, v] = screen(p(hi, hi)),
      [s, t] = screen(p(lo, lo))
    ctx.save()
    ctx.transform((u - x) / n, (v - y) / n, (s - x) / n, (t - y) / n, x, y)
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = 0.94
    ctx.drawImage(slice, 0, 0)
    ctx.restore()
  }
  if (cam.grid) {
    ctx.save()
    if (volume) ctx.globalAlpha = 0.56
    const stride = scale < 5 ? 4 : scale < 10 ? 2 : 1
    for (let u = 0; u < n; u += stride) {
      const color = u === mid ? '#b4ddef4f' : u % 8 === 0 ? '#9cc3e52d' : '#9cc3e514'
      line([p(u, lo), p(u, hi)], color)
      line([p(lo, u), p(hi, u)], color)
    }
    const l = n / 8 - 0.5,
      r = hi - n / 8
    ctx.setLineDash([5, 5])
    line([p(l, l), p(l, r), p(r, r), p(r, l), p(l, l)], '#b0def861')
    ctx.setLineDash([])
    ctx.restore()
  }
  // Draw the visible faces of each square rod, split at every driven gap.
  const blocks: { lo: Vec; hi: Vec; z: number; color: string[] }[] = []
  const markers: { id: number; at: XY }[] = []
  for (const [id, { a, b, axis, r, gaps }] of parts.entries()) {
    const color =
      id === highlight
        ? ['#ffbf76', '#df9951', '#bc7239']
        : cam.face && (a[k] > layer || b[k] < layer)
          ? ['#647489', '#586273', '#404d60']
          : ['#f3fbff', '#b4d1e1', '#7494aa']
    let start = a[axis]
    for (let j = 0; j <= gaps.length; j++) {
      const gap = gaps[j]
      const end = gap ? gap.cell - 1 : b[axis]
      const lo = point(a, (v, l) => (l === axis ? start : v - r) - 0.5)
      const hi = point(b, (v, l) => (l === axis ? end : v + r) + 0.5)
      blocks.push({ lo, hi, z: (depth(lo) + depth(hi)) / 2, color })
      if (gap) {
        markers.push({ id: gap.id, at: screen(point(a, (v, l) => (l === axis ? gap.cell : v))) })
        start = gap.cell + 1
      }
    }
  }
  for (const { lo, hi, color } of blocks.sort((a, b) => a.z - b.z)) {
    for (const ax of [0, 1, 2]) {
      const other = [(ax + 1) % 3, (ax + 2) % 3]
      const front = depth(point(lo, (v, q) => (q === ax ? v + 1 : v))) - depth(lo)
      if (Math.abs(front) < 1e-6) continue
      const pts = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ].map((pair) => point(lo, (v, q) => ((q === ax ? front > 0 : pair[other.indexOf(q)]) ? hi[q] : v)))
      line(pts, '#0e2130a6', 0.8, color[ax === k ? 0 : ax === i ? 1 : 2])
    }
  }
  for (const { id, at } of markers.sort((a, b) => Number(a.id === selected) - Number(b.id === selected))) {
    if (id === selected && markers.length > 1) {
      ctx.beginPath()
      ctx.arc(...at, 13, 0, 2 * Math.PI)
      ctx.lineWidth = 1.5
      ctx.strokeStyle = '#fff'
      ctx.stroke()
    }
    ctx.beginPath()
    ctx.arc(...at, 10, 0, 2 * Math.PI)
    ctx.fillStyle = feedColors[id]
    ctx.fill()
    ctx.lineWidth = 2
    ctx.strokeStyle = '#0c2731'
    ctx.stroke()
    ctx.fillStyle = '#0a252a'
    ctx.font = 'bold 12px Inter'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(letter(id), ...at)
  }
  if (preview?.length) {
    const valid = preview.every((v) => v.every((x) => x >= n / 8 && x <= n - n / 8 - 1))
    const ink = valid ? '#72ffe6' : '#ff887d'
    line(preview, ink, Math.max(2, scale * 0.55))
    for (const p of preview) {
      ctx.beginPath()
      ctx.arc(...screen(p), 4, 0, Math.PI * 2)
      ctx.fillStyle = ink
      ctx.fill()
    }
    if (preview.length === 2) {
      const [x, y] = screen(preview[1])
      const length = Math.hypot(...point(preview[0], (v, l) => (v - preview[1][l]) * pitch(n)))
      label(length + ' mm', [clamp(x, 50, w - 50), clamp(y - 24, 24, h - 24)], ink)
    }
  }
  // A fixed screen-space triad follows the camera, even at high zoom.
  if (w > 420 && h > 280) {
    const anchor: XY = [62, h - 66]
    const center = screen(p(mid, mid, mid))
    for (let l = 0; l < 3; l++) {
      const end = screen(point(p(mid, mid, mid), (v, q) => (q === l ? v + 1 : v)))
      const x = (end[0] - center[0]) / scale,
        y = (end[1] - center[1]) / scale
      if (Math.hypot(x, y) < 0.05) continue
      ctx.beginPath()
      ctx.moveTo(...anchor)
      ctx.lineTo(anchor[0] + x * 30, anchor[1] + y * 30)
      ctx.lineWidth = 1.8
      ctx.strokeStyle = colors[l]
      ctx.stroke()
      ctx.font = '500 12px Plex, monospace'
      ctx.fillStyle = colors[l]
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(axes[l], anchor[0] + x * 42, anchor[1] + y * 42)
    }
  }
}
