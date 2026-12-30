import { stamp, tune, type Core3, type Feed, type Mesh } from './model'

// A full 512³ solver exceeds the 4 GiB Wasm32 address space. Keep four
// independent memories on the worker. Only the bordering planes need copying.
// The Yee forward curl reads E above, the backward curl reads H below.
export class CpuSections {
  private up: { src: Uint8Array; dst: Uint8Array }[] = []
  private down: { src: Uint8Array; dst: Uint8Array }[] = []
  private channelSize: number
  private lastMode = -1
  constructor(
    private cores: Core3[],
    n: number,
  ) {
    const depth = n / cores.length
    if (!Number.isInteger(depth) || depth < 3 || cores.length < 2) throw Error('Invalid mesh partition')
    this.channelSize = depth * n * n
    const stride = n * n * 16
    const plane = (w: Core3, k: number, z: number) =>
      new Uint8Array(w.memory.buffer, w.vol_buffer(k) + z * stride, stride)
    cores.forEach((w, i) => {
      const lo = i * depth,
        hi = lo + depth
      w.vol_section(n, Math.max(0, lo - 1), Math.min(n, hi + 1))
      if (i) {
        const below = cores[i - 1],
          top = depth + Number(i > 1)
        this.down.push({ src: plane(w, 1, 1), dst: plane(below, 1, top) })
        this.up.push({ src: plane(below, 2, top - 1), dst: plane(w, 2, 0) })
      }
    })
  }
  reset(rods: Mesh[]) {
    for (const w of this.cores) stamp(w, rods)
    this.lastMode = -1
  }
  advance(count: number, ghz: number, feeds: Feed[], mode: number) {
    for (const w of this.cores) tune(w, feeds)
    for (let step = 0; step < count; step++) {
      for (const { src, dst } of this.down) dst.set(src)
      for (const w of this.cores) w.vol_magnetic(ghz)
      for (const { src, dst } of this.up) dst.set(src)
      for (const w of this.cores) w.vol_step(1, ghz)
    }
    if (!count && mode === this.lastMode) return
    // Reuse this snapshot when orbiting a paused volume. Copying a scalar
    // preserves interpolation across seams for any camera direction.
    const first = this.cores[0],
      addr = first.vol_pack(mode)
    const dest = new Float32Array(first.memory.buffer, addr, this.channelSize * this.cores.length)
    for (let i = 1; i < this.cores.length; i++) {
      const w = this.cores[i]
      dest.set(new Float32Array(w.memory.buffer, w.vol_pack(mode), this.channelSize), i * this.channelSize)
    }
    this.lastMode = mode
  }
}
