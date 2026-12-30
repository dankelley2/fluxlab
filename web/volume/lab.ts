import { $, dialog, icon, modal, setup, slider } from '../ui'
import { letter } from '../project'
import { feedList } from './feeds'
import {
  decodeProject,
  eraseWire,
  maxFeeds,
  placeFeed,
  clamp,
  mesh,
  meshSizes,
  names,
  physical,
  pitch,
  planes,
  preset3,
  type Design,
  type Run,
  type Slice,
  type Vec,
} from './model'
import { draw, projection, volumeView, type Camera, type XY } from './scene'

setup()
const canvas = $<HTMLCanvasElement>('#plot3'),
  bitmap = document.createElement('canvas')
const bitmapCtx = bitmap.getContext('2d')!
const input = (s: string) => $<HTMLInputElement>('#' + s)
const select = (s: string) => $<HTMLSelectElement>('#' + s)
const text = (s: string, t: string) => ($('#' + s).textContent = t)
const btn = (s: string) => $<HTMLButtonElement>('#' + s)
const fmt = (mm: number) => Number(mm.toFixed(2)) + ' mm'
select('resolution').replaceChildren(
  ...meshSizes.map((n) => new Option(n + '³ · ' + fmt(pitch(n)), String(n))),
)
select('resolution').title =
  '256³ needs 640 MiB for fields and materials. 512³ needs 5 GiB plus working memory.'
const cam: Camera = {
  normal: 2,
  layer: 48,
  yaw: -0.47,
  tilt: 0.79,
  zoom: 1.12,
  face: false,
  grid: true,
  pan: [0, 0],
}
const initial = location.hash === '#array' ? 5 : 1
let project = preset3(initial),
  parts = mesh(project),
  selected = 0,
  moving: number | undefined,
  tool = 0,
  volume = false,
  alternateGrid = false,
  playing = true,
  fixedFraction = 0
let epoch = 0,
  needsFrame = true,
  dirty = true,
  hasImage = false
let preview: Vec[] | null = null,
  highlight = -1
let drag: {
  pointer: number
  start: Vec
  mouse: XY
  orbit: boolean
  yaw: number
  tilt: number
  pan?: XY
} | null = null
const undo: Design[] = [],
  redo: Design[] = []
