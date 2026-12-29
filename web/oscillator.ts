import { Scene, Feed } from './types'
import { colors, letter, axes } from './project'
import { $, icon, button, pop, hide, menu, position, slider, clamp } from './ui'

const wave = $('#wave'),
  nodes = $('#nodes'),
  rows = $('#rows'),
  freq = $<HTMLInputElement>('#freq')
const sin = (deg: number) => 50 - 36 * Math.sin((deg * Math.PI) / 180)
for (let d = 0; d <= 360; d += 90) {
  wave.insertAdjacentHTML(
    'afterbegin',
    `<div class="tick" style="top:${d / 3.6}%"><span>${d}°</span></div>`,
  )
}
$('#sine').setAttribute(
  'd',
  Array.from({ length: 181 }, (_, i) => (i ? 'L' : 'M') + sin(i * 2) + ' ' + i / 1.8).join(' '),
)
export function sweep(phase: number) {
  const pct = (phase * 50) / Math.PI
  $('#sweep').style.top = pct + '%'
  $('#sweep b').style.left = sin(pct * 3.6) + '%'
}
export function syncFreq(s: Scene) {
  freq.value = String(s.freq)
  slider(freq)
  $('#frequency').textContent = s.freq.toFixed(s.freq === +s.freq.toFixed(2) ? 2 : 3) + ' GHz'
}
export function oscillator(
  s: Scene,
  save: () => void,
  tune: (k: number) => void,
  change: () => void,
  remove: (k: number) => void,
  frequency: () => void,
) {
  syncFreq(s)
  freq.onpointerdown = save
  freq.onkeydown = (e) => {
    if (e.key.startsWith('Arrow')) save()
  }
  freq.oninput = () => {
    s.freq = +freq.value
    syncFreq(s)
    frequency()
  }
  $('#frequency').onclick = (e) => {
    e.preventDefault()
    if (
      !pop(
        $('#frequency'),
        `<label>GHz<input aria-label="Frequency in GHz" id="ghz" type="number" min=".4" max="1.8" step=".001" value="${s.freq}"></label>`,
        'controls',
      )
    )
      return
    const num = $<HTMLInputElement>('#ghz')
    num.focus()
    num.select()
    num.onchange = () => {
      if (num.value) {
        save()
        s.freq = clamp(+num.value, 0.4, 1.8)
        syncFreq(s)
        frequency()
      }
    }
    num.onkeydown = (e) => {
      if (e.key === 'Enter') {
        num.blur()
        hide()
      }
    }
  }
  nodes.replaceChildren()
  rows.replaceChildren()
  function place() {
    const offsets = s.feeds.map(() => 0)
    s.feeds.forEach((f, k) => {
      const equal = s.feeds.map((g, i) => (Math.abs(f.phase - g.phase) < 26 ? i : -1)).filter((i) => i >= 0)
      offsets[k] =
        (equal.indexOf(k) - (equal.length - 1) / 2) * Math.min(23, 112 / Math.max(1, equal.length - 1))
    })
    s.feeds.forEach((f, k) => {
      const el = nodes.children[k] as HTMLElement
      el.style.top = f.phase / 3.6 + '%'
      el.style.left = `clamp(0px, calc(${sin(f.phase)}% + ${offsets[k]}px), 100%)`
      el.title = `${letter(f.id)} · ${f.phase}° — drag to adjust phase`
      el.setAttribute('aria-valuenow', String(f.phase))
      rows.children[k].querySelector('span')!.textContent = f.phase + '°'
    })
  }
  function adjust(k: number, f: Feed, d: number) {
    f.phase = clamp(Math.round(d), 0, 360)
    place()
    tune(k)
  }
  function options(k: number, f: Feed, anchor: HTMLElement) {
    if (
      !pop(
        anchor,
        `<h3>Feed ${letter(f.id)}</h3><label>Excitation<select id="feedAxis">${axes.map((a, i) => `<option value="${i}">${a}</option>`).join('')}</select></label>
      <small>For a one-cell gap, match the feed direction to the wire. Use Ex along a horizontal wire and Ey along a vertical wire.</small>
      <label>Phase (°)<input id="degrees" type="number" min="0" max="360" value="${f.phase}"></label>
      <label>Amplitude<input id="amplitude" type="number" min="0" max="2" step="0.01" value="${f.amp}"></label><hr>`,
        'controls',
      )
    )
      return
    const excitation = menu.querySelector<HTMLSelectElement>('#feedAxis')!
    excitation.value = String(f.axis)
    excitation.onchange = () => {
      save()
      f.axis = Number(excitation.value)
      change()
    }
    const d = menu.querySelector<HTMLInputElement>('#degrees')!
    d.onchange = () => {
      save()
      adjust(k, f, +d.value)
      d.value = String(f.phase)
    }
    const b = menu.querySelector<HTMLInputElement>('#amplitude')!
    b.onchange = () => {
      save()
      f.amp = clamp(+b.value, 0, 2)
      b.value = String(f.amp)
      const inp = rows.children[k].querySelector('input')!
      inp.value = b.value
      slider(inp)
      rows.children[k].querySelector('output')!.textContent = f.amp.toFixed(2)
      tune(k)
    }
    button(
      menu,
      'Remove feed',
      'Remove feed' + icon('Trash2'),
      () => {
        save()
        remove(k)
        hide()
      },
      'danger',
    )
    position()
  }
  if (!s.feeds.length) rows.innerHTML = '<small>Choose Feed and click the grid to place a source.</small>'
  s.feeds.forEach((f, k) => {
    const name = letter(f.id)
    const node = button(nodes, 'Adjust phase ' + name, name, () => {}, 'node')
    node.setAttribute('role', 'slider')
    node.setAttribute('aria-valuemin', '0')
    node.setAttribute('aria-valuemax', '360')
    node.setAttribute('aria-orientation', 'vertical')
    node.style.setProperty('--color', colors[f.id])
    node.onpointerdown = (e) => {
      node.setPointerCapture(e.pointerId)
      node.style.zIndex = '5'
      save()
    }
    node.onpointermove = (e) => {
      if (!node.hasPointerCapture(e.pointerId)) return
      const rect = wave.getBoundingClientRect()
      adjust(k, f, ((e.clientY - rect.top) * 360) / rect.height)
    }
    node.onlostpointercapture = () => (node.style.zIndex = '')
    node.onkeydown = (e) => {
      if (!e.key.startsWith('Arrow')) return
      e.preventDefault()
      save()
      adjust(k, f, f.phase + (['ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : -1) * (e.shiftKey ? 10 : 1))
    }
    const row = document.createElement('div')
    row.className = 'row'
    row.style.setProperty('--color', colors[f.id])
    button(
      row,
      `Feed ${name} · phase, amplitude and direction`,
      `<b class="badge">${name}</b><span></span>`,
      (b) => options(k, f, b),
    )
    const amp = document.createElement('input')
    amp.type = 'range'
    amp.min = '0'
    amp.max = '2'
    amp.step = '.01'
    amp.value = String(f.amp)
    amp.title = 'Amplitude ' + name
    amp.setAttribute('aria-label', amp.title)
    slider(amp)
    amp.onpointerdown = save
    amp.onkeydown = (e) => {
      if (e.key.startsWith('Arrow')) save()
    }
    const value = document.createElement('output')
    value.textContent = f.amp.toFixed(2)
    amp.oninput = () => {
      f.amp = +amp.value
      slider(amp)
      value.textContent = f.amp.toFixed(2)
      tune(k)
    }
    row.append(amp, value)
    rows.append(row)
  })
  place()
}
