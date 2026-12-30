export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'add' | 'difference'
export type MaskShape = 'rect' | 'ellipse' | 'linear'
export type KeyMode = 'dark' | 'bright'
export type RegionMode = 'blur' | 'pixelate'
export type BackgroundMode = 'black' | 'color' | 'blur' | 'image'

export interface CurvePoint {
  x: number
  y: number
}

export interface ColorWheel {
  r: number
  g: number
  b: number
  master: number
}

export interface ColorGrade {
  exposure: number
  contrast: number
  temperature: number
  tint: number
  highlights: number
  shadows: number
  hue: number
  saturation: number
  lightness: number
  curve: CurvePoint[]
  lutSize: number
  lut: number[]
  lutIntensity: number
  lift: ColorWheel
  gamma: ColorWheel
  gain: ColorWheel
  offset: ColorWheel
}

export interface ChromaKey {
  enabled: boolean
  color: string
  similarity: number
  smoothness: number
  spill: number
}

export interface LumaKey {
  enabled: boolean
  mode: KeyMode
  threshold: number
  softness: number
  invert: boolean
  showMatte: boolean
}

export interface ShapeMask {
  enabled: boolean
  shape: MaskShape
  x: number
  y: number
  w: number
  h: number
  rotation: number
  feather: number
  invert: boolean
}

export interface RegionEffect {
  enabled: boolean
  mode: RegionMode
  shape: 'rect' | 'ellipse'
  x: number
  y: number
  w: number
  h: number
  strength: number
  feather: number
}

export type EffectType = 'blur' | 'sharpen' | 'glow' | 'vignette' | 'grain' | 'mosaic'

export interface ClipEffect {
  id: string
  type: EffectType
  enabled: boolean
  amount: number
}

export interface ClipStyle {
  radius: number
  borderWidth: number
  borderColor: string
  shadowColor: string
  shadowBlur: number
  shadowX: number
  shadowY: number
  shadowOpacity: number
}

export interface CornerPin {
  enabled: boolean
  tl: [number, number]
  tr: [number, number]
  br: [number, number]
  bl: [number, number]
}

export interface ClipLook {
  grade?: ColorGrade
  chroma?: ChromaKey
  luma?: LumaKey
  mask?: ShapeMask
  region?: RegionEffect
  effects?: ClipEffect[]
  style?: ClipStyle
  cornerPin?: CornerPin
  blendMode?: BlendMode
}

export interface CanvasBackground {
  mode: BackgroundMode
  color: string
  imageAssetId?: string
  blur: number
}

export const BLEND_MODES: BlendMode[] = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'add', 'difference']
export const EFFECT_TYPES: EffectType[] = ['blur', 'sharpen', 'glow', 'vignette', 'grain', 'mosaic']

export const DEFAULT_WHEEL: ColorWheel = { r: 0, g: 0, b: 0, master: 0 }

export const DEFAULT_GRADE: ColorGrade = {
  exposure: 0,
  contrast: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
  hue: 0,
  saturation: 0,
  lightness: 0,
  curve: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
  lutSize: 0,
  lut: [],
  lutIntensity: 1,
  lift: { ...DEFAULT_WHEEL },
  gamma: { ...DEFAULT_WHEEL },
  gain: { ...DEFAULT_WHEEL },
  offset: { ...DEFAULT_WHEEL },
}

export const DEFAULT_BACKGROUND: CanvasBackground = { mode: 'black', color: '#05060a', blur: 0.45 }

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function wheel(value: unknown): ColorWheel {
  const source = value && typeof value === 'object' ? value as Partial<ColorWheel> : {}
  return {
    r: num(source.r, 0, -1, 1),
    g: num(source.g, 0, -1, 1),
    b: num(source.b, 0, -1, 1),
    master: num(source.master, 0, -1, 1),
  }
}

