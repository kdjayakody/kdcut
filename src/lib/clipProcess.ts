import type { ChromaKey, ClipEffect, ClipLook, ClipStyle, LumaKey, RegionEffect, ShapeMask } from './clipLook'
import { applyGrade } from './colorGrade'
import { warpCornerPin } from './cornerPin'

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function parseHex(color: string): [number, number, number] {
  const hex = color.replace('#', '')
  const full = hex.length === 3 ? hex.split('').map((part) => part + part).join('') : hex.padEnd(6, '0')
  return [parseInt(full.slice(0, 2), 16) || 0, parseInt(full.slice(2, 4), 16) || 0, parseInt(full.slice(4, 6), 16) || 0]
}

function lumaOf(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function applyChromaKey(image: ImageData, key: ChromaKey): void {
  const [kr, kg, kb] = parseHex(key.color)
  const { data } = image
  for (let i = 0; i < data.length; i += 4) {
    const dr = data[i] - kr
    const dg = data[i + 1] - kg
    const db = data[i + 2] - kb
    const dist = Math.sqrt(dr * dr + dg * dg + db * db) / 441.67
    const edge0 = key.similarity
    const edge1 = Math.min(1, key.similarity + Math.max(0.001, key.smoothness))
    const alpha = clamp01((dist - edge0) / (edge1 - edge0))
    data[i + 3] = Math.round(data[i + 3] * alpha)
    if (key.spill > 0 && alpha < 1) {
      const spill = key.spill * (1 - alpha)
      const maxOther = Math.max(data[i], data[i + 2])
      if (kg >= kr && kg >= kb) data[i + 1] = Math.round(data[i + 1] * (1 - spill) + maxOther * spill)
    }
  }
}

export function applyLumaKey(image: ImageData, key: LumaKey): void {
  const { data } = image
  for (let i = 0; i < data.length; i += 4) {
    const y = lumaOf(data[i], data[i + 1], data[i + 2]) / 255
    const soft = Math.max(0.001, key.softness)
    let alpha = key.mode === 'dark'
      ? clamp01((y - key.threshold) / soft)
      : clamp01((key.threshold - y) / soft + 1)
    if (key.mode === 'bright') alpha = clamp01((key.threshold - y) / soft)
    if (key.invert) alpha = 1 - alpha
    if (key.showMatte) {
      const matte = Math.round(alpha * 255)
      data[i] = matte
      data[i + 1] = matte
      data[i + 2] = matte
      data[i + 3] = 255
    } else {
      data[i + 3] = Math.round(data[i + 3] * alpha)
    }
  }
}

function maskAlpha(mask: ShapeMask, x: number, y: number, width: number, height: number): number {
  const cx = mask.x * width
  const cy = mask.y * height
  const rad = (mask.rotation * Math.PI) / 180
  const dx = x - cx
  const dy = y - cy
  const lx = dx * Math.cos(rad) + dy * Math.sin(rad)
  const ly = -dx * Math.sin(rad) + dy * Math.cos(rad)
  const hw = (mask.w * width) / 2
  const hh = (mask.h * height) / 2
  const feather = Math.max(0.5, mask.feather * Math.min(width, height))
  let inside = 0
  if (mask.shape === 'ellipse') {
    const nx = lx / Math.max(1, hw)
    const ny = ly / Math.max(1, hh)
    const d = Math.sqrt(nx * nx + ny * ny)
    inside = clamp01((1 - d) * Math.min(hw, hh) / feather + 0.5)
  } else if (mask.shape === 'linear') {
    inside = clamp01(0.5 - ly / feather)
  } else {
    const ax = hw - Math.abs(lx)
    const ay = hh - Math.abs(ly)
    inside = clamp01(Math.min(ax, ay) / feather + 0.5)
  }
  return mask.invert ? 1 - inside : inside
}

export function applyShapeMask(image: ImageData, mask: ShapeMask): void {
  const { width, height, data } = image
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4
      data[i + 3] = Math.round(data[i + 3] * maskAlpha(mask, x + 0.5, y + 0.5, width, height))
    }
  }
}

function boxBlur(image: ImageData, radius: number): void {
  if (radius < 1) return
  const { width, height, data } = image
  const src = new Uint8ClampedArray(data)
  const span = radius * 2 + 1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      let n = 0
      for (let oy = -radius; oy <= radius; oy += 1) {
        const yy = Math.min(height - 1, Math.max(0, y + oy))
        for (let ox = -radius; ox <= radius; ox += 1) {
          const xx = Math.min(width - 1, Math.max(0, x + ox))
          const i = (yy * width + xx) * 4
          r += src[i]
          g += src[i + 1]
          b += src[i + 2]
          a += src[i + 3]
          n += 1
        }
      }
      const i = (y * width + x) * 4
      data[i] = r / n
      data[i + 1] = g / n
      data[i + 2] = b / n
      data[i + 3] = a / n
    }
  }
  void span
}

export function applyRegion(image: ImageData, region: RegionEffect): void {
  const { width, height, data } = image
  const copy = new Uint8ClampedArray(data)
  const radius = Math.max(1, Math.round(region.strength * 12))
  const block = Math.max(2, Math.round(2 + region.strength * 18))
  const blurred = new ImageData(new Uint8ClampedArray(copy), width, height)
  if (region.mode === 'blur') boxBlur(blurred, radius)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const mask: ShapeMask = {
        enabled: true,
        shape: region.shape,
        x: region.x,
        y: region.y,
        w: region.w,
        h: region.h,
        rotation: 0,
        feather: region.feather,
        invert: false,
      }
      const amount = maskAlpha(mask, x + 0.5, y + 0.5, width, height)
      if (amount <= 0) continue
      const i = (y * width + x) * 4
      let r = copy[i]
      let g = copy[i + 1]
      let b = copy[i + 2]
      if (region.mode === 'pixelate') {
        const bx = Math.min(width - 1, Math.floor(x / block) * block + Math.floor(block / 2))
        const by = Math.min(height - 1, Math.floor(y / block) * block + Math.floor(block / 2))
        const j = (by * width + bx) * 4
        r = copy[j]
        g = copy[j + 1]
        b = copy[j + 2]
      } else {
        r = blurred.data[i]
        g = blurred.data[i + 1]
        b = blurred.data[i + 2]
      }
      data[i] = copy[i] + (r - copy[i]) * amount
      data[i + 1] = copy[i + 1] + (g - copy[i + 1]) * amount
      data[i + 2] = copy[i + 2] + (b - copy[i + 2]) * amount
    }
  }
}