let noteTimer = 0
function notify(msg: unknown) {
  const el = $('#notice')
  el.textContent = msg instanceof Error ? msg.message : String(msg)
  el.hidden = false
  clearTimeout(noteTimer)
  noteTimer = window.setTimeout(() => (el.hidden = true), 3400)
}
function invalidate() {
  hasImage = false
  dirty = needsFrame = true
}
function render() {
  draw(canvas, {
    cam,
    n: project.n,
    parts,
    selected,
    volume,
    slice: hasImage && select('field').selectedIndex !== 8 ? bitmap : null,
    preview,
    highlight,
  })
  dirty = false
}
new ResizeObserver(() => (dirty = true)).observe(canvas)
function projectionNow() {
  return projection(project.n, cam, canvas.clientWidth, canvas.clientHeight)
}
const wavelength = () => 299792.458 / project.mhz
function chooseFeed(id: number, reveal = false) {
  selected = id
  for (const el of document.querySelectorAll<HTMLElement>('#feedList [data-feed]')) {
    const active = Number(el.dataset.feed) === id
    el.classList.toggle('active', active)
    if (active && reveal) el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  btn('goFeed').textContent = id >= 0 ? 'At feed ' + letter(id) : 'At feed'
  dirty = true
}
function feedsUI() {
  const feeds = project.feeds
  btn('addFeed').disabled = feeds.length >= maxFeeds
  btn('goFeed').disabled = !feeds.length
  text(
    'feedInfo',
    feeds.length ? `${fmt(pitch(project.n))} gap · Shared frequency` : 'Choose Feed and click a wire',
  )
  feedList($('#feedList'), feeds, parts, {
    select(id) {
      if (moving !== undefined) setTool(0)
      chooseFeed(id)
      centerOnFeed()
    },
    remove(id) {
      apply({ ...project, feeds: project.feeds.filter((f) => f.id !== id) })
    },
    move(id) {
      chooseFeed(id)
      setTool(2, id)
    },
    tune(id, key, value, first) {
      if (moving !== undefined) setTool(2)
      if (first) remember()
      project = { ...project, feeds: project.feeds.map((f) => (f.id === id ? { ...f, [key]: value } : f)) }
      chooseFeed(id)
    },
  })
  chooseFeed(feeds.some((f) => f.id === selected) ? selected : (feeds[0]?.id ?? -1))
}
function freqUI() {
  input('mhz').value = String(project.mhz)
  slider(input('mhz'))
  text('freqText', project.mhz + ' MHz')
  text('lambda', fmt(wavelength()))
  if (fixedFraction) input('length').value = String(+(wavelength() / fixedFraction).toFixed(2))
  dimension()
}
function dimension() {
  const d = pitch(project.n),
    length = +input('length').value
  text(
    'snapInfo',
    length > 0
      ? 'Snapped length · ' + fmt(d * Math.max(1, Math.round(length / d)))
      : 'Grid snap · ' + fmt(d) + ' per cell',
  )
}
function playUI() {
  btn('play').innerHTML = icon(playing ? 'Pause' : 'Play') + (playing ? 'Pause' : 'Play')
}
function cameraUI() {
  btn('space').classList.toggle('selected', !cam.face)
  btn('face').classList.toggle('selected', cam.face)
  btn('showGrid').classList.toggle('selected', cam.grid)
  text('scale3', Math.round(cam.zoom * 100) + '%')
  if (volume) needsFrame = true
  dirty = true
}
function setPlane(normal: number, layer: number) {
  cam.normal = normal
  cam.layer = clamp(layer, 0, project.n - 1)
  highlight = -1
  preview = null
  drag = null
  const field = input('layer')
  field.min = '0'
  field.max = String(project.n - 1)
  field.value = String(cam.layer)
  slider(field)
  text('depth', fmt((cam.layer - project.n / 2) * pitch(project.n)))
  text('layerAxis', 'XYZ'[normal] + ' layer')
  document.querySelectorAll<HTMLButtonElement>('[data-plane]').forEach((b) => {
    const active = Number(b.dataset.plane) === normal
    b.classList.toggle('selected', active)
    b.setAttribute('aria-pressed', String(active))
  })
  btn('lower').disabled = cam.layer === 0
  btn('higher').disabled = cam.layer === project.n - 1
  viewUI()
}
function setTool(which: number, moveId?: number) {
  tool = which
  moving = moveId
  if (tool === 1 && volume) {
    cam.grid = true
    cameraUI()
  }
  drag = null
  preview = null
  highlight = -1
  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b, i) => {
    b.classList.toggle('selected', which === i)
    b.setAttribute('aria-pressed', String(which === i))
  })
  text(
    'hint',
    [
      'Drag to orbit · Scroll to zoom · Shift-drag to pan',
      'Drag along a grid axis · Switch planes to build in depth',
      moving === undefined
        ? 'Click a wire to add a feed · Click a marker to select it'
        : `Move feed ${letter(moving)} · Click a wire or press Esc to cancel`,
      'Click a wire to remove its entire segment',
    ][which],
  )
  canvas.style.cursor = which === 0 ? 'grab' : 'crosshair'
  dirty = true
}
function controls() {
  const n = project.n,
    d = pitch(n)
  select('resolution').value = String(n)
  $('#memory3').hidden = n < 256
  text('memory3', n === 512 ? '5 GiB mesh + working memory · Slow' : '640 MiB mesh · Higher compute load')
  const width = select('width'),
    wi = Math.max(0, width.selectedIndex)
  const choices = Array.from({ length: Math.floor((60 / d + 1) / 2) }, (_, i) => 2 * i + 1)
  width.replaceChildren(...choices.map((x) => new Option(fmt(d * x) + ' · ' + x + ' vx', String(x * d))))
  width.selectedIndex = Math.min(wi, choices.length - 1)
  btn('undo').disabled = !undo.length
  btn('redo').disabled = !redo.length
  text('size3', n + '³ · ' + (n ** 3).toLocaleString() + ' cells')
  feedsUI()
  freqUI()
  cameraUI()
  playUI()
}
function centerOnFeed(normal = cam.normal) {
  const feed = project.feeds.find((f) => f.id === selected) ?? project.feeds[0]
  const src = feed && parts[feed.wire]
  setPlane(
    normal,
    src
      ? src.axis === normal
        ? src.gaps.find((g) => g.id === feed.id)!.cell
        : src.a[normal]
      : project.n / 2,
  )
}
function remember() {
  undo.push(project)
  if (undo.length > 60) undo.shift()
  redo.length = 0
  btn('undo').disabled = false
  btn('redo').disabled = true
}
function apply(next: Design, history = true, center = false) {
  let cooked
  try {
    cooked = mesh(next)
  } catch (e) {
    notify(e)
    select('resolution').value = String(project.n)
    return false
  }
  const old = project
  if (history) remember()
  if (moving !== undefined) setTool(2)
  project = next
  parts = cooked
  // Undoing slider edits can reuse the existing fields and oscillator.
  if (
    !history &&
    old.rods === next.rods &&
    old.n === next.n &&
    old.feeds.length === next.feeds.length &&
    old.feeds.every((f, i) => {
      const other = next.feeds[i]
      return f.id === other.id && f.wire === other.wire && f.at === other.at
    })
  ) {
    controls()
    return true
  }
  epoch++
  text('elapsed', '0 ns')
  lastJoint = null
  invalidate()
  if (old.n !== next.n) {
    cam.layer = Math.round((cam.layer * next.n) / old.n)
    forced = false
    restart()
  }
  if (center) {
    cam.zoom = 1.12
    cam.face = false
    cam.yaw = -0.47
    cam.tilt = 0.79
    cam.pan = [0, 0]
    selected = next.feeds[0]?.id ?? -1
    const src = parts.find((p) => p.gaps.length)
    const normal = src?.axis === 2 ? 1 : next.rods.some((r) => r.a[2] !== r.b[2]) ? 0 : 2
    centerOnFeed(normal)
    setTool(parts.length ? 0 : 1)
  } else setPlane(cam.normal, cam.layer)
  select('preset').value = 'custom'
  controls()
  return true
}
function restore(from: Design[], to: Design[]) {
  if (!from.length) return
  to.push(project)
  apply(from.pop()!, false)
}
const preset = select('preset')
preset.replaceChildren(...names.map((s, i) => new Option(s, String(i))), new Option('Custom', 'custom'))
preset.lastElementChild!.setAttribute('disabled', '')
preset.value = String(initial)
preset.onchange = () => {
  const id = +preset.value
  apply(preset3(id, project.n), true, true)
  preset.value = String(id)
  playing = true
  playUI()
}
btn('undo').onclick = () => restore(undo, redo)
btn('redo').onclick = () => restore(redo, undo)
btn('reset').onclick = () => {
  epoch++
  invalidate()
  notify('Fields cleared · geometry preserved')
}
btn('play').onclick = () => {
  playing = !playing
  playUI()
}
btn('step').onclick = () => {
  playing = false
  single++
  playUI()
}
btn('lower').onclick = () => setPlane(cam.normal, cam.layer - 1)
btn('higher').onclick = () => setPlane(cam.normal, cam.layer + 1)
btn('center').onclick = () => setPlane(cam.normal, project.n / 2)
btn('goFeed').onclick = () => centerOnFeed()
btn('addFeed').onclick = () => setTool(2)
input('layer').oninput = () => setPlane(cam.normal, +input('layer').value)
document.querySelectorAll<HTMLButtonElement>('[data-plane]').forEach(
  (b) =>
    (b.onclick = () => {
      const axis = +b.dataset.plane!
      const p = preview?.at(-1)
      if (p) setPlane(axis, p[axis])
      else if (lastJoint) setPlane(axis, lastJoint[axis])
      else centerOnFeed(axis)
    }),
)
document
  .querySelectorAll<HTMLButtonElement>('[data-tool]')
  .forEach((b, i) => (b.onclick = () => setTool(i)))