export function sanitizeGrade(value: unknown): ColorGrade | undefined {
  if (!value || typeof value !== 'object') return undefined
  const source = value as Partial<ColorGrade>
  const curve = Array.isArray(source.curve)
    ? source.curve
      .filter((point) => point && Number.isFinite(point.x) && Number.isFinite(point.y))
      .map((point) => ({ x: num(point.x, 0, 0, 1), y: num(point.y, 0, 0, 1) }))
      .sort((a, b) => a.x - b.x)
    : DEFAULT_GRADE.curve
  const lutSize = Math.round(num(source.lutSize, 0, 0, 33))
  const lut = Array.isArray(source.lut) ? source.lut.filter((item) => Number.isFinite(item)).slice(0, lutSize ** 3 * 3) : []
  return {
    exposure: num(source.exposure, 0, -4, 4),
    contrast: num(source.contrast, 0, -1, 1),
    temperature: num(source.temperature, 0, -1, 1),
    tint: num(source.tint, 0, -1, 1),
    highlights: num(source.highlights, 0, -1, 1),
    shadows: num(source.shadows, 0, -1, 1),
    hue: num(source.hue, 0, -180, 180),
    saturation: num(source.saturation, 0, -1, 1),
    lightness: num(source.lightness, 0, -1, 1),
    curve: curve.length >= 2 ? curve : DEFAULT_GRADE.curve.map((point) => ({ ...point })),
    lutSize: lut.length === lutSize ** 3 * 3 ? lutSize : 0,
    lut: lut.length === lutSize ** 3 * 3 ? lut : [],
    lutIntensity: num(source.lutIntensity, 1, 0, 1),
    lift: wheel(source.lift),
    gamma: wheel(source.gamma),
    gain: wheel(source.gain),
    offset: wheel(source.offset),
  }
}

export function gradeIsIdentity(grade: ColorGrade | undefined): boolean {
  if (!grade) return true
  const wheelFlat = (item: ColorWheel) => item.r === 0 && item.g === 0 && item.b === 0 && item.master === 0
  const curveFlat = grade.curve.length === 2 && grade.curve[0].x === 0 && grade.curve[0].y === 0 && grade.curve[1].x === 1 && grade.curve[1].y === 1
  return grade.exposure === 0 && grade.contrast === 0 && grade.temperature === 0 && grade.tint === 0
    && grade.highlights === 0 && grade.shadows === 0 && grade.hue === 0 && grade.saturation === 0 && grade.lightness === 0
    && curveFlat && grade.lutSize === 0 && wheelFlat(grade.lift) && wheelFlat(grade.gamma) && wheelFlat(grade.gain) && wheelFlat(grade.offset)
}

