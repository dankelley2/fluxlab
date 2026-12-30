import { button, icon, slider } from '../ui'
import { colors, letter } from '../project'
import type { Feed, Mesh } from './model'

type FeedActions = {
  select: (id: number) => void
  move: (id: number) => void
  remove: (id: number) => void
  tune: (id: number, key: 'amp' | 'phase', value: number, first: boolean) => void
}

// Update values in place during a drag. Rebuilding a range input would lose
// its pointer capture, particularly when several feeds share a wire.
export function feedList(list: HTMLElement, feeds: Feed[], parts: Mesh[], actions: FeedActions) {
  list.replaceChildren()
  for (const f of [...feeds].sort((a, b) => a.id - b.id)) {
    const name = letter(f.id)
    const axis = 'E' + 'xyz'[parts[f.wire].axis]
    const row = document.createElement('div')
    row.className = 'feedRow'
    row.dataset.feed = String(f.id)
    row.style.setProperty('--color', colors[f.id])
    button(
      row,
      `Go to feed ${name} · ${axis}`,
      `<b>${name}</b><span>${axis}</span>`,
      () => actions.select(f.id),
      'feedBadge',
    )
    const levels = document.createElement('div')
    row.append(levels)
    for (const key of ['amp', 'phase'] as const) {
      const label = document.createElement('label')
      const amp = key === 'amp'
      const title = amp ? 'Amplitude' : 'Phase'
      const range = document.createElement('input')
      range.type = 'range'
      range.min = '0'
      range.max = amp ? '2' : '360'
      range.step = amp ? '0.01' : '1'
      range.value = String(f[key])
      range.id = key + '-' + name
      range.setAttribute('aria-label', title + ' ' + name)
      label.htmlFor = range.id
      const out = document.createElement('output')
      out.htmlFor.add(range.id)
      const show = () => {
        slider(range)
        out.textContent = amp ? (+range.value).toFixed(2) + '×' : range.value + '°'
        range.setAttribute('aria-valuetext', out.textContent)
      }
      show()
      let first = true
      range.oninput = () => {
        show()
        actions.tune(f.id, key, +range.value, first)
        first = false
      }
      range.onchange = () => {
        first = true
      }
      label.append(amp ? 'Amp' : title, range, out)
      levels.append(label)
    }
    const tools = document.createElement('div')
    button(tools, 'Remove feed ' + name, icon('X'), () => actions.remove(f.id))
    button(tools, 'Move feed ' + name, icon('MousePointer2'), () => actions.move(f.id))
    row.append(tools)
    list.append(row)
  }
}
