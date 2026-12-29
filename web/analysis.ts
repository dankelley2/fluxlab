import { $, icon } from './ui'
import { Scene } from './types'
const box = $('#analysis')
let fft = false
export function analysis(
  s: Scene,
  mode: number,
  active: number,
  component: string,
  select: (i: number) => void,
  del: () => void,
  exit: () => void,
) {
  const polar = mode === 3
  box.hidden = !polar && active < 0
  if (box.hidden) return
  box.innerHTML = `<div class="heading"><h2>${polar ? 'Relative power' : 'Field probe'}</h2><button id="closeReport" title="Close">${icon('X')}</button></div>
 ${
   polar
     ? '<small>Approximate 2D pattern</small>'
     : `<div class="options"><select id="sample">${s.probes.map(([x, y], i) => `<option value="${i}">P${i + 1} · ${x}, ${y}</option>`).join('')}</select>
 <button title="Remove probe" id="removeProbe">${icon('Trash2')}</button></div>`
 }
 <canvas width="460" height="${polar ? 445 : 190}"></canvas>
 <div id="details"></div>
 ${
   polar
     ? '<small>Mean square on the dashed ring, normalized to peak. Near fields and reflections are included.</small>'
     : `<div class="options"><span>${component} · 512 samples</span><button id="fft">${fft ? 'Waveform' : 'FFT'}</button></div>`
 }`
  $('#closeReport').onclick = exit
  if (!polar) {
    const selector = $<HTMLSelectElement>('#sample')
    selector.value = String(active)
    selector.onchange = () => select(+selector.value)
    $('#removeProbe').onclick = del
    $('#fft').onclick = () => {
      fft = !fft
      $('#fft').textContent = fft ? 'Waveform' : 'FFT'
    }
  }
}
export function plot(data: Float32Array, n: number) {
  const canvas = $<HTMLCanvasElement>('#analysis canvas')
  if (!canvas || box.hidden) return
  const polar = data.length === 360
  if (polar !== (canvas.height === 445)) return
  const c = canvas.getContext('2d')!
  c.setTransform(2, 0, 0, 2, 0, 0)
  c.clearRect(0, 0, 230, 224)
  c.strokeStyle = '#35404d'
  c.fillStyle = '#a9b9ca'
  c.font = '12px Plex,monospace'
  c.textAlign = 'center'
  const item = (a: string, b: string) => `<div class="options"><span>${a}</span>${b}</div>`
  if (polar) {
    c.translate(115, 111)
    for (let i = 1; i <= 4; i++) {
      c.beginPath()
      c.arc(0, 0, 21 * i, 0, Math.PI * 2)
      c.stroke()
    }
    for (let i = 0; i < 12; i++) {
      c.beginPath()
      c.moveTo(0, 0)
      c.lineTo(84, 0)
      c.stroke()
      c.rotate(Math.PI / 6)
    }
    c.fillText('0°', 99, 4)
    c.fillText('180°', -99, 4)
    c.fillText('90°', 0, -93)
    c.fillText('270°', 0, 103)
    const max = Math.max(...data)
    c.beginPath()
    for (let i = 0; i < 360; i++) {
      const a = (i * Math.PI) / 180,
        r = (84 * data[i]) / (max || 1)
      c.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    c.closePath()
    c.fillStyle = '#63ebca25'
    c.fill()
    $('#details').innerHTML = item('Peak angle', max ? ((360 - data.indexOf(max)) % 360) + '°' : '—')
  } else {
    for (let i = 0; i < 5; i++) {
      c.beginPath()
      c.moveTo(0, 10 + 18 * i)
      c.lineTo(230, 10 + 18 * i)
      c.stroke()
    }
    const v = fft ? data.subarray(512, 768) : data.subarray(0, 512)
    const peak = Math.max(1e-7, Math.max(...v), -Math.min(...v))
    const dt = (0.65 * 2.56) / (n * 0.299792458)
    let info =
      item('Instantaneous', data[768].toExponential(2)) +
      item('RMS', data[769].toExponential(2)) +
      item('Relative phase', Number.isFinite(data[770]) ? data[770].toFixed(1) + '°' : '—')
    if (fft)
      info += item(
        'FFT peak',
        Number.isFinite(data[771]) ? (data[771] / (512 * dt)).toFixed(3) + ' GHz' : '—',
      )
    $('#details').innerHTML = info
    c.beginPath()
    for (let i = 0; i < v.length; i++) {
      const x = (229 * i) / (v.length - 1)
      if (fft) c.moveTo(x, 82)
      c.lineTo(x, (fft ? 82 : 46) - ((fft ? 72 : 36) * v[i]) / peak)
    }
  }
  c.strokeStyle = '#69e8ce'
  c.lineWidth = 1.5
  c.stroke()
}
