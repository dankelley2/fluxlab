import solver from './yee.wgsl'
import display from './slice.wgsl'
import type { Core3, Slice } from './model'

const driveBytes = (4 + 16) * 4 // Step parameters followed by 16 gap samples.

// Large meshes split both fields at the middle XY plane. One half-field is
// the same size as the material buffer. Request only the limits we use.
export function meshLimits(n: number) {
  const size = Math.max(128 * 1024 * 1024, 8 * n ** 3)
  return { maxStorageBufferBindingSize: size, maxBufferSize: Math.max(256 * 1024 * 1024, size) }
}

// Each dispatch reads the other field, then writes only its own sample.
// The dispatch boundary orders the two half-steps. The fields stay on the GPU.
export class GridGPU {
  private material: GPUBuffer
  readonly e: GPUBuffer
  readonly h: GPUBuffer
  private eHi: GPUBuffer
  private hHi: GPUBuffer
  private batch: GPUBuffer
  private view: GPUBuffer
  private magnetic: GPUComputePipeline
  private electric: GPUComputePipeline
  private pipeline: GPURenderPipeline
  private fields: GPUBindGroup
  private screen: GPUBindGroup
  private params = new Uint32Array(24)
  private floats = new Float32Array(this.params.buffer)
  constructor(
    private device: GPUDevice,
    private n: number,
    format: GPUTextureFormat = 'rgba8unorm',
  ) {
    const alloc = (size: number, usage = GPUBufferUsage.STORAGE) =>
      device.createBuffer({
        size,
        usage: usage | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
      })
    const split = n >= 256 ? n ** 3 / 2 : 0xffffffff
    const size = Math.min(n ** 3, split) * 16
    this.material = alloc(n ** 3 * 8)
    this.e = alloc(size)
    this.h = alloc(size)
    this.eHi = alloc(n >= 256 ? size : 16)
    this.hHi = alloc(n >= 256 ? size : 16)
    this.batch = alloc(12 * 256, GPUBufferUsage.UNIFORM)
    this.view = alloc(this.params.byteLength, GPUBufferUsage.UNIFORM)
    const layout = device.createBindGroupLayout({
      entries: [0, 1, 2, 3, 4, 5].map((binding) => ({
        binding,
        visibility: GPUShaderStage.COMPUTE,
        buffer:
          binding === 0
            ? { type: 'uniform', hasDynamicOffset: true, minBindingSize: driveBytes }
            : { type: binding === 1 ? 'read-only-storage' : 'storage' },
      })),
    })
    const code = device.createShaderModule({ code: solver })
    const computeLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
    const pass = (entryPoint: string) =>
      device.createComputePipeline({
        layout: computeLayout,
        compute: { module: code, entryPoint, constants: { split } },
      })
    this.magnetic = pass('magnetic')
    this.electric = pass('electric')
    this.fields = device.createBindGroup({
      layout,
      entries: [this.batch, this.material, this.e, this.h, this.eHi, this.hHi].map((buffer, binding) => ({
        binding,
        resource: { buffer, size: binding === 0 ? driveBytes : buffer.size },
      })),
    })
    const vis = device.createShaderModule({ code: display })
    this.pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: vis, entryPoint: 'vertex' },
      fragment: { module: vis, entryPoint: 'slice', targets: [{ format }], constants: { split } },
    })
    this.screen = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [this.view, this.e, this.h, this.eHi, this.hHi].map((buffer, binding) => ({
        binding,
        resource: { buffer },
      })),
    })
  }
  async reset(w: Core3) {
    const d = this.device,
      enc = d.createCommandEncoder()
    const chunk = 32 * 1024 * 1024
    for (let offset = 0; offset < this.material.size; offset += chunk) {
      d.queue.writeBuffer(
        this.material,
        offset,
        w.memory.buffer,
        w.vol_buffer(0) + offset,
        Math.min(chunk, this.material.size - offset),
      )
      if ((offset + chunk) % (4 * chunk) === 0) await d.queue.onSubmittedWorkDone()
    }
    enc.clearBuffer(this.e)
    enc.clearBuffer(this.h)
    enc.clearBuffer(this.eHi)
    enc.clearBuffer(this.hHi)
    d.queue.submit([enc.finish()])
  }
  async frame(w: Core3, count: number, freq: number, slice: Slice, target: GPUTexture, pixels?: GPUBuffer) {
    const d = this.device,
      enc = d.createCommandEncoder(),
      n = this.n
    if (count) {
      const ptr = w.vol_step(count, freq)
      d.queue.writeBuffer(this.batch, 0, w.memory.buffer, ptr, count * 256)
      const pass = enc.beginComputePass()
      for (let i = 0; i < count; i++) {
        pass.setBindGroup(0, this.fields, [i * 256])
        pass.setPipeline(this.magnetic)
        pass.dispatchWorkgroups(n / 8, n / 4, n / 4)
        pass.setPipeline(this.electric)
        pass.dispatchWorkgroups(n / 8, n / 4, n / 4)
      }
      pass.end()
    }
    this.params.set([n, slice.normal, slice.layer, slice.mode])
    this.floats[4] = slice.gain
    this.floats[5] = slice.volume ? target.width : 0
    if (slice.volume) {
      this.floats[6] = slice.volume.alpha
      this.params[7] = slice.volume.axis
      this.floats.set(slice.volume.rays, 8)
    }
    d.queue.writeBuffer(this.view, 0, this.params)
    const render = enc.beginRenderPass({
      colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store' }],
    })
    render.setPipeline(this.pipeline)
    render.setBindGroup(0, this.screen)
    render.draw(3)
    render.end()
    if (pixels)
      enc.copyTextureToBuffer(
        { texture: target },
        { buffer: pixels, bytesPerRow: Math.ceil(target.width / 64) * 256 },
        [target.width, target.height],
      )
    d.queue.submit([enc.finish()])
    if (!pixels) await d.queue.onSubmittedWorkDone()
  }
  destroy() {
    for (const b of [this.batch, this.material, this.e, this.h, this.eHi, this.hHi, this.view]) b.destroy()
  }
}
