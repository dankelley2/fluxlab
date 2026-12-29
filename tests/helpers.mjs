import fs from 'node:fs'
export async function wasm() {
  return (
    await WebAssembly.instantiate(fs.readFileSync('target/wasm32-unknown-unknown/release/fluxlab.wasm'))
  ).instance.exports
}
export function setup(w, n, cpu) {
  w.init(n)
  w.paint(1, 1, 2, n * 0.36, n * 0.2, n * 0.36, n * 0.8)
  w.paint(2, 2, 6, n * 0.5, n * 0.52, n * 0.7, n * 0.65)
  w.paint(1, 3, 4, n * 0.54, n * 0.3, n * 0.8, n * 0.3)
  w.source(n * 0.44, n * 0.47, 0, 30, 1)
  w.source(n * 0.55, n * 0.47, 2, 65, 0.75)
  w.source(n * 0.52, n * 0.43, 1, 180, 1)
  w.probe(n * 0.46, n * 0.5)
  w.configure(1.2, 3, 1.1, 0.003, cpu)
}
export function step(w, n, c = 0, mode = 0) {
  while (n > 0) {
    w.advance(Math.min(n, 32), c, mode, 60, 0, 1)
    n -= 32
  }
}
export function field(w, n, c = 0) {
  return new Float32Array(w.memory.buffer, w.buffer(5 + c), n * n)
}