function applyEffect(image: ImageData, effect: ClipEffect): void {
  if (!effect.enabled || effect.amount <= 0) return
  const { width, height, data } = image
  if (effect.type === 'blur') {
    boxBlur(image, Math.max(1, Math.round(effect.amount * 8)))
    return
  }
  if (effect.type === 'mosaic') {
    const block = Math.max(2, Math.round(2 + effect.amount * 22))
    const src = new Uint8ClampedArray(data)
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const bx = Math.min(width - 1, Math.floor(x / block) * block)
        const by = Math.min(height - 1, Math.floor(y / block) * block)
        const i = (y * width + x) * 4
        const j = (by * width + bx) * 4
        data[i] = src[j]
        data[i + 1] = src[j + 1]
        data[i + 2] = src[j + 2]
      }
    }
    return
  }
  if (effect.type === 'sharpen') {
    const src = new Uint8ClampedArray(data)
    const amount = effect.amount
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const i = (y * width + x) * 4
        for (let c = 0; c < 3; c += 1) {
          const center = src[i + c]
          const blur = (src[i + c - 4] + src[i + c + 4] + src[i + c - width * 4] + src[i + c + width * 4]) / 4
          data[i + c] = center + (center - blur) * amount * 1.6
        }
      }
    }
    return
  }
  if (effect.type === 'vignette') {
    const cx = width / 2
    const cy = height / 2
    const maxD = Math.hypot(cx, cy)
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const d = Math.hypot(x - cx, y - cy) / maxD
        const shade = 1 - effect.amount * clamp01((d - 0.35) / 0.65) ** 1.4
        const i = (y * width + x) * 4
        data[i] *= shade
        data[i + 1] *= shade
        data[i + 2] *= shade
      }
    }
    return
  }
  if (effect.type === 'grain') {
    for (let i = 0; i < data.length; i += 4) {
      const n = ((i * 1103515245 + 12345) >>> 16) / 65535 - 0.5
      const delta = n * effect.amount * 48
      data[i] = data[i] + delta
      data[i + 1] = data[i + 1] + delta
      data[i + 2] = data[i + 2] + delta
    }
    return
  }
  if (effect.type === 'glow') {
    const glow = new ImageData(new Uint8ClampedArray(data), width, height)
    boxBlur(glow, Math.max(1, Math.round(effect.amount * 6)))
    for (let i = 0; i < data.length; i += 4) {
      data[i] = Math.min(255, data[i] + glow.data[i] * effect.amount * 0.45)
      data[i + 1] = Math.min(255, data[i + 1] + glow.data[i + 1] * effect.amount * 0.45)
      data[i + 2] = Math.min(255, data[i + 2] + glow.data[i + 2] * effect.amount * 0.45)
    }
  }
}

export function applyClipStyle(image: ImageData, style: ClipStyle): void {
  const { width, height, data } = image
  const radius = style.radius * Math.min(width, height)
  const border = style.borderWidth * Math.min(width, height)
  const [br, bg, bb] = parseHex(style.borderColor)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4
      const dx = Math.min(x, width - 1 - x)
      const dy = Math.min(y, height - 1 - y)
      let alpha = 1
      if (radius > 0 && dx < radius && dy < radius) {
        const dist = Math.hypot(radius - dx, radius - dy)
        alpha = clamp01(radius - dist + 0.5)
      }
      data[i + 3] = Math.round(data[i + 3] * alpha)
      if (border > 0 && alpha > 0 && (dx < border || dy < border || (radius > 0 && dx < radius && dy < radius && Math.hypot(radius - dx, radius - dy) > radius - border))) {
        data[i] = br
        data[i + 1] = bg
        data[i + 2] = bb
        data[i + 3] = Math.max(data[i + 3], Math.round(255 * alpha))
      }
    }
  }
}

export function processClipImage(image: ImageData, look: ClipLook | undefined, denoise?: (image: ImageData) => void): ImageData {
  let next = image
  if (look?.cornerPin?.enabled) next = warpCornerPin(next, look.cornerPin)
  denoise?.(next)
  if (look?.grade) applyGrade(next, look.grade)
  if (look?.effects) {
    for (const effect of look.effects) applyEffect(next, effect)
  }
  if (look?.chroma?.enabled) applyChromaKey(next, look.chroma)
  if (look?.luma?.enabled) applyLumaKey(next, look.luma)
  if (look?.mask?.enabled) applyShapeMask(next, look.mask)
  if (look?.region?.enabled) applyRegion(next, look.region)
  if (look?.style) applyClipStyle(next, look.style)
  return next
}

export function blendComposite(mode: string | undefined): GlobalCompositeOperation {
  switch (mode) {
    case 'multiply': return 'multiply'
    case 'screen': return 'screen'
    case 'overlay': return 'overlay'
    case 'darken': return 'darken'
    case 'lighten': return 'lighten'
    case 'add': return 'lighter'
    case 'difference': return 'difference'
    default: return 'source-over'
  }
}