document.querySelectorAll<HTMLButtonElement>('#lengths button').forEach(
  (b, i) =>
    (b.onclick = () => {
      fixedFraction = [0, 4, 2][i]
      input('length').value = ''
      freqUI()
      setTool(1)
    }),
)
input('length').oninput = () => {
  fixedFraction = 0
  dimension()
  setTool(1)
}
input('mhz').oninput = () => {
  project = { ...project, mhz: +input('mhz').value }
  freqUI()
}
select('width').onchange = () => setTool(1)
select('resolution').onchange = () => {
  if (apply({ ...project, n: +select('resolution').value }))
    notify(`${project.n}³ · ${fmt(pitch(project.n))} per cell · Wire widths snap to odd cell counts`)
}
select('engine').onchange = () => {
  forced = false
  restart()
}
function autoMode() {
  return project.feeds.some((f) => parts[f.wire].axis === cam.normal) ? 1 : 5 + cam.normal
}
function fieldMode() {
  const i = select('field').selectedIndex
  return i === 9 ? autoMode() : i
}
function viewUI() {
  const mode = fieldMode()
  const field = select('field')
  field.options[9].text = 'Auto · ' + (autoMode() === 1 ? 'H RMS' : field.options[autoMode()].text)
  $('#ramp').classList.toggle('rms', mode < 2)
  $('#ramp').hidden = $('#sensitivity').hidden = mode === 8
  $('#density').hidden = !volume || mode === 8
  slider(input('gain'))
  invalidate()
}
function displayVolume(enabled: boolean) {
  if (volume === enabled) return
  volume = enabled
  ;[cam.grid, alternateGrid] = [alternateGrid, cam.grid]
  if (volume && tool === 1) cam.grid = true
  for (const id of ['slice', 'volume']) {
    const active = (id === 'volume') === volume
    btn(id).classList.toggle('selected', active)
    btn(id).setAttribute('aria-pressed', String(active))
  }
  cameraUI()
  viewUI()
}
btn('slice').onclick = () => displayVolume(false)
btn('volume').onclick = () => displayVolume(true)
input('opacity').oninput = () => {
  slider(input('opacity'))
  text('alphaText', input('opacity').value + '%')
  needsFrame = true
}
slider(input('opacity'))
select('field').onchange = viewUI
input('gain').oninput = () => {
  slider(input('gain'))
  needsFrame = true
}
function zoom(x: number) {
  cam.zoom = clamp(x, 0.55, Math.max(7, project.n / 24))
  cameraUI()
}
btn('minus').onclick = () => zoom(cam.zoom / 1.25)
btn('plus').onclick = () => zoom(cam.zoom * 1.25)
btn('scale3').onclick = () => {
  cam.pan = [0, 0]
  zoom(1)
}
btn('face').onclick = () => {
  cam.face = true
  cameraUI()
}
btn('space').onclick = () => {
  cam.face = false
  cameraUI()
}
btn('showGrid').onclick = () => {
  cam.grid = !cam.grid
  cameraUI()
}
canvas.onwheel = (e) => {
  e.preventDefault()
  zoom(cam.zoom * Math.exp(-e.deltaY * 0.0012))
}
canvas.oncontextmenu = (e) => e.preventDefault()
let lastJoint: Vec | null = null
const pos = (e: PointerEvent): XY => [e.offsetX, e.offsetY]
function target(start: Vec, mouse: Vec) {
  const [i, j] = planes[cam.normal]
  const ax = Math.abs(mouse[i] - start[i]) >= Math.abs(mouse[j] - start[j]) ? i : j
  const len = +input('length').value
  const end: Vec = [...start]
  const delta = mouse[ax] - start[ax]
  end[ax] += len > 0 ? Math.sign(delta) * Math.max(1, Math.round(len / pitch(project.n))) : delta
  return end
}
function coords(p: Vec) {
  const mm = physical(p, project.n)
  text('coords3', mm.map((x, k) => 'XYZ'[k] + ' ' + x).join(' · ') + ' mm')
}
canvas.onpointerdown = (e) => {
  if (drag) return
  const projection = projectionNow(),
    mouse = pos(e),
    start = projection.pick(mouse)
  const pan = e.shiftKey || e.button === 1
  const orbit = pan || tool === 0 || e.button !== 0 || e.altKey
  if (!orbit && (tool === 2 || tool === 3)) {
    if (tool === 2 && moving === undefined) {
      // Hit the whole screen-space badge, even when a cell is only a few pixels.
      let closest = 10,
        marker = -1
      for (const part of parts)
        for (const gap of part.gaps) {
          const p: Vec = [...part.a]
          p[part.axis] = gap.cell
          const [x, y] = projection.screen(p)
          const distance = Math.hypot(mouse[0] - x, mouse[1] - y)
          if (distance < closest) {
            closest = distance
            marker = gap.id
          }
        }
      if (marker >= 0) {
        chooseFeed(marker, true)
        centerOnFeed()
        return
      }
    }
    const hit = projection.nearest(mouse, parts)
    if (!hit) {
      notify('Click directly on a wire.')
      return
    }
    const { wire, p } = hit
    if (tool === 2) {
      const part = parts[wire],
        k = part.axis
      const existing = part.gaps.find((g) => g.cell === p[k])
      if (existing && moving === undefined) {
        chooseFeed(existing.id, true)
        centerOnFeed()
        return
      }
      try {
        const next = placeFeed(project, wire, physical(p, project.n)[k], moving)
        const id = moving ?? next.feeds.at(-1)!.id
        if (apply(next)) {
          chooseFeed(id, true)
          centerOnFeed()
        }
      } catch (e) {
        notify(e)
      }
    } else {
      apply(eraseWire(project, wire))
    }
    return
  }
  canvas.setPointerCapture(e.pointerId)
  drag = {
    pointer: e.pointerId,
    start,
    mouse,
    orbit,
    yaw: cam.yaw,
    tilt: cam.tilt,
    pan: pan ? [...cam.pan] : undefined,
  }
  if (orbit) canvas.style.cursor = 'grabbing'
  else {
    preview = [start]
    coords(start)
    dirty = true
  }
}
canvas.onpointermove = (e) => {
  if (drag && e.pointerId !== drag.pointer) return
  const mouse = pos(e)
  if (drag?.pan) {
    cam.pan = [drag.pan[0] + mouse[0] - drag.mouse[0], drag.pan[1] + mouse[1] - drag.mouse[1]]
    dirty = true
    return
  }
  if (drag?.orbit) {
    if (cam.face) {
      cam.face = false
      drag.yaw = 0
      drag.tilt = 1.54
    }
    cam.yaw = drag.yaw + (mouse[0] - drag.mouse[0]) * 0.008
    cam.tilt = clamp(drag.tilt + (mouse[1] - drag.mouse[1]) * 0.007, 0.14, 1.55)
    cameraUI()
    return
  }
  const projection = projectionNow()
  const p = projection.pick(mouse)
  const hit = projection.nearest(mouse, parts)
  highlight = tool === 2 || tool === 3 ? (hit?.wire ?? -1) : -1
  if (tool === 1) {
    preview = drag ? [drag.start, target(drag.start, p)] : [p]
    coords(preview.at(-1)!)
  } else if (hit) {
    const s = parts[hit.wire]
    text(
      'coords3',
      'XYZ'[s.axis] +
        ' · ' +
        fmt((s.b[s.axis] - s.a[s.axis]) * pitch(project.n)) +
        ' × ' +
        fmt((2 * s.r + 1) * pitch(project.n)),
    )
  } else coords(p)
  dirty = true
}
function release() {
  drag = null
  preview = null
  highlight = -1
  dirty = true
  canvas.style.cursor = tool === 0 ? 'grab' : 'crosshair'
}
canvas.onpointercancel = release
canvas.onlostpointercapture = release
canvas.onpointerleave = () => {
  if (!drag) {
    release()
    text('coords3', '')
  }
}
canvas.onpointerup = (e) => {
  if (!drag || drag.pointer !== e.pointerId) return
  if (!drag.orbit) {
    const a = drag.start,
      b = target(a, projectionNow().pick(pos(e)))
    if (a.some((v, k) => v !== b[k])) {
      const rod = { a: physical(a, project.n), b: physical(b, project.n), width: +select('width').value }
      if (apply({ ...project, rods: [...project.rods, rod] })) lastJoint = b
    } else notify('Drag from the start to the end of the wire.')
  }
  release()
}
btn('save').onclick = () => {
  const a = document.createElement('a')
  a.download = 'Fluxlab-3D.json'
  a.href = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}
