import { $, hide, icon, pop, position, toast } from './ui'
import {
  cells,
  compact,
  distance,
  signedDistance,
  normal,
  offset,
  validGuide,
  wavelength,
  cellMM,
  snap,
  describe,
  segment,
  within,
} from './drafting'
import type { Guide, Point, Scene } from './types'

export function drafting(scene: () => Scene, save: (guideOnly?: boolean) => void, redraw: () => void) {
  const line = $<HTMLInputElement>('#length'),
    axis = $<HTMLSelectElement>('#lineAxis'),
    center = $<HTMLInputElement>('#centered')
  const list = $<HTMLSelectElement>('#guideList'),
    space = $<HTMLInputElement>('#offset')
  let visible = true,
    enabled = false,
    grid = true,
    pitch = '20 mm',
    tool = 0,
    selected = -1,
    preview = 0
  let lastGuides: Guide[] | undefined,
    lastCount = -1,
    lastFreq = 0,
    lastN = 0
  const step = () => Math.max(1, Math.min(scene().n / 2, Math.round(cells(pitch, scene())) || 1))
  const drawGuide = () => tool === 7
  function choose(k: number) {
    selected = k
    list.selectedIndex = k
    visible = true
    sync()
    redraw()
  }
  function reset() {
    lastGuides = undefined
    line.value = ''
    axis.selectedIndex = 0
    center.checked = false
    preview = 0
    visible = true
    selected = -1
  }
  function sync() {
    const s = scene()
    const guides = s.guides
    const guide = drawGuide()
    if (lastGuides !== guides || lastCount !== guides.length) {
      if (lastGuides !== guides && guides.length > lastCount) selected = guides.length - 1
      lastGuides = guides
      lastCount = guides.length
      list.replaceChildren(
        ...guides.map((g, k) => {
          const [x, y] = normal(g)
          return new Option('G' + (k + 1) + '  ' + (x === 0 ? '—' : y === 0 ? '│' : '╱'), String(k))
        }),
      )
      if (!guides.length) list.add(new Option('Draw…', ''))
      selected = selected < 0 || selected >= guides.length ? guides.length - 1 : selected
      list.selectedIndex = Math.max(selected, 0)
    }
    const g = guides[selected]
    $('#draft').hidden = tool !== 1 && !guide
    $('#lineOptions').hidden = guide
    $('#guideOptions').hidden = !guide
    $('#copies').hidden = !guide || !g
    $('#measure').hidden = guide && !g
    $('#wavelength').textContent = 'λ = ' + compact(wavelength(s.freq)) + ' mm'
    $('#grid').classList.toggle('on', grid)
    $('#snap').classList.toggle('selected', enabled)
    $('#snap').setAttribute('aria-pressed', String(enabled))
    $('#pitch').textContent = compact(step() * cellMM(s.n)) + ' mm'
    list.disabled = !g
    $<HTMLButtonElement>('#removeGuide').disabled = !g
    $('#showGuides').innerHTML = icon(visible ? 'Eye' : 'EyeOff')
    $('#showGuides').setAttribute('aria-pressed', String(visible))
    const field = guide ? space : line
    const n = cells(field.value, s)
    const free = !guide && !line.value.trim()
    const invalid =
      !free &&
      (!Number.isFinite(n) ||
        Math.abs(n) < (guide ? 1 : 0.5) ||
        (!guide && n < 0) ||
        Math.abs(n) > s.n * Math.SQRT2)
    field.setAttribute('aria-invalid', String(invalid))
    let hint = 'Drag a line or enter mm or λ. Shift locks 45°.'
    if (guide && !g) hint = 'Drag to draw. Shift locks 45°. Click to select.'
    else if (invalid) hint = 'Try 100 mm, λ/2 or lambda * 0.2. One cell = ' + compact(cellMM(s.n)) + ' mm.'
    else if (!free) {
      hint = guide ? 'Copy ± ' + describe(Math.abs(n), s) : 'Target ' + describe(n, s)
    }
    if (g && guide && !invalid) {
      const [x, y] = normal(g)
      const direction = x === 0 ? 'down' : y === 0 ? 'right' : Math.abs(x) > Math.abs(y) ? 'right' : 'down'
      const reverse = direction === 'right' ? 'left' : 'up'
      const plus = n >= 0 ? direction : reverse,
        minus = n >= 0 ? reverse : direction
      $('#offsetPlus').title = 'Copy ' + plus
      $('#offsetMinus').title = 'Copy ' + minus
      hint = '− ' + minus + ' / + ' + plus + ' · ' + compact(Math.abs(n) * cellMM(s.n)) + ' mm'
    }
    $('#draftHint').textContent = hint
    lastFreq = s.freq
    lastN = s.n
  }
  function add(g: Guide) {
    const s = scene()
    if (s.guides.length >= 128) {
      toast('Up to 128 guides per project')
      return
    }
    if (!validGuide(g, s.n)) {
      toast('Guide falls outside the grid')
      return
    }
    const dupe = s.guides.findIndex(
      (v) => Math.abs(signedDistance(v, g[0])) < 1e-5 && Math.abs(signedDistance(v, g[1])) < 1e-5,
    )
    if (dupe >= 0) {
      choose(dupe)
      toast('Selected existing guide G' + (dupe + 1))
      return
    }
    save(true)
    s.guides.push(g)
    preview = 0
    choose(s.guides.length - 1)
  }
  function remove() {
    if (!drawGuide() || selected < 0) return
    save(true)
    scene().guides.splice(selected, 1)
    selected = Math.min(selected, scene().guides.length - 1)
    lastGuides = undefined
    sync()
    redraw()
  }
  function copy(sign: number) {
    const s = scene(),
      g = s.guides[selected]
    if (!g) return
    if (space.getAttribute('aria-invalid') === 'true') {
      space.focus()
      return
    }
    add(offset(g, cells(space.value, s) * sign))
  }
  list.onchange = () => choose(list.selectedIndex)
  $('#showGuides').onclick = () => {
    visible = !visible
    sync()
    redraw()
  }
  $('#removeGuide').onclick = remove
  for (const [id, sign] of [
    ['#offsetMinus', -1],
    ['#offsetPlus', 1],
  ] as const) {
    const b = $(id)
    b.onclick = () => copy(sign)
    b.onpointerenter = () => {
      preview = sign
      redraw()
    }
    b.onpointerleave = () => {
      preview = 0
      redraw()
    }
  }
  for (const input of [line, space]) {
    input.oninput = () => {
      preview = input === space ? 1 : 0
      sync()
      redraw()
    }
    input.onfocus = () => input.select()
    input.onblur = () => {
      preview = 0
      redraw()
    }
    input.onkeydown = (e) => {
      if (e.key === 'Enter') {
        if (input === space) copy(1)
        else input.blur()
      }
      if (e.key === 'Escape') input.blur()
    }
  }
  for (const b of document.querySelectorAll<HTMLButtonElement>('#measure button')) {
    b.onclick = () => {
      const el = drawGuide() ? space : line
      el.value = el.value === b.dataset.value && !drawGuide() ? '' : b.dataset.value!
      sync()
      redraw()
    }
  }
  $('#grid').onclick = () => {
    grid = !grid
    sync()
    redraw()
  }
  $('#snap').onclick = () => {
    enabled = !enabled
    if (enabled) grid = true
    sync()
    redraw()
  }
  $('#pitch').onclick = () => {
    if (
      !pop(
        $('#pitch'),
        `<h3>Grid spacing</h3><form id="pitchForm"><label>Step<input id="spacing" type="text" maxlength="40" autocomplete="off"></label><small>Use mm, cm, inches, cells or λ/4. Spacing rounds to whole cells.</small><label>Snap to grid<input id="enableSnap" type="checkbox"></label><button class="primary">Apply</button></form>`,
        'controls',
      )
    )
      return
    const input = $<HTMLInputElement>('#spacing'),
      check = $<HTMLInputElement>('#enableSnap')
    input.value = pitch
    check.checked = enabled
    input.oninput = () => input.setCustomValidity('')
    $('#pitchForm').onsubmit = (e) => {
      e.preventDefault()
      const size = cells(input.value, scene())
      if (!Number.isFinite(size) || size < 0.5 || size > scene().n / 2) {
        input.setCustomValidity('Enter a spacing from ' + compact(cellMM(scene().n)) + ' mm to 1280 mm.')
        input.reportValidity()
        return
      }
      pitch = input.value
      enabled = check.checked
      grid = true
      sync()
      redraw()
      hide()
    }
    position()
    input.select()
  }
  function target(raw: Point, cell: number, alt: boolean) {
    const bypass = alt || tool === 5 || tool === 6
    return snap(
      raw,
      scene().n,
      !bypass && enabled ? step() : 0,
      !bypass && visible ? scene().guides : [],
      Math.max(0.51, 8 / cell),
    )
  }
  function ends(a: Point, b: Point, shift: boolean) {
    if (tool !== 1 && !drawGuide()) return [a, b] as Guide
    return segment(
      a,
      b,
      drawGuide() ? 0 : axis.selectedIndex,
      shift,
      drawGuide() ? 0 : cells(line.value, scene()),
      !drawGuide() && center.checked,
    )
  }
  function valid(g: Guide) {
    return (
      (tool !== 1 || line.getAttribute('aria-invalid') !== 'true') && g.every((p) => within(p, scene().n))
    )
  }
  function draw(
    ctx: CanvasRenderingContext2D,
    pixels: (x: number, y: number) => Point,
    cell: number,
    width: number,
    height: number,
    drag?: Guide,
  ) {
    const s = scene()
    if (lastGuides !== s.guides || lastCount !== s.guides.length || lastFreq !== s.freq || lastN !== s.n)
      sync()
    if (!visible && !drag) return
    ctx.save()
    function guide(g: Guide, active: boolean, ghost = false, id = -1) {
      const [nx, ny] = normal(g)
      const [x, y] = pixels(...g[0])
      const span = cell * s.n * 6
      ctx.beginPath()
      ctx.moveTo(x - ny * span, y + nx * span)
      ctx.lineTo(x + ny * span, y - nx * span)
      ctx.lineWidth = active ? 1.6 : 1
      ctx.setLineDash(ghost ? [3, 4] : [7, 6])
      ctx.strokeStyle = ghost ? '#fbdf90' : active ? '#66f7cc' : drawGuide() ? '#b3cafdba' : '#c8dcff70'
      ctx.stroke()
      ctx.setLineDash([])
      if (active) {
        ctx.fillStyle = ctx.strokeStyle
        for (const p of g) {
          const [a, b] = pixels(...p)
          ctx.fillRect(a - 2.5, b - 2.5, 5, 5)
        }
      }
      if (drawGuide() && id >= 0) {
        const vertical = Math.abs(nx) > Math.abs(ny)
        const [right, bottom] = pixels(s.n - 1, s.n - 1)
        const edgeY = Math.min(bottom - 14, height - 100),
          edgeX = Math.min(right - 22, width - 32)
        const a = vertical ? x - ((edgeY - y) * ny) / nx : edgeX
        const b = vertical ? edgeY : y - ((edgeX - x) * nx) / ny
        ctx.fillStyle = active ? '#77edcf' : '#273955'
        ctx.beginPath()
        ctx.roundRect(a - 14, b - 9, 28, 18, 4)
        ctx.fill()
        ctx.font = '11px Plex, monospace'
        ctx.fillStyle = active ? '#0b2421' : '#d7e6fb'
        ctx.textBaseline = 'middle'
        ctx.textAlign = 'center'
        ctx.fillText('G' + (id + 1), a, b)
      }
    }
    if (visible) {
      s.guides.forEach((g, k) => {
        if (!drawGuide() || k !== selected) guide(g, false, false, k)
      })
      if (drawGuide() && s.guides[selected]) guide(s.guides[selected], true, false, selected)
    }
    if (drawGuide() && preview && s.guides[selected] && space.getAttribute('aria-invalid') !== 'true')
      guide(offset(s.guides[selected], preview * cells(space.value, s)), true, true)
    if (drag && distance(...drag) > 0) guide(drag, true)
    ctx.restore()
  }
  return {
    reset,
    draw,
    target,
    ends,
    valid,
    remove,
    add,
    choose,
    grid: () => grid,
    step: () => step(),
    enabled: () => enabled,
    setTool(k: number) {
      if (k === 7 && tool !== 7) visible = true
      tool = k
      sync()
    },
  }
}
