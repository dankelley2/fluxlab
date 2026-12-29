import { Core, Backend, View, floats } from './types'
import field from './field.wgsl'
import display from './display.wgsl'

const storage = () => GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
const read = () => GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
export class GPU implements Backend {
  readonly name = 'WebGPU'
  private buffers: GPUBuffer[] = []
  private compute: GPUComputePipeline[]
  private render: GPURenderPipeline
  private group: GPUBindGroup
  private screen: GPUBindGroup
  private reader: GPUBuffer
  private target?: GPUTexture
  private context?: GPUCanvasContext
  private drawParams: GPUBuffer
  constructor(
    private d: GPUDevice,
    private w: Core,
    private n: number,
    canvas?: OffscreenCanvas,
    private sx = 16,
    private sy = 16,
  ) {
    const cells = n * n
    const alloc = (size: number, usage = storage()) => d.createBuffer({ size, usage })
    const uniform = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    this.buffers = [
      alloc(32 * 256, uniform),
      alloc(cells * 8),
      alloc(cells * 4),
      alloc(cells * 4),
      alloc((((n / 12) | 0) + 1) * 64),
      alloc(cells * 16),
      alloc(8 * 512 * 4),
      alloc(360 * 4),
      alloc(7168 * 4),
    ]
    this.reader = alloc((512 + 360) * 4, read())
    this.drawParams = alloc(256, uniform)
    const module = d.createShaderModule({
      code: field.replaceAll('WX', String(sx)).replaceAll('WY', String(sy)),
    })
    const layout = d.createBindGroupLayout({
      entries: this.buffers.slice(0, 8).map((_, binding) => ({
        binding,
        visibility: GPUShaderStage.COMPUTE,
        buffer:
          binding === 0
            ? { type: 'uniform', hasDynamicOffset: true, minBindingSize: 256 }
            : { type: [3, 4].includes(binding) ? 'read-only-storage' : 'storage' },
      })),
    })
    const pipeLayout = d.createPipelineLayout({ bindGroupLayouts: [layout] })
    this.compute = ['update_e', 'update_h', 'sample_probe', 'sample_circle'].map((entryPoint) =>
      d.createComputePipeline({ layout: pipeLayout, compute: { module, entryPoint } }),
    )
    this.group = d.createBindGroup({
      layout,
      entries: this.buffers.slice(0, 8).map((buffer, binding) => ({
        binding,
        resource: { buffer, size: binding ? buffer.size : 256 },
      })),
    })
    const viz = d.createShaderModule({ code: display })
    const format = canvas ? navigator.gpu.getPreferredCanvasFormat() : 'rgba8unorm'
    this.render = d.createRenderPipeline({
      layout: 'auto',
      vertex: { module: viz, entryPoint: 'vertex' },
      fragment: { module: viz, entryPoint: 'fragment', targets: [{ format }] },
    })
    this.screen = d.createBindGroup({
      layout: this.render.getBindGroupLayout(0),
      entries: [0, 1, 2, 3, 8, 5].map((k, binding) => ({
        binding,
        resource: { buffer: k ? this.buffers[k] : this.drawParams },
      })),
    })
    if (canvas) {
      this.context = canvas.getContext('webgpu')!
      this.context.configure({ device: d, format, alphaMode: 'opaque' })
    } else
      this.target = d.createTexture({
        size: [n, n],
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      })
    this.write(8, w.buffer(2))
  }
  private write(k: number, p: number) {
    this.d.queue.writeBuffer(this.buffers[k], 0, this.w.memory.buffer, p, this.buffers[k].size)
  }
  upload() {
    this.write(3, this.w.buffer(0))
    this.write(4, this.w.buffer(1))
  }
  reset(all: boolean) {
    const enc = this.d.createCommandEncoder()
    for (const i of all ? [1, 2, 5, 6, 7] : [5, 6, 7]) enc.clearBuffer(this.buffers[i])
    this.d.queue.submit([enc.finish()])
  }
  async frame(count: number, v: View, draw: boolean, probe: number, measure: boolean) {
    const { w, d, n } = this
    const enc = d.createCommandEncoder()
    const polar = measure && v.mode === 3
    const trace = measure && probe >= 0
    const ptr = w.advance(count, v.c, v.mode, v.gain, v.log, 0)
    const params = floats(w, ptr, 64 * Math.max(1, count))
    const last = params.subarray(Math.max(0, count - 1) * 64)
    last.set([n, v.c, v.mode, v.gain], 0)
    last[9] = v.log
    last[10] = v.wire
    last[11] = v.dim
    last.set(v.ring, 36)
    if (count || polar) d.queue.writeBuffer(this.buffers[0], 0, params)
    if (count || polar) {
      const pass = enc.beginComputePass()
      for (let i = 0; i < count; i++) {
        pass.setBindGroup(0, this.group, [256 * i])
        // Dispatch boundaries synchronize the two stencil passes.
        pass.setPipeline(this.compute[0])
        pass.dispatchWorkgroups(n / this.sx, n / this.sy)
        pass.setPipeline(this.compute[1])
        pass.dispatchWorkgroups(n / this.sx, n / this.sy)
        if (params[8] > 0) {
          pass.setPipeline(this.compute[2])
          pass.dispatchWorkgroups(1)
        }
      }
      if (polar) {
        pass.setBindGroup(0, this.group, [256 * Math.max(0, count - 1)])
        pass.setPipeline(this.compute[3])
        pass.dispatchWorkgroups(6)
      }
      pass.end()
    }
    if (draw) {
      d.queue.writeBuffer(this.drawParams, 0, last)
      const view = (this.target ?? this.context!.getCurrentTexture()).createView()
      const pass = enc.beginRenderPass({
        colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }],
      })
      pass.setPipeline(this.render)
      pass.setBindGroup(0, this.screen)
      pass.draw(3)
      pass.end()
    }
    if (trace) enc.copyBufferToBuffer(this.buffers[6], probe * 2048, this.reader, 0, 2048)
    if (polar) enc.copyBufferToBuffer(this.buffers[7], 0, this.reader, 2048, 1440)
    d.queue.submit([enc.finish()])
    let circle
    if (trace || polar) {
      await this.reader.mapAsync(GPUMapMode.READ)
      const range = this.reader.getMappedRange()
      if (trace) floats(w, w.buffer(3) + probe * 2048, 512).set(new Float32Array(range, 0, 512))
      if (polar) circle = new Float32Array(range, 2048, 360).slice()
      this.reader.unmap()
    } else await d.queue.onSubmittedWorkDone()
    return circle
  }
  // Explicit test-only readback. Interactive rendering never copies field arrays.
  async inspect(index: number) {
    const src = this.buffers[index],
      d = this.d
    const dest = d.createBuffer({ size: src.size, usage: read() })
    const enc = d.createCommandEncoder()
    enc.copyBufferToBuffer(src, 0, dest, 0, src.size)
    d.queue.submit([enc.finish()])
    await dest.mapAsync(GPUMapMode.READ)
    const a = new Float32Array(dest.getMappedRange()).slice()
    dest.unmap()
    dest.destroy()
    return a
  }
  close() {
    this.buffers.forEach((b) => b.destroy())
    this.reader.destroy()
    this.drawParams.destroy()
    this.context?.unconfigure()
    this.target?.destroy()
  }
}
