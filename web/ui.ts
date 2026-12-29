import {
  createElement,
  Folder,
  FolderOpen,
  LayoutGrid,
  Undo2,
  Redo2,
  RotateCcw,
  StepForward,
  CircleHelp,
  Settings2,
  Play,
  Pause,
  ChevronDown,
  ChevronRight,
  Activity,
  Plus,
  Minus,
  Maximize,
  Grid3x3,
  Grid2x2,
  Radio,
  SlidersHorizontal,
  Timer,
  Gauge,
  PanelLeft,
  Brush,
  Slash,
  Square,
  Circle,
  PaintBucket,
  Eraser,
  Hand,
  ChartNoAxesColumn,
  Orbit,
  Radar,
  Crosshair,
  Target,
  FilePlus2,
  Download,
  Check,
  X,
  Trash2,
  Focus,
  MousePointer2,
  ArrowUpDown,
  ArrowLeftRight,
  Waves,
  Settings,
  Ellipsis,
  MoveDiagonal,
  ScanLine,
  Zap,
  ChartSpline,
  Ruler,
  Magnet,
  Eye,
  EyeOff,
} from 'lucide'
const icons = {
  Folder,
  FolderOpen,
  LayoutGrid,
  Undo2,
  Redo2,
  RotateCcw,
  StepForward,
  CircleHelp,
  Settings2,
  Play,
  Pause,
  ChevronDown,
  ChevronRight,
  Activity,
  Plus,
  Minus,
  Maximize,
  Grid3x3,
  Grid2x2,
  Radio,
  SlidersHorizontal,
  Timer,
  Gauge,
  PanelLeft,
  Brush,
  Slash,
  Square,
  Circle,
  PaintBucket,
  Eraser,
  Hand,
  ChartNoAxesColumn,
  Orbit,
  Radar,
  Crosshair,
  Target,
  FilePlus2,
  Download,
  Check,
  X,
  Trash2,
  Focus,
  MousePointer2,
  ArrowUpDown,
  ArrowLeftRight,
  Waves,
  Settings,
  Ellipsis,
  MoveDiagonal,
  ScanLine,
  Zap,
  ChartSpline,
  Ruler,
  Magnet,
  Eye,
  EyeOff,
}
export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!
export function icon(key: string) {
  return createElement(icons[key as keyof typeof icons]).outerHTML
}
export function setup() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-icon]')) {
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon!))
    if (el.title) el.setAttribute('aria-label', el.title)
  }
}
export const clamp = (a: number, min: number, max: number) => Math.max(min, Math.min(max, a))
export function slider(s: HTMLInputElement) {
  s.style.setProperty(
    '--level',
    ((Number(s.value) - Number(s.min)) / (Number(s.max) - Number(s.min))) * 100 + '%',
  )
}
export function button(
  parent: HTMLElement,
  label: string,
  content: string,
  click: (b: HTMLButtonElement) => void,
  cls = '',
) {
  const b = document.createElement('button')
  b.title = label
  b.setAttribute('aria-label', label)
  b.innerHTML = content
  b.className = cls
  b.onclick = () => click(b)
  parent.append(b)
  return b
}
export const menu = $('#menu'),
  modal = $<HTMLDialogElement>('#modal')
let root: HTMLElement | null = null
export function hide() {
  menu.hidden = true
  root = null
}
export function position() {
  if (!root) return
  const r = root.getBoundingClientRect()
  menu.style.left = clamp(r.left, 8, innerWidth - menu.offsetWidth - 8) + 'px'
  menu.style.top =
    (r.bottom + menu.offsetHeight + 12 > innerHeight
      ? Math.max(8, r.top - menu.offsetHeight - 8)
      : r.bottom + 7) + 'px'
}
export function pop(b: HTMLElement, content = '', cls = '') {
  if (root === b) {
    hide()
    return false
  }
  root = b
  menu.className = 'floating ' + cls
  menu.innerHTML = content
  menu.hidden = false
  position()
  return true
}
export function choices(
  b: HTMLElement,
  labels: string[],
  chosen: number,
  select: (i: number) => void,
  title = '',
) {
  if (!pop(b, title ? '<h3>' + title + '</h3>' : '')) return
  labels.forEach((s, i) =>
    button(
      menu,
      s,
      s + (i === chosen ? icon('Check') : ''),
      () => {
        hide()
        select(i)
      },
      i === chosen ? 'selected' : '',
    ),
  )
  position()
}
export function dialog(title: string, body: string) {
  hide()
  modal.innerHTML =
    '<div class="heading"><h1>' +
    title +
    '</h1><button title="Close" aria-label="Close">' +
    icon('X') +
    '</button></div>' +
    body
  $('dialog .heading button').onclick = () => modal.close()
  modal.showModal()
}
modal.onclick = (e) => {
  if (e.target === modal) {
    const r = modal.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      modal.close()
  }
}
document.addEventListener('pointerdown', (e) => {
  if (!menu.contains(e.target as Node) && !root?.contains(e.target as Node)) hide()
})
window.addEventListener('resize', hide)
let timer = 0
export function toast(msg: string) {
  const el = $('#toast')
  el.textContent = msg
  el.classList.add('show')
  clearTimeout(timer)
  timer = window.setTimeout(() => el.classList.remove('show'), 2700)
}