export function sanitizeLook(value: unknown): ClipLook | undefined {
  if (!value || typeof value !== 'object') return undefined
  const source = value as ClipLook
  const look: ClipLook = {}
  const grade = sanitizeGrade(source.grade)
  if (grade && !gradeIsIdentity(grade)) look.grade = grade
  if (source.chroma?.enabled) {
    look.chroma = {
      enabled: true,
      color: typeof source.chroma.color === 'string' ? source.chroma.color : '#00ff00',
      similarity: num(source.chroma.similarity, 0.4, 0, 1),
      smoothness: num(source.chroma.smoothness, 0.1, 0, 1),
      spill: num(source.chroma.spill, 0.2, 0, 1),
    }
  }
  if (source.luma?.enabled) {
    look.luma = {
      enabled: true,
      mode: source.luma.mode === 'bright' ? 'bright' : 'dark',
      threshold: num(source.luma.threshold, 0.2, 0, 1),
      softness: num(source.luma.softness, 0.1, 0, 1),
      invert: Boolean(source.luma.invert),
      showMatte: Boolean(source.luma.showMatte),
    }
  }
  if (source.mask?.enabled) {
    look.mask = {
      enabled: true,
      shape: source.mask.shape === 'ellipse' || source.mask.shape === 'linear' ? source.mask.shape : 'rect',
      x: num(source.mask.x, 0.5, 0, 1),
      y: num(source.mask.y, 0.5, 0, 1),
      w: num(source.mask.w, 0.6, 0.02, 2),
      h: num(source.mask.h, 0.6, 0.02, 2),
      rotation: num(source.mask.rotation, 0, -360, 360),
      feather: num(source.mask.feather, 0.05, 0, 1),
      invert: Boolean(source.mask.invert),
    }
  }
  if (source.region?.enabled) {
    look.region = {
      enabled: true,
      mode: source.region.mode === 'pixelate' ? 'pixelate' : 'blur',
      shape: source.region.shape === 'ellipse' ? 'ellipse' : 'rect',
      x: num(source.region.x, 0.5, 0, 1),
      y: num(source.region.y, 0.5, 0, 1),
      w: num(source.region.w, 0.3, 0.02, 1),
      h: num(source.region.h, 0.3, 0.02, 1),
      strength: num(source.region.strength, 0.6, 0, 1),
      feather: num(source.region.feather, 0.08, 0, 1),
    }
  }
  if (Array.isArray(source.effects)) {
    look.effects = source.effects
      .filter((effect) => effect && EFFECT_TYPES.includes(effect.type))
      .map((effect, index) => ({
        id: typeof effect.id === 'string' ? effect.id : `fx_${index}`,
        type: effect.type,
        enabled: effect.enabled !== false,
        amount: num(effect.amount, 0.4, 0, 1),
      }))
    if (look.effects.length === 0) delete look.effects
  }
  if (source.style) {
    const style = source.style
    const next: ClipStyle = {
      radius: num(style.radius, 0, 0, 0.5),
      borderWidth: num(style.borderWidth, 0, 0, 0.08),
      borderColor: typeof style.borderColor === 'string' ? style.borderColor : '#ffffff',
      shadowColor: typeof style.shadowColor === 'string' ? style.shadowColor : '#000000',
      shadowBlur: num(style.shadowBlur, 0, 0, 0.2),
      shadowX: num(style.shadowX, 0, -0.2, 0.2),
      shadowY: num(style.shadowY, 0, -0.2, 0.2),
      shadowOpacity: num(style.shadowOpacity, 0, 0, 1),
    }
    if (next.radius > 0 || next.borderWidth > 0 || next.shadowOpacity > 0) look.style = next
  }
  if (source.cornerPin?.enabled) {
    const pin = source.cornerPin
    const point = (value: unknown, fallback: [number, number]): [number, number] => {
      if (!Array.isArray(value) || value.length < 2) return fallback
      return [num(value[0], fallback[0], -0.5, 1.5), num(value[1], fallback[1], -0.5, 1.5)]
    }
    look.cornerPin = {
      enabled: true,
      tl: point(pin.tl, [0, 0]),
      tr: point(pin.tr, [1, 0]),
      br: point(pin.br, [1, 1]),
      bl: point(pin.bl, [0, 1]),
    }
  }
  if (source.blendMode && BLEND_MODES.includes(source.blendMode) && source.blendMode !== 'normal') {
    look.blendMode = source.blendMode
  }
  return Object.keys(look).length > 0 ? look : undefined
}

export function sanitizeBackground(value: unknown): CanvasBackground {
  if (!value || typeof value !== 'object') return { ...DEFAULT_BACKGROUND }
  const source = value as Partial<CanvasBackground>
  const mode: BackgroundMode = source.mode === 'color' || source.mode === 'blur' || source.mode === 'image' ? source.mode : 'black'
  return {
    mode,
    color: typeof source.color === 'string' ? source.color : DEFAULT_BACKGROUND.color,
    imageAssetId: typeof source.imageAssetId === 'string' ? source.imageAssetId : undefined,
    blur: num(source.blur, DEFAULT_BACKGROUND.blur, 0, 1),
  }
}

export function cloneGrade(grade: ColorGrade | undefined): ColorGrade {
  const source = grade ?? DEFAULT_GRADE
  return {
    ...source,
    curve: source.curve.map((point) => ({ ...point })),
    lut: [...source.lut],
    lift: { ...source.lift },
    gamma: { ...source.gamma },
    gain: { ...source.gain },
    offset: { ...source.offset },
  }
}

export function lookActive(look: ClipLook | undefined): boolean {
  return Boolean(look && Object.keys(look).length > 0)
}
