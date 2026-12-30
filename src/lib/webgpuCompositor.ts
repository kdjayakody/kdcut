export type CompositorBackend = 'webgpu' | 'canvas2d'

export interface CompositorLayer {
  opacity: number
}

export function detectWebGpu(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator
}

export function chooseCompositorBackend(preferGpu = true): CompositorBackend {
  return preferGpu && detectWebGpu() ? 'webgpu' : 'canvas2d'
}

const WGSL = `
struct VertexOut {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOut {
  var positions = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0)
  );
  var uvs = array<vec2f, 6>(
    vec2f(0.0, 1.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0),
    vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(1.0, 0.0)
  );
  var out: VertexOut;
  out.position = vec4f(positions[index], 0.0, 1.0);
  out.uv = uvs[index];
  return out;
}

@group(0) @binding(0) var samp: sampler;
@group(0) @binding(1) var tex: texture_2d<f32>;
@group(0) @binding(2) var<uniform> opacity: f32;

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let color = textureSample(tex, samp, input.uv);
  return vec4f(color.rgb, color.a * opacity);
}
`

export class WebGpuCompositor {
  private device: GPUDevice | null = null
  private context: GPUCanvasContext | null = null
  private pipeline: GPURenderPipeline | null = null
  private lostTries = 0
  private fallback = false
  onStatus: ((message: string) => void) | null = null

  get usingFallback(): boolean {
    return this.fallback || !this.device
  }

  async init(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<boolean> {
    if (!detectWebGpu()) {
      this.fallback = true
      return false
    }
    try {
      const adapter = await navigator.gpu.requestAdapter()
      if (!adapter) {
        this.fallback = true
        return false
      }
      this.device = await adapter.requestDevice()
      this.device.lost.then((info) => {
        void this.handleDeviceLost(canvas, info.message)
      })
      this.context = canvas.getContext('webgpu') as GPUCanvasContext | null
      if (!this.context) {
        this.fallback = true
        return false
      }
      const format = navigator.gpu.getPreferredCanvasFormat()
      this.context.configure({ device: this.device, format, alphaMode: 'premultiplied' })
      const module = this.device.createShaderModule({ code: WGSL })
      this.pipeline = this.device.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'fs', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      })
      this.lostTries = 0
      return true
    } catch {
      this.fallback = true
      return false
    }
  }

  async handleDeviceLost(canvas: HTMLCanvasElement | OffscreenCanvas, reason: string): Promise<void> {
    this.device = null
    this.pipeline = null
    this.lostTries += 1
    if (this.lostTries <= 3) {
      const restored = await this.init(canvas)
      if (restored) {
        this.onStatus?.('Preview recovered after the GPU reset.')
        return
      }
    }
    this.fallback = true
    this.onStatus?.(`WebGPU was lost (${reason || 'device reset'}). Preview switched to Canvas 2D.`)
  }

  /** Test helper: simulate GPUDevice.destroy() without a real adapter. */
  simulateLoss(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<void> {
    this.device?.destroy()
    return this.handleDeviceLost(canvas, 'destroyed')
  }

  drawBitmap(bitmap: ImageBitmap, opacity = 1): boolean {
    if (!this.device || !this.context || !this.pipeline) return false
    const texture = this.device.createTexture({
      size: [bitmap.width, bitmap.height],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    })
    this.device.queue.copyExternalImageToTexture({ source: bitmap }, { texture }, [bitmap.width, bitmap.height])
    const sampler = this.device.createSampler({ magFilter: 'linear', minFilter: 'linear' })
    const uniform = this.device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
    this.device.queue.writeBuffer(uniform, 0, new Float32Array([opacity]))
    const bind = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: sampler },
        { binding: 1, resource: texture.createView() },
        { binding: 2, resource: { buffer: uniform } },
      ],
    })
    const encoder = this.device.createCommandEncoder()
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.context.getCurrentTexture().createView(),
        clearValue: { r: 0.02, g: 0.024, b: 0.04, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    })
    pass.setPipeline(this.pipeline)
    pass.setBindGroup(0, bind)
    pass.draw(6)
    pass.end()
    this.device.queue.submit([encoder.finish()])
    texture.destroy()
    uniform.destroy()
    return true
  }
}

export function exportAfterDeviceLoss(canRecover: boolean): 'continue' | 'fail' {
  return canRecover ? 'continue' : 'fail'
}