btn('open').onclick = () => input('upload').click()
input('upload').onchange = async () => {
  const file = input('upload').files?.[0]
  input('upload').value = ''
  if (!file) return
  try {
    if (file.size > 200000) throw Error('This file is too large for a 3D wire project.')
    const next = decodeProject(await file.text())
    if (apply(next, true, true)) notify('3D project loaded')
  } catch (e) {
    notify(e)
  }
}
btn('help').onclick = () =>
  dialog(
    '3D antenna lab',
    `
 <h3>Build a dipole</h3><p>Choose Blank, XY and Face plane. Select Wire, then λ/2. Drag up from about 72 mm below the center at 1 GHz. Choose Feed and click the middle. A single cell opens across the rod and drives the electric field along it. Choose 3D to orbit.</p>
 <h3>Drive several elements</h3><p>Use Feed to add up to 16 sources. Click another wire or leave at least one metal cell between gaps on the same wire. Click a letter to jump to that feed’s layer. Use the arrow beside a feed and click a wire to move it. The × removes just that source and fills its gap with metal.</p>
 <p>Each feed shares the frequency above. Amp scales the electric field across that gap from 0× to 2×. Phase shifts its sine wave by 0–360°. Both sliders act on the next simulation step and preserve the running oscillator. The arrow keys give fine control. At 0× the source holds the gap field at zero while waves already in flight continue to travel. Sensitivity and opacity only change the display.</p>
 <p>Try Phased array. Set all four phases to 0°, then step them by 45° across the array. Reduce A and D to 0.50× to compare the field when the outer elements are driven more weakly.</p>
 <h3>Build in depth</h3><p>After drawing, switch planes to continue at the last endpoint. On XZ or YZ, drag vertically for a Z wire. The slider moves the cutting plane. The dashed box marks the useful area inside the damping layer. Scroll to zoom. Right-drag to orbit in any tool.</p>
 <p>Shift-drag to pan and click the zoom percentage to recenter. Hover over a rod in Orbit for its snapped centerline length and width. Erase removes a segment. Changes to the geometry or mesh restart the fields. Saving preserves dimensions in millimeters. Changing the mesh snaps the original dimensions to cells again.</p>
 <h3>Choose a mesh</h3><p>All meshes span 768 mm. At 256³ each cell is 3 mm. At 512³ it is 1.5 mm. Refining the grid restarts the fields and snaps the stored dimensions to the finer grid. Doubling the side requires eight times as many cells and twice as many steps per simulated nanosecond.</p>
 <p>Fields and materials need 640 MiB at 256³ or 5 GiB at 512³, plus working memory. WebGPU is preferred. The 512³ CPU fallback needs about 6 GiB of RAM and can take seconds per step. If memory is limited, choose a smaller mesh. You can still save your geometry when computation stops.</p>
 <h3>Explore the wave</h3><p>Slice shows one plane. Volume blends the whole cube from front to back. Choose XY and Face plane to look through every Z layer. Pause and orbit to inspect a single instant. The layer slider still sets the drawing surface. The grid button shows it in the volume.</p>
 <p>Blue and red show opposite signs. Choose Electric or Magnetic RMS for time-averaged strength. Auto shows the magnetic component normal to the drawing plane, or magnetic RMS when the feed points through it. Raise sensitivity to see weaker fields. Lower opacity to see farther into the cube. Transparency is a display setting. The wires stay visible as an overlay.</p>
 <h3>What is simulated?</h3><p>Six-component Yee FDTD in a 768 mm air cube. Δt = 0.5 Δ/c. Metal is perfect and square in cross-section. Widths round to an odd number of cells. Each source imposes an axial field proportional to Aᵢ sin(θ + φᵢ) across its gap, along positive X, Y or Z. The outer eighth of each face uses graded damping that can reflect.</p>
 <p>RMS combines the three staggered components with exponential averaging over about 1.35 cycles. Signed fields show one component of E or impedance-scaled H. The slice is a local field measurement. Check designs on finer grids. There is no round-wire correction, ohmic loss, cable model, feed impedance, SWR or calibrated gain.</p>`,
  )
