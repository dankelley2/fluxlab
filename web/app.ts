import { Scene, Stroke, Metrics, View } from './types'
import { preset, presets, ring, resize, parseProject, sizes, letter } from './project'
import { showHelp } from './help'
import { oscillator, sweep } from './oscillator'
import { editor } from './editor'
import { plot, analysis } from './analysis'
import {
  $,
  button,
  choices,
  dialog,
  hide,
  icon,
  menu,
  modal,
  pop,
  position,
  setup,
  slider,
  toast,
} from './ui'
setup()
let scene = preset(0, 512),
  speed = 1,
  playing = true,
  cpu = false,
  active = -1
let worker: Worker
const view: View = { c: 0, mode: 0, gain: 20, log: 0, wire: 1, dim: 0, ring: ring(scene) }
const components = ['Hz', 'Ex', 'Ey'],
  modes = ['Field', 'Strength', 'Phase', 'Radiation']
const workerURL = (globalThis as { fluxWorker?: string }).fluxWorker ?? './worker.js'
type Snapshot = { scene: Scene; guideOnly: boolean }
const undo: Snapshot[] = [],
  redo: Snapshot[] = []
const send = (m: object) => worker.postMessage(m)
const text = (s: string, v: string) => {
  $(s).lastChild!.textContent = v
}
function boot(warm = false) {
  worker?.terminate()
  const el = document.createElement('canvas')
  el.width = el.height = scene.n
  $('#simulation').replaceChildren(el)
  ed.layout()
  const canvas = el.transferControlToOffscreen()
  worker = new Worker(workerURL)
  worker.onerror = (e) => {
    toast('Simulation failed to start. ' + e.message)
    console.error(e)
  }
  worker.onmessage = ({ data: m }: { data: Metrics & { ready?: string; fallback?: string } }) => {
    if (m.fallback && !cpu) {
      cpu = true
      console.warn(m.fallback)
      boot(true)
      toast('WebGPU unavailable. Using WASM SIMD.')
      return
    }
    if (m.error || m.warning) {
      toast(m.error || m.warning!)
      return
    }
    if (m.ready) {
      $('#backend span').textContent = m.ready
    } else {
      text('#fps', Math.round(m.fps) + ' FPS')
      text('#sps', Math.round(m.sps) + ' steps/s')
      const rate = m.sps * scene.n ** 2
      text(
        '#cps',
        rate >= 1e9 ? (rate / 1e9).toFixed(2) + ' Gcells/s' : (rate / 1e6).toFixed(1) + ' Mcells/s',
      )
      if (view.mode === 3 && m.polar) plot(m.polar, scene.n)
      else if (m.trace) plot(m.trace, scene.n)
    }
    text('#time', m.simTime.toFixed(2) + ' ns')
    sweep(m.phase)
  }
  worker.postMessage({ kind: 'init', canvas, scene, view, active, cpu, warm, speed: playing ? speed : 0 }, [
    canvas,
  ])
}
document.addEventListener('visibilitychange', () => send({ kind: 'visibility', hidden: document.hidden }))
function historyState() {
  $<HTMLButtonElement>('#undo').disabled = !undo.length
  $<HTMLButtonElement>('#redo').disabled = !redo.length
}
function save(guideOnly = false) {
  undo.push({ scene: structuredClone(scene), guideOnly })
  if (undo.length > 50) undo.shift()
  redo.length = 0
  historyState()
}
function edit(lines?: Stroke[], probes = false) {
  view.ring = ring(scene)
  send({
    kind: 'edit',
    scene: { ...scene, strokes: lines ? [] : scene.strokes, guides: [] },
    lines,
    probes,
    ring: view.ring,
    active,
  })
  ed.redraw()
}
function refresh() {
  if (active >= scene.probes.length) active = scene.probes.length - 1
  oscillator(
    scene,
    () => save(),
    (k) => {
      const f = scene.feeds[k]
      send({ kind: 'tune', k, phase: f.phase, amp: f.amp })
    },
    () => edit([]),
    (k) => {
      scene.feeds.splice(k, 1)
      refresh()
      edit([])
    },
    () => {
      send({ kind: 'frequency', value: scene.freq })
      ed.redraw()
    },
  )
  $('#experiment span').textContent = scene.name
  text('#resolution', scene.n + ' × ' + scene.n)
  historyState()
  report()
  ed.redraw()
}
function restore(src: Snapshot[], dest: Snapshot[]) {
  if (!src.length || ed.busy()) return
  hide()
  const entry = src.pop()!
  dest.push({ scene, guideOnly: entry.guideOnly })
  const old = scene.n
  scene = entry.scene
  view.ring = ring(scene)
  refresh()
  if (entry.guideOnly) return
  if (old !== scene.n) boot()
  else edit(undefined, true)
}
$('#undo').onclick = () => restore(undo, redo)
$('#redo').onclick = () => restore(redo, undo)
function load(s: Scene, warm = false) {
  save()
  hide()
  scene = s
  active = s.probes.length - 1
  view.ring = ring(s)
  view.mode = 0
  view.c = 0
  ed.resetDraft()
  ed.center(false, warm && presets.some((p) => p.group === 'Antennas' && p.name === s.name))
  ed.tool(0)
  ed.mat(1)
  refresh()
  modesUI()
  playing = true
  playUI()
  boot(warm)
}
function report() {
  analysis(
    scene,
    view.mode,
    active,
    components[view.c],
    probe,
    () => {
      save()
      scene.probes.splice(active, 1)
      active = scene.probes.length - 1
      refresh()
      edit([], true)
    },
    () => {
      if (view.mode === 3) setMode(0)
      else probe(-1)
    },
  )
}
function probe(id: number) {
  active = id
  if (id >= 0 && view.mode === 3) view.mode = 0
  modesUI()
  updateView()
}
const ed = editor(
  () => scene,
  () => view.mode,
  save,
  edit,
  refresh,
  probe,
)
function playUI() {
  $('#play').innerHTML = icon(playing ? 'Pause' : 'Play') + (playing ? 'Pause' : 'Play')
  $('#play').setAttribute('aria-label', playing ? 'Pause' : 'Play')
}
function playback(single = false) {
  playUI()
  send({ kind: 'play', speed: playing ? speed : 0, single })
}
$('#play').onclick = () => {
  playing = !playing
  playback()
}
$('#step').onclick = () => {
  playing = false
  playback(true)
}
$('#reset').onclick = () => {
  send({ kind: 'reset' })
  toast('Fields cleared · geometry preserved')
}
$('#speed').onclick = () => {
  const rates = [0.125, 0.25, 0.5, 1, 2, 4, 8]
  choices(
    $('#speed'),
    rates.map((v) => v + '×'),
    rates.indexOf(speed),
    (k) => {
      speed = rates[k]
      $('#speed').textContent = speed + '×'
      playback()
    },
    'Speed',
  )
}
function updateView() {
  send({ kind: 'view', view, active })
  ed.redraw()
  report()
}
function modesUI() {
  Array.from($('nav').children).forEach((b, k) => b.classList.toggle('selected', k === view.mode))
  $('#component').textContent = components[view.c]
  $('#scale').className = ['', 'strength', 'phase', 'strength'][view.mode]
  $('#scale span').textContent = ['−', view.log ? 'dB' : '0', '−π', view.log ? 'dB' : '0'][view.mode]
  $('#scale span:last-child').textContent = ['+', 'Max', 'π', 'Max'][view.mode]
}
function setMode(k: number) {
  view.mode = k
  modesUI()
  updateView()
  if (!playing && k) toast('Play to accumulate field measurements')
}
modes.forEach((name, k) =>
  button(
    $('nav'),
    name,
    icon(['Activity', 'ChartNoAxesColumn', 'Orbit', 'Radar'][k]) + '<span>' + name + '</span>',
    () => setMode(k),
  ),
)
$('#component').onclick = () =>
  choices(
    $('#component'),
    ['Hz · Magnetic', 'Ex · Horizontal', 'Ey · Vertical'],
    view.c,
    (i) => {
      view.c = i
      modesUI()
      updateView()
    },
    'Component',
  )
