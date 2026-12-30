export interface DenoiseSettings {
  luma: number
  chroma: number
}

export function clampDenoise(value: number | undefined): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value ?? 0))
}

export function clipDenoise(clip: { denoiseLuma?: number; denoiseChroma?: number }): DenoiseSettings {
  return { luma: clampDenoise(clip.denoiseLuma), chroma: clampDenoise(clip.denoiseChroma) }
}

export function denoiseActive(settings: DenoiseSettings): boolean {
  return settings.luma > 0.001 || settings.chroma > 0.001
}

function lumaOf(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/**
 * Separable edge-aware denoise. Horizontal then vertical passes keep preview and export
 * on the same math while staying fast enough for export.
 */
export function denoiseImageData(image: ImageData, settings: DenoiseSettings): ImageData {
  const lumaStrength = clampDenoise(settings.luma)
  const chromaStrength = clampDenoise(settings.chroma)
  if (!denoiseActive({ luma: lumaStrength, chroma: chromaStrength })) return image
  const { width, height, data } = image
  const radius = lumaStrength > 0.66 || chromaStrength > 0.66 ? 2 : 1
  const lumaSigma = 8 + lumaStrength * 28
  const chromaSigma = 10 + chromaStrength * 36
  const src = new Uint8ClampedArray(data)
  const pass = (input: Uint8ClampedArray, output: Uint8ClampedArray, horizontal: boolean) => {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4
        const cr = input[i]
        const cg = input[i + 1]
        const cb = input[i + 2]
        const cy = lumaOf(cr, cg, cb)
        let wSum = 0
        let rSum = 0
        let gSum = 0
        let bSum = 0
        let ySum = 0
        for (let k = -radius; k <= radius; k += 1) {
          const xx = horizontal ? Math.min(width - 1, Math.max(0, x + k)) : x
          const yy = horizontal ? y : Math.min(height - 1, Math.max(0, y + k))
          const j = (yy * width + xx) * 4
          const nr = input[j]
          const ng = input[j + 1]
          const nb = input[j + 2]
          const ny = lumaOf(nr, ng, nb)
          const spatial = Math.exp(-(k * k) / 2)
          const dy = ny - cy
          const lumaW = spatial * Math.exp(-(dy * dy) / (2 * lumaSigma * lumaSigma))
          const dc = (nr - cr) ** 2 + (ng - cg) ** 2 + (nb - cb) ** 2
          const chromaW = spatial * Math.exp(-dc / (2 * chromaSigma * chromaSigma * 8))
          const w = lumaStrength * lumaW + chromaStrength * chromaW + 1e-6
          wSum += w
          rSum += nr * w
          gSum += ng * w
          bSum += nb * w
          ySum += ny * w
        }
        const avgR = rSum / wSum
        const avgG = gSum / wSum
        const avgB = bSum / wSum
        const avgY = ySum / wSum
        const mixY = cy + (avgY - cy) * lumaStrength
        const scale = cy > 1e-3 ? mixY / cy : 1
        const nextR = cr * scale
        const nextG = cg * scale
        const nextB = cb * scale
        output[i] = nextR + (avgR - nextR) * chromaStrength
        output[i + 1] = nextG + (avgG - nextG) * chromaStrength
        output[i + 2] = nextB + (avgB - nextB) * chromaStrength
        output[i + 3] = input[i + 3]
      }
    }
  }
  const mid = new Uint8ClampedArray(src.length)
  pass(src, mid, true)
  pass(mid, data, false)
  return image
}

let glState: {
  gl: WebGLRenderingContext
  program: WebGLProgram
  canvas: HTMLCanvasElement | OffscreenCanvas
} | null = null

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null
  return shader
}