document.addEventListener('keydown', (e) => {
  if (modal.open || (e.target as Element).matches('input,select')) return
  const k = e.key.toLowerCase()
  if ((e.ctrlKey || e.metaKey) && k === 'z') {
    e.preventDefault()
    btn(e.shiftKey ? 'redo' : 'undo').click()
    return
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (k === ' ' || k === '.' || k === 'r' || k === '?') {
    e.preventDefault()
    if (!e.repeat) btn(k === ' ' ? 'play' : k === '.' ? 'step' : k === 'r' ? 'reset' : 'help').click()
  }
  if (k === 'escape') setTool(0)
})

// Backpressure keeps at most one worker request and one returned image alive.
let worker: Worker,
  forced = false,
  busy = false,
  single = 0,
  credit = 0,
  unit = 1,
  last = 0,
  then = 0,
  frames = 0,
  steps = 0
let recycle: ArrayBuffer | undefined
const view = (): Slice => ({
  normal: cam.normal,
  layer: cam.layer,
  mode: Math.min(7, fieldMode()),
  gain: +input('gain').value,
  volume: volume && fieldMode() !== 8 ? volumeView(cam, project.n, +input('opacity').value) : undefined,
})
function restart() {
  worker?.terminate()
  busy = false
  credit = 0
  unit = project.n >= 256 ? 13 : 1
  single = 0
  frames = steps = 0
  then = performance.now()
  invalidate()
  const cpu = forced || select('engine').selectedIndex === 1
  worker = new Worker((globalThis as { fluxWorker?: string }).fluxWorker!)
  text('backend3', project.n >= 256 ? `Preparing ${project.n}³…` : 'Starting…')
  text('elapsed', '0 ns')
  text('pace', '')
  const current = worker
  function fail(msg: string) {
    if (current !== worker) return
    if (!cpu) {
      forced = true
      notify('WebGPU unavailable. Retrying on CPU.')
      restart()
    } else {
      worker.terminate()
      busy = true
      text('backend3', 'Stopped')
      notify(
        project.n >= 256
          ? 'Unable to run this mesh. Choose a smaller size. Your design is still available.'
          : msg,
      )
    }
  }
  worker.onerror = (e) => fail(e.message)
  worker.onmessage = ({ data }) => {
    if (current !== worker) return
    if (data.status) {
      text('backend3', data.status)
      return
    }
    busy = false
    if (data.error) {
      fail(data.error)
      return
    }
    recycle = data.rgba.buffer
    if (data.epoch !== epoch) return
    if (data.count) unit = 0.8 * unit + 0.2 * Math.max(0.1, data.ms / data.count)
    text('backend3', data.backend)
    text('elapsed', data.time.toFixed(2) + ' ns')
    if (
      fieldMode() === data.slice.mode &&
      cam.normal === data.slice.normal &&
      volume === !!data.slice.volume &&
      (volume || cam.layer === data.slice.layer)
    ) {
      if (bitmap.width !== data.size) bitmap.width = bitmap.height = data.size
      bitmapCtx.putImageData(new ImageData(data.rgba, data.size, data.size), 0, 0)
      hasImage = true
      dirty = true
    }
    steps += data.count
    frames++
  }
}
const formatRate = (rate: number) => (rate > 0 && rate < 1 ? rate.toFixed(2) : Math.round(rate))
function loop(now: number) {
  const dt = Math.min(60, now - last)
  last = now
  if (playing && project.feeds.length)
    credit = Math.min(12, credit + (dt * Number(select('speed').value)) / 1000)
  else credit = 0
  // A single large CPU step can take longer than the reporting interval.
  if (now - then >= 650 && (frames > 0 || !busy)) {
    const rate = (steps * 1000) / (now - then)
    text(
      'pace',
      formatRate((frames * 1000) / (now - then)) +
        ' fps · ' +
        formatRate(rate) +
        ' steps/s · ' +
        ((rate * project.n ** 3) / 1e6).toFixed(1) +
        ' Mcells/s',
    )
    frames = steps = 0
    then = now
  }
  if (!busy && (needsFrame || single > 0 || credit >= 1)) {
    const maxBatch = project.n === 512 ? 1 : project.n === 256 ? 4 : 12
    const count = single > 0 ? 1 : Math.min(Math.floor(credit), clamp(Math.floor(13 / unit), 1, maxBatch))
    if (single > 0) single--
    else credit -= count
    const run: Run = {
      n: project.n,
      mhz: project.mhz,
      feeds: project.feeds,
      mesh: parts,
      slice: view(),
      cpu: forced || select('engine').selectedIndex === 1,
      epoch,
    }
    worker.postMessage({ run, count, recycle }, recycle ? [recycle] : [])
    busy = true
    needsFrame = false
    recycle = undefined
  }
  if (dirty) render()
  requestAnimationFrame(loop)
}
setTool(0)
centerOnFeed()
viewUI()
if (location.hash === '#volume' || location.hash === '#array') displayVolume(true)
controls()
restart()
requestAnimationFrame(loop)