$('#wires').onclick = () => {
  if (!pop($('#wires'), '<h3>Wire current</h3>', 'controls')) return
  const options = ['Plain metal', 'Live current', 'RMS current']
  for (const k of [1, 2, 0]) {
    button(
      menu,
      options[k],
      options[k] + (view.wire === k ? icon('Check') : ''),
      () => {
        view.wire = k
        $('#wires').dataset.wire = String(k)
        hide()
        send({ kind: 'view', view, active })
      },
      view.wire === k ? 'selected' : '',
    )
  }
  menu.insertAdjacentHTML(
    'beforeend',
    `<hr><small><b style="color:#aaff75">Green</b> indicates right or down.<br><b style="color:#ffb451">Amber</b> indicates left or up.<br>RMS goes from slate through violet to yellow as current grows.</small><label>Dim surrounding field<input id="dim" type="checkbox" ${view.dim ? 'checked' : ''}></label><small>Relative surface current in 2D. Zoom in to see thin wires.</small>`,
  )
  const dim = $<HTMLInputElement>('#dim')
  dim.onchange = () => {
    view.dim = +dim.checked
    send({ kind: 'view', view, active })
  }
  position()
}
$('#scale').onclick = () => {
  const phase = view.mode === 2,
    strength = view.mode === 1 || view.mode === 3
  if (
    !pop(
      $('#scale'),
      `<h3>${modes[view.mode]} scale</h3>${
        phase
          ? '<small>Phase relative to the master. Weak signals are hidden.</small>'
          : `<label>Sensitivity<output id="gain">${view.gain}</output></label><input id="gainSlider" aria-label="Sensitivity" type="range" min="4" max="200" value="${view.gain}">`
      }
 ${strength ? '<label>Scale<select id="log"><option>Linear</option><option>Logarithmic</option></select></label>' : ''}`,
      'controls',
    )
  )
    return
  if (!phase) {
    const gain = $<HTMLInputElement>('#gainSlider')
    slider(gain)
    gain.oninput = () => {
      view.gain = +gain.value
      slider(gain)
      $('#gain').textContent = gain.value
      send({ kind: 'view', view, active })
    }
  }
  if (strength) {
    const log = $<HTMLSelectElement>('#log')
    log.selectedIndex = view.log
    log.onchange = () => {
      view.log = log.selectedIndex
      modesUI()
      send({ kind: 'view', view, active })
    }
  }
}
function experiments(b: HTMLElement) {
  if (!pop(b, '', 'experiments')) return
  let group = ''
  presets.forEach((p, i) => {
    if (group !== p.group) {
      group = p.group
      menu.insertAdjacentHTML('beforeend', '<h3>' + group + '</h3>')
    }
    const item = button(
      menu,
      p.name,
      p.name,
      () => {
        load(preset(i, scene.n), true)
        toast(p.hint)
      },
      scene.name === p.name ? 'selected' : '',
    )
    item.title = p.hint
  })
  position()
}
for (const id of ['#experiment', '#presets']) $(id).onclick = () => experiments($(id))
$('#file').onclick = () => {
  if (!pop($('#file'), '', 'files')) return
  button(menu, 'New project', icon('FilePlus2') + 'New project', () => {
    load(preset(-1, scene.n))
    ed.mat(4)
  })
  button(menu, 'Open project', icon('FolderOpen') + 'Open JSON', () => {
    hide()
    $('#upload').click()
  })
  button(menu, 'Save project', icon('Download') + 'Save JSON', download)
  for (const [id, label, glyph] of [
    ['#redo', 'Redo', 'Redo2'],
    ['#reset', 'Clear fields', 'RotateCcw'],
    ['#help', 'Help & physics', 'CircleHelp'],
  ]) {
    if ($(id).offsetWidth === 0) {
      const option = button(menu, label, icon(glyph) + label, () => {
        hide()
        $(id).click()
      })
      option.disabled = $<HTMLButtonElement>(id).disabled
    }
  }
  position()
}
function download() {
  hide()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(scene)], { type: 'application/json' }))
  a.download = scene.name.replace(/[^a-zA-Z0-9]+/g, '-') + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
