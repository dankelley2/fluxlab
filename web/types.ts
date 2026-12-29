export interface Core {
  memory: WebAssembly.Memory
  init(n: number): void
  source(x: number, y: number, axis: number, phase: number, amp: number): number
  probe(x: number, y: number): void
  configure(f: number, eps: number, mu: number, sigma: number, cpu: number): void
  clear(): void
  edit(): void
  tune(k: number, phase: number, amp: number): void
  frequency(f: number): void
  paint(...stroke: number[]): void
  advance(count: number, c: number, mode: number, gain: number, log: number, cpu: number): number
  reset(): void
  clear_stats(): void
  draw(c: number, mode: number, gain: number, log: number, wire: number, dim: number): number
  time(): number
  phase(): number
  analyze(k: number, available: number): number
  polar(x: number, y: number, r: number): number
  buffer(k: number): number
}
export interface View {
  wire: number
  dim: number
  mode: number
  c: number
  gain: number
  log: number
  ring: number[]
}
export type Point = [number, number]
export type Guide = [Point, Point]
export type Stroke = [number, number, number, number, number, number, number]
export interface Feed {
  x: number
  y: number
  axis: number
  phase: number
  amp: number
  id: number
}
export interface Scene {
  version: 1
  name: string
  n: number
  freq: number
  eps: number
  mu: number
  sigma: number
  feeds: Feed[]
  probes: Point[]
  strokes: Stroke[]
  guides: Guide[]
}
export type BackendName = 'WebGPU' | 'WASM SIMD'
export interface Backend {
  name: BackendName
  upload(): void
  reset(all: boolean): void
  frame(
    count: number,
    v: View,
    draw: boolean,
    probe: number,
    measure: boolean,
  ): Promise<Float32Array | undefined>
  close(): void
}
export const floats = (w: Core, p: number, len: number) => new Float32Array(w.memory.buffer, p, len)
export interface Metrics {
  fps: number
  sps: number
  simTime: number
  phase: number
  name: BackendName
  trace?: Float32Array
  polar?: Float32Array
  error?: string
  warning?: string
}
