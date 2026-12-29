import { $, button, icon, toast, clamp, pop, menu, position, slider } from './ui'
import { Point, Scene, Stroke } from './types'
import { colors, letter, ring } from './project'
import { drafting } from './draft-ui'
import { describe, cellMM, compact, distance as dist } from './drafting'
const overlay = $<HTMLCanvasElement>('#overlay'),
  ctx = overlay.getContext('2d')!
const shapes = ['Brush', 'Line', 'Rectangle', 'Circle', 'Flood fill', 'Eraser', 'Pan', 'Guide']
const icons = ['Brush', 'Slash', 'Square', 'Circle', 'PaintBucket', 'Eraser', 'Hand', 'Ruler']
const materials = ['Air', 'Conductor', 'Dielectric', 'Absorber', 'Feed', 'Probe']
const ink = ['#8294a8', '#e4ebf4', '#71acff', '#c48bff', '#ffbc62', '#ff8ca8']
const seq = (length: number) => Array.from({ length }, (_, i) => i)
export function editor(
  scene: () => Scene,
  mode: () => number,
  save: (guideOnly?: boolean) => void,
  send: (strokes?: Stroke[], probes?: boolean) => void,
  refresh: () => void,
  selectProbe: (id: number) => void,
) {
  let width = 0,
    height = 0,
    size = 0,
    ox = 0,
    oy = 0,
    cell = 0,
    zoom = 1,
    panX = 0,
    panY = 0,
    shift = false,
    alt = false,
    fit = false
  let shape = 0,
    material = 1,
    radius = 1,
    drag = '',
    id = -1,
    space = false
  let pointer: Point | undefined,
    start: Point = [0, 0],
    prev: Point = [0, 0],
    anchor: Point = [0, 0]
  const pixels = (x: number, y: number): Point => [ox + (x + 0.5) * cell, oy + (y + 0.5) * cell]
  const cad = drafting(scene, save, redraw)
  const target = ([x, y]: Point) =>
    cad.target([(x - ox) / cell - 0.5, (y - oy) / cell - 0.5], cell, alt || drag === 'erase')
  const inside = ([x, y]: Point) => x >= ox && x < ox + size && y >= oy && y < oy + size
  function controls() {
    Array.from($('#tools').children).forEach((b, i) => b.classList.toggle('selected', i === shape))
    Array.from($('#materials').children).forEach((b, i) =>
      b.classList.toggle('selected', i === material && shape !== 5),
    )
    cad.setTool(shape)
    $('#brush span').textContent = 2 * radius + 1 + ' px'
    $('#brush b').style.width = $('#brush b').style.height = Math.min(15, 6 + radius) + 'px'
    overlay.style.cursor = space || shape === 6 ? 'grab' : 'crosshair'
    redraw()
  }
  function tool(k: number) {
    shape = k
    if (k !== 6 && k !== 5 && material >= 4) material = 1
    controls()
  }
  function mat(k: number) {
    material = k
    if (k >= 4 || shape >= 5) shape = 0
    document.body.classList.remove('open')
    controls()
    if (k === 4) toast('Click to place a feed. Click its letter to set direction.')
    if (k === 5) toast('Click a point on the grid to measure its field.')
  }
  shapes.forEach((label, k) =>
    button(
      $('#tools'),
      label + ' (' + ['B', 'L', 'U', 'C', 'F', 'E', 'H', 'D'][k] + ')',
      icon(icons[k]) + (k === 7 ? '<span>Guide</span>' : ''),
      () => tool(k),
    ),
  )
  materials.forEach((name, k) =>
    button(
      $('#materials'),
      name,
      (k < 4 ? `<b class="swatch m${k}"></b>` : icon(k === 4 ? 'Radio' : 'Crosshair')) + name,
      () => mat(k),
    ),
  )
  $('#add').onclick = () => mat(4)
  $('#brush').onclick = () => {
    if (
      !pop(
        $('#brush'),
        `<label>Brush diameter<output>${radius * 2 + 1} px</output></label><input type="range" aria-label="Brush radius" min="0" max="20" value="${radius}"><small></small>`,
        'controls',
      )
    )
      return
    const input = menu.querySelector('input')!
    slider(input)
    function diameter() {
      radius = +input.value
      slider(input)
      menu.querySelector('output')!.textContent = 2 * radius + 1 + ' px'
      menu.querySelector('small')!.textContent = describe(2 * radius + 1, scene())
      controls()
    }
    input.oninput = diameter
    diameter()
    position()
  }
  function redraw() {
    const s = scene(),
      n = s.n
    ctx.clearRect(0, 0, width, height)
    ctx.save()
    ctx.beginPath()
    ctx.rect(ox, oy, size, size)
    ctx.clip()
    const snapped = pointer ? target(pointer) : undefined
    const preview = drag === 'shape'
    const ends = snapped ? cad.ends(start, snapped.p, shift) : undefined
    cad.draw(ctx, pixels, cell, width, height, preview && shape === 7 ? ends : undefined)
    if (cad.grid() && cell) {
      let step = cell * cad.step()
      while (step < (cad.enabled() ? 5 : 20)) step *= 2
      const [cx, cy] = pixels(n / 2, n / 2)
      ctx.beginPath()
      for (let x = cx - Math.floor((cx - ox) / step) * step; x < ox + size; x += step) {
        const a = Math.floor(x) + 0.5
        ctx.moveTo(a, oy)
        ctx.lineTo(a, oy + size)
      }
      for (let y = cy - Math.floor((cy - oy) / step) * step; y < oy + size; y += step) {
        const a = Math.floor(y) + 0.5
        ctx.moveTo(ox, a)
        ctx.lineTo(ox + size, a)
      }
      ctx.lineWidth = 0.75
      ctx.strokeStyle = cad.enabled() ? 'rgba(161,201,235,.23)' : 'rgba(161,201,235,.115)'
      ctx.stroke()
      if (cell >= 8) {
        ctx.beginPath()
        for (let x = ox; x < ox + size; x += cell) {
          ctx.moveTo(x, oy)
          ctx.lineTo(x, oy + size)
        }
        for (let y = oy; y < oy + size; y += cell) {
          ctx.moveTo(ox, y)
          ctx.lineTo(ox + size, y)
        }
        ctx.stroke()
      }
    }
    if (mode() === 3) {
      const [a, b, r] = ring(s)
      ctx.beginPath()
      ctx.arc(...pixels(a, b), r * cell, 0, Math.PI * 2)
      ctx.strokeStyle = '#e0fff3a6'
      ctx.setLineDash([5, 6])
      ctx.lineWidth = 1.4
      ctx.stroke()
      ctx.setLineDash([])
    }
    let note = ''
    if (pointer && snapped && ends && (preview || inside(pointer)) && !space && shape !== 6) {
      const [x, y] = pixels(...(preview ? ends[1] : snapped.p)),
        [a, b] = pixels(...ends[0])
      ctx.beginPath()
      ctx.lineWidth = preview && shape !== 7 ? (2 * radius + 1) * cell : 1.4
      ctx.lineCap = 'round'
      ctx.strokeStyle =
        preview && !cad.valid(ends)
          ? '#ff7c83'
          : shape === 7
            ? '#63ebca'
            : shape === 5
              ? '#ffffff'
              : ink[material]
      ctx.globalAlpha = 0.9
      if (preview && shape === 1) {
        ctx.moveTo(a, b)
        ctx.lineTo(x, y)
      } else if (preview && shape === 2) ctx.rect(a, b, x - a, y - b)
      else if (preview && shape === 3) ctx.arc(a, b, Math.hypot(a - x, b - y), 0, 2 * Math.PI)
      else
        ctx.arc(
          x,
          y,
          material >= 4 && shape !== 5 ? 11 : Math.max(4, (radius + 0.5) * cell),
          0,
          2 * Math.PI,
        )
      ctx.stroke()
      if (preview || snapped.type) {
        ctx.lineWidth = 1.6
        ctx.strokeStyle = '#62ffdc'
        ctx.strokeRect(x - 4, y - 4, 8, 8)
        if (preview) {
          ctx.strokeRect(a - 4, b - 4, 8, 8)
          const dx = ends[1][0] - ends[0][0],
            dy = ends[1][1] - ends[0][1]
          const angle = Math.round((Math.atan2(-dy, dx) * 180) / Math.PI)
          note =
            shape === 2
              ? compact(Math.abs(dx) * cellMM(n)) + ' × ' + compact(Math.abs(dy) * cellMM(n)) + ' mm'
              : (shape === 3 ? 'r ' : '') +
                describe(shape === 3 ? Math.round(dist(...ends)) : dist(...ends), s) +
                (shape === 3 ? '' : ' · ' + angle + '°')
          if (!cad.valid(ends)) note = 'Check length and grid bounds'
        } else if (snapped.type !== 'Grid') note = snapped.type
      }
      ctx.globalAlpha = 1
    }
    ctx.restore()
    if (fit || zoom < 0.9) {
      ctx.strokeStyle = '#3c4858'
      ctx.lineWidth = 1
      ctx.strokeRect(ox, oy, size, size)
    }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    s.feeds.forEach((f) => {
      const [x, y] = pixels(f.x, f.y),
        color = colors[f.id]
      ctx.save()
      ctx.translate(x, y)
      if (f.axis) {
        ctx.rotate(f.axis === 1 ? 0 : Math.PI / 2)
        ctx.fillStyle = color
        ctx.fillRect(-19, -1.5, 38, 3)
        ctx.rotate(f.axis === 1 ? 0 : -Math.PI / 2)
      }
      ctx.shadowBlur = 9
      ctx.shadowColor = '#000b'
      ctx.fillStyle = '#08131b'
      ctx.beginPath()
      ctx.arc(0, 0, 14, 0, Math.PI * 2)
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(0, 0, 11.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.font = 'bold 13px Inter,sans-serif'
      ctx.fillStyle = '#08131b'
      ctx.fillText(letter(f.id), 0, 0.6)
      ctx.restore()
    })
    s.probes.forEach(([a, b], k) => {
      const [x, y] = pixels(a, b)
      ctx.strokeStyle = 'white'
      ctx.fillStyle = '#0e111a'
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.arc(x, y, 6, 0, 2 * Math.PI)
      ctx.fill()
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(x - 10, y)
      ctx.lineTo(x + 10, y)
      ctx.moveTo(x, y - 10)
      ctx.lineTo(x, y + 10)
      ctx.stroke()
      ctx.font = 'bold 12px Inter'
      ctx.fillStyle = 'white'
      ctx.shadowBlur = 6
      ctx.shadowColor = 'black'
      ctx.fillText('P' + (k + 1), x, y - 19)
      ctx.shadowBlur = 0
    })
    if (note && pointer) {
      ctx.save()
      ctx.font = '12px Plex,monospace'
      const w = ctx.measureText(note).width + 18
      const x = clamp(pointer[0] + 16, 4, width - w - 4)
      const y = clamp(pointer[1] - 38, 4, height - 32)
      ctx.fillStyle = '#0e1725f5'
      ctx.beginPath()
      ctx.roundRect(x, y, w, 26, 6)
      ctx.fill()
      ctx.fillStyle = '#98ffe2'
      ctx.fillText(note, x + w / 2, y + 13)
      ctx.restore()
    }
  }
  function layout() {
    const dpr = Math.min(devicePixelRatio, 2)
    width = overlay.clientWidth
    height = overlay.clientHeight
    if (overlay.width !== Math.round(width * dpr) || overlay.height !== Math.round(height * dpr)) {
      overlay.width = Math.round(width * dpr)
      overlay.height = Math.round(height * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const base = Math.max(width, height) * 1.1
    if (fit) zoom = Math.min(width, height) / base
    size = base * zoom
    cell = size / scene().n
    panX = clamp(panX, -(size + width) * 0.5 + 50, (size + width) * 0.5 - 50)
    panY = clamp(panY, -(size + height) * 0.5 + 50, (size + height) * 0.5 - 50)
    ox = (width - size) / 2 + panX
    oy = (height - size) / 2 + panY
    const canvas = $('#simulation canvas')
    if (canvas) {
      canvas.style.width = canvas.style.height = size + 'px'
      canvas.style.left = ox + 'px'
      canvas.style.top = oy + 'px'
      canvas.style.imageRendering = cell >= 3 ? 'pixelated' : 'auto'
    }
    $('#percent').textContent = Math.round(100 * zoom) + '%'
    redraw()
  }
  function magnify(k: number, x = width / 2, y = height / 2) {
    fit = false
    const next = clamp(zoom * k, 0.12, 12)
    panX = ((panX - x + width / 2) * next) / zoom + x - width / 2
    panY = ((panY - y + height / 2) * next) / zoom + y - height / 2
    zoom = next
    layout()
  }
  function center(full = false, antenna = false) {
    panX = panY = 0
    // A half-wave element in the folded preset spans 30/256 of the domain.
    zoom = antenna ? clamp((3.1 * Math.min(width, height)) / Math.max(width, height), 1, 3) : 1
    fit = full
    layout()
  }
  $('#plus').onclick = () => magnify(1.25)
  $('#minus').onclick = () => magnify(0.8)
  $('#percent').onclick = () => center()
  $('#fit').onclick = () => center(true)
  new ResizeObserver(layout).observe(overlay)
  overlay.onwheel = (e) => {
    e.preventDefault()
    magnify(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY)
  }
  overlay.oncontextmenu = (e) => e.preventDefault()
  function paint(a: Point, b: Point, kind = shape) {
    const s = scene()
    if (s.strokes.length >= 80000) {
      toast('Project stroke limit reached')
      return
    }
    const v: Stroke = [kind === 5 ? 0 : kind, kind === 5 ? 0 : material, radius, ...a, ...b]
    s.strokes.push(v)
    let probes = false
    if (kind === 5) {
      const hit = (p: Point) => {
        const vx = b[0] - a[0],
          vy = b[1] - a[1]
        const k = clamp(((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / (vx * vx + vy * vy || 1), 0, 1)
        return dist(p, [a[0] + k * vx, a[1] + k * vy]) <= Math.max(radius + 0.5, 10 / cell)
      }
      const before = s.feeds.length,
        total = s.probes.length
      s.feeds = s.feeds.filter((f) => !hit([f.x, f.y]))
      s.probes = s.probes.filter((p) => !hit(p))
      probes = total !== s.probes.length
      if (probes || before !== s.feeds.length) refresh()
    }
    send([v], probes)
  }
  function hit(p: Point) {
    return [
      scene().feeds.findIndex((f) => dist(p, pixels(f.x, f.y)) < 14),
      scene().probes.findIndex((v) => dist(p, pixels(...v)) < 11),
    ]
  }
  overlay.onpointerdown = (e) => {
    if (drag) return
    document.body.classList.remove('open')
    overlay.setPointerCapture(e.pointerId)
    const s = scene()
    pointer = [e.offsetX, e.offsetY]
    alt = e.altKey || e.button === 2
    shift = e.shiftKey
    const goal = target(pointer)
    start = prev = goal.p
    anchor = pointer
    if (shape === 6 || e.button === 1 || space) {
      drag = 'pan'
      overlay.style.cursor = 'grabbing'
      return
    }
    if (!inside(pointer)) return
    const [f, p] = hit(pointer)
    if (e.button === 2 || shape === 5) {
      save()
      drag = 'erase'
      paint(start, start, 5)
    } else if (shape === 7 || shape === 1 || shape === 2 || shape === 3) {
      id = goal.id ?? -1
      drag = 'shape'
    } else if (f >= 0) {
      drag = 'feed'
      id = f
    } else if (p >= 0) {
      selectProbe(p)
      drag = 'probe'
      id = p
    } else if (material === 4) {
      if (s.feeds.length === 16) {
        toast('Up to 16 feeds per project')
        return
      }
      save()
      const next = seq(16).find((i) => !s.feeds.some((f) => f.id === i))!
      const x = clamp(start[0], 1, s.n - 2),
        y = clamp(start[1], 1, s.n - 2)
      if (s.feeds.some((f) => f.x === x && f.y === y)) return
      s.feeds.push({ x, y, id: next, amp: 1, axis: 0, phase: 0 })
      refresh()
      send([])
    } else if (material === 5) {
      if (s.probes.length === 8) {
        toast('Up to eight probes per project')
        return
      }
      save()
      s.probes.push(start)
      selectProbe(s.probes.length - 1)
      send([], true)
    } else if (shape === 0) {
      save()
      drag = 'brush'
      paint(start, start)
    } else if (shape === 4) {
      save()
      paint(start, start)
    } else drag = 'shape'
    redraw()
  }
  overlay.onpointermove = (e) => {
    pointer = [e.offsetX, e.offsetY]
    shift = e.shiftKey
    alt = e.altKey
    const p = target(pointer).p,
      s = scene()
    $('#coords').textContent = inside(pointer) ? `x ${p[0]}   y ${p[1]}` : ''
    if (drag === 'pan') {
      panX += pointer[0] - anchor[0]
      panY += pointer[1] - anchor[1]
      anchor = pointer
      layout()
      return
    }
    if (!drag)
      overlay.style.cursor =
        space || shape === 6
          ? 'grab'
          : shape === 0 && hit(pointer).some((i) => i >= 0)
            ? 'move'
            : 'crosshair'
    else if (dist(prev, p) > 0) {
      if (drag === 'brush' || drag === 'erase') paint(prev, p, drag === 'erase' ? 5 : 0)
      if (drag === 'feed' || drag === 'probe') {
        if (anchor === pointer) return
        if (dist(prev, start) === 0 && dist(pointer, anchor) < 3) return
        if (prev === start) save()
        if (drag === 'feed') {
          const x = clamp(p[0], 1, s.n - 2),
            y = clamp(p[1], 1, s.n - 2)
          if (!s.feeds.some((f, i) => i !== id && x === f.x && y === f.y))
            Object.assign(s.feeds[id], { x, y })
        } else s.probes[id] = p
        send([], drag === 'probe')
      }
      prev = p
    }
    redraw()
  }
  overlay.onpointerup = (e) => {
    if (drag === 'shape') {
      pointer = [e.offsetX, e.offsetY]
      alt = e.altKey
      const pair = cad.ends(start, target(pointer).p, e.shiftKey)
      if (shape === 7) {
        if (dist(pointer, anchor) < 3 || !dist(...pair)) {
          if (id >= 0) cad.choose(id)
          else toast('Drag to draw a guide')
        } else cad.add(pair)
      } else if (!cad.valid(pair)) toast('Check the length and keep both ends on the grid.')
      else {
        save()
        paint(...pair)
      }
    }
    if (drag === 'feed' && prev === start) $('#rows').querySelectorAll('button')[id]?.click()
    if (drag === 'probe') selectProbe(id)
    drag = ''
    pointer = undefined
    controls()
  }
  overlay.onpointercancel = () => {
    drag = ''
    pointer = undefined
    controls()
  }
  overlay.onpointerleave = () => {
    if (!drag) {
      pointer = undefined
      $('#coords').textContent = ''
      redraw()
    }
  }
  controls()
  return {
    layout,
    center,
    redraw,
    mat,
    tool,
    deleteGuide: cad.remove,
    resetDraft: cad.reset,
    space: (v: boolean) => {
      space = v
      controls()
    },
    busy: () => !!drag,
  }
}