const upload = $<HTMLInputElement>('#upload')
upload.onchange = async () => {
  const file = upload.files?.[0]
  if (!file) return
  try {
    if (file.size > 8e6) throw Error('Project exceeds 8 MB.')
    const recovered: number[] = []
    load(parseProject(await file.text(), (id) => recovered.push(id)))
    if (recovered.length) {
      toast(
        'Missing feed direction for ' +
          recovered.map(letter).join(', ') +
          '. Using Point. Reselect Ex or Ey if needed.',
      )
    }
  } catch (e) {
    toast(e instanceof Error ? e.message : 'Could not read project')
  }
  upload.value = ''
}
function settings() {
  dialog(
    'Simulation settings',
    `<form id="config">
 <label>Resolution<select id="size">${sizes.map((n) => `<option value="${n}" ${n === scene.n ? 'selected' : ''}>${n} × ${n}</option>`).join('')}</select></label>
 <label>Compute<select id="compute"><option>Auto · WebGPU</option><option ${cpu ? 'selected' : ''}>CPU · WASM SIMD</option></select></label>
 <small>Changing grid or backend restarts the fields. Auto uses the CPU if WebGPU is unavailable.</small>
 <hr><h3>Dielectric material</h3>
 <label>Relative permittivity εᵣ<input type="number" step="any" required id="eps" min="1" max="4" value="${scene.eps}"></label>
 <label>Relative permeability μᵣ<input type="number" step="any" required id="mu" min="1" max="2" value="${scene.mu}"></label>
 <label>Conductivity (S/m)<input type="number" step="any" required id="sigma" min="0" max=".1" value="${scene.sigma}"></label>
 <small>Keep εᵣ × μᵣ ≤ 4 to resolve the shortest wavelength. Changes apply to all dielectric cells.</small>
 <p id="warning" class="danger"></p>
 <button class="primary">Apply</button></form>`,
  )
  $('#config').onsubmit = (e) => {
    e.preventDefault()
    const val = (id: string) => +$<HTMLInputElement>(id).value
    const eps = val('#eps'),
      mu = val('#mu'),
      sigma = val('#sigma')
    if (eps * mu > 4.00001) {
      $('#warning').textContent = 'Reduce permittivity or permeability so their product is at most 4.'
      return
    }
    const n = val('#size'),
      force = $<HTMLSelectElement>('#compute').selectedIndex === 1
    const restart = n !== scene.n || cpu !== force
    try {
      const next = resize(scene, n)
      save()
      cpu = force
      scene = { ...next, eps, mu, sigma }
      view.ring = ring(scene)
      refresh()
      modal.close()
      if (restart) boot()
      else edit([])
    } catch (e) {
      $('#warning').textContent = String(e)
    }
  }
}
for (const id of ['#settings', '#properties', '#resolution', '#backend']) $(id).onclick = settings
$('#drawer').onclick = () => document.body.classList.toggle('open')
$('#help').onclick = () => showHelp(scene)
document.addEventListener('keydown', (e) => {
  if (modal.open) return
  if (e.key === 'Escape') {
    hide()
    document.body.classList.remove('open')
    return
  }
  if ((e.target as Element).matches('input,select,textarea')) return
  const key = e.key.toLowerCase()
  if (e.ctrlKey || e.metaKey) {
    if (key === 'z' || key === 'y') {
      e.preventDefault()
      $(key === 'y' || e.shiftKey ? '#redo' : '#undo').click()
    }
    if (key === 's') {
      e.preventDefault()
      download()
    }
    return
  }
  if (ed.busy()) return
  const k = 'blucfehd'.indexOf(key)
  if (k >= 0) ed.tool(k)
  if (key === ' ') {
    e.preventDefault()
    if (!e.repeat) $('#play').click()
  }
  if (key === '.') $('#step').click()
  if (key === 'g') $('#grid').click()
  if (key === 's') $('#snap').click()
  if (key === 'delete') ed.deleteGuide()
  if (key === 'r') $('#reset').click()
  if (key === '?') $('#help').click()
})
playUI()
refresh()
modesUI()
boot(true)