function ensureGl(width: number, height: number): typeof glState {
  if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') return null
  if (!glState) {
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : document.createElement('canvas')
    const gl = canvas.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true }) as WebGLRenderingContext | null
    if (!gl) return null
    const vs = compile(gl, gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 v;void main(){v=p*0.5+0.5;gl_Position=vec4(p,0.0,1.0);}')
    const fs = compile(gl, gl.FRAGMENT_SHADER, `
      precision mediump float;
      varying vec2 v;
      uniform sampler2D uTex;
      uniform vec2 uTexel;
      uniform float uLuma;
      uniform float uChroma;
      uniform float uRadius;
      uniform vec2 uDir;
      float luma(vec3 c){return dot(c, vec3(0.2126,0.7152,0.0722));}
      void main(){
        vec4 c = texture2D(uTex, v);
        float cy = luma(c.rgb);
        float lumaSigma = 8.0 + uLuma * 28.0;
        float chromaSigma = 10.0 + uChroma * 36.0;
        vec3 sum = vec3(0.0);
        float ySum = 0.0;
        float wSum = 0.0;
        for (int k = -2; k <= 2; k++) {
          float fk = float(k);
          if (abs(fk) > uRadius + 0.1) continue;
          vec2 uv = v + uDir * uTexel * fk;
          vec3 n = texture2D(uTex, uv).rgb;
          float ny = luma(n);
          float spatial = exp(-(fk * fk) / 2.0);
          float dy = (ny - cy) * 255.0;
          float lumaW = spatial * exp(-(dy * dy) / (2.0 * lumaSigma * lumaSigma));
          vec3 d = (n - c.rgb) * 255.0;
          float chromaW = spatial * exp(-dot(d, d) / (2.0 * chromaSigma * chromaSigma * 8.0));
          float w = uLuma * lumaW + uChroma * chromaW + 0.000001;
          sum += n * w;
          ySum += ny * w;
          wSum += w;
        }
        vec3 avg = sum / wSum;
        float avgY = ySum / wSum;
        float mixY = cy + (avgY - cy) * uLuma;
        float scale = cy > 0.001 ? mixY / cy : 1.0;
        vec3 lifted = c.rgb * scale;
        vec3 outc = lifted + (avg - lifted) * uChroma;
        gl_FragColor = vec4(outc, c.a);
      }
    `)
    if (!vs || !fs) return null
    const program = gl.createProgram()
    if (!program) return null
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    glState = { gl, program, canvas }
  }
  glState.canvas.width = width
  glState.canvas.height = height
  glState.gl.viewport(0, 0, width, height)
  return glState
}

function denoiseWebGl(image: ImageData, settings: DenoiseSettings): boolean {
  const state = ensureGl(image.width, image.height)
  if (!state) return false
  const { gl, program } = state
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, image.width, image.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, image.data)
  gl.useProgram(program)
  const loc = gl.getAttribLocation(program, 'p')
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  gl.uniform1i(gl.getUniformLocation(program, 'uTex'), 0)
  gl.uniform2f(gl.getUniformLocation(program, 'uTexel'), 1 / image.width, 1 / image.height)
  gl.uniform1f(gl.getUniformLocation(program, 'uLuma'), settings.luma)
  gl.uniform1f(gl.getUniformLocation(program, 'uChroma'), settings.chroma)
  gl.uniform1f(gl.getUniformLocation(program, 'uRadius'), settings.luma > 0.66 || settings.chroma > 0.66 ? 2 : 1)
  const draw = (dx: number, dy: number) => {
    gl.uniform2f(gl.getUniformLocation(program, 'uDir'), dx, dy)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  draw(1, 0)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, state.canvas as TexImageSource)
  draw(0, 1)
  const pixels = new Uint8Array(image.data.length)
  gl.readPixels(0, 0, image.width, image.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  // WebGL reads bottom-up.
  for (let y = 0; y < image.height; y += 1) {
    const src = (image.height - 1 - y) * image.width * 4
    image.data.set(pixels.subarray(src, src + image.width * 4), y * image.width * 4)
  }
  gl.deleteTexture(texture)
  return true
}

export function applyDenoiseToCanvas(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  settings: DenoiseSettings,
): void {
  if (!denoiseActive(settings) || width <= 0 || height <= 0) return
  const image = ctx.getImageData(0, 0, width, height)
  if (!denoiseWebGl(image, settings)) denoiseImageData(image, settings)
  ctx.putImageData(image, 0, 0)
}

export function denoiseClipImage(image: ImageData, settings: DenoiseSettings): void {
  if (!denoiseActive(settings)) return
  if (!denoiseWebGl(image, settings)) denoiseImageData(image, settings)
}

export function noiseVariance(image: ImageData): number {
  const { data } = image
  let sum = 0
  let sumSq = 0
  let count = 0
  for (let i = 0; i < data.length; i += 4) {
    const y = lumaOf(data[i], data[i + 1], data[i + 2])
    sum += y
    sumSq += y * y
    count += 1
  }
  if (count === 0) return 0
  const mean = sum / count
  return sumSq / count - mean * mean
}
