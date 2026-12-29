import { Core, Backend, View, floats } from './types'
export class CPU implements Backend {
  readonly name = 'WASM SIMD'
  private ctx: OffscreenCanvasRenderingContext2D
  private image?: ImageData
  constructor(
    private w: Core,
    private n: number,
    canvas: OffscreenCanvas,
  ) {
    this.ctx = canvas.getContext('2d', { alpha: false })!
  }
  upload() {}
  reset(_all: boolean) {}
  async frame(count: number, v: View, draw: boolean, _probe: number, measure: boolean) {
    const { n, w } = this
    if (count) w.advance(count, v.c, v.mode, v.gain, v.log, 1)
    if (draw) {
      const ptr = w.draw(v.c, v.mode, v.gain, v.log, v.wire, v.dim)
      if (!this.image || this.image.data.buffer !== w.memory.buffer)
        this.image = new ImageData(new Uint8ClampedArray(w.memory.buffer, ptr, n * n * 4), n, n)
      this.ctx.putImageData(this.image, 0, 0)
    }
    if (measure && v.mode === 3) return floats(w, w.polar(v.ring[0], v.ring[1], v.ring[2]), 360).slice()
  }
  close() {}
}
