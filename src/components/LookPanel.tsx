import { useRef } from 'react'
import { analyzeAutoAdjust, gradeFromAutoAdjust } from '../lib/autoAdjust'
import { cloneGrade, DEFAULT_GRADE, sanitizeLook, type ClipLook, type ColorWheel, type EffectType } from '../lib/clipLook'
import { parseCubeLut } from '../lib/cubeLut'
import { LAYOUT_PRESETS, type LayoutPresetId } from '../lib/layoutPresets'
import { useProjectStore } from '../store/projectStore'
import type { TimelineClip } from '../types'

function lookOf(clip: TimelineClip): ClipLook {
  return sanitizeLook(clip.look) ?? {}
}

export function LookPanel({ clip }: { clip: TimelineClip }) {
  const updateClip = useProjectStore((state) => state.updateClip)
  const copyGradeToSelection = useProjectStore((state) => state.copyGradeToSelection)
  const applyLayoutPreset = useProjectStore((state) => state.applyLayoutPreset)
  const addAdjustmentLayer = useProjectStore((state) => state.addAdjustmentLayer)
  const assets = useProjectStore((state) => state.assets)
  const playhead = useProjectStore((state) => state.playhead)
  const lutInput = useRef<HTMLInputElement>(null)
  const look = lookOf(clip)
  const grade = cloneGrade(look.grade)
  const visual = clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'generated' || clip.kind === 'adjustment'

  const patchLook = (next: ClipLook) => updateClip(clip.id, { look: sanitizeLook(next) })

  if (!visual && clip.kind !== 'text') return null

  return (
    <section className="group" data-testid="look-panel">
      <h3>Colour and compositing</h3>
      {visual ? (
        <>
          <label className="field" htmlFor="grade-exposure">
            Exposure
            <input id="grade-exposure" name="grade-exposure" data-testid="grade-exposure" type="range" min={-2} max={2} step={0.05} value={grade.exposure} onChange={(event) => patchLook({ ...look, grade: { ...grade, exposure: Number(event.target.value) } })} />
          </label>
          <label className="field" htmlFor="grade-contrast">
            Contrast
            <input id="grade-contrast" name="grade-contrast" type="range" min={-1} max={1} step={0.05} value={grade.contrast} onChange={(event) => patchLook({ ...look, grade: { ...grade, contrast: Number(event.target.value) } })} />
          </label>
          <label className="field" htmlFor="grade-temperature">
            Temperature
            <input id="grade-temperature" name="grade-temperature" data-testid="grade-temperature" type="range" min={-1} max={1} step={0.05} value={grade.temperature} onChange={(event) => patchLook({ ...look, grade: { ...grade, temperature: Number(event.target.value) } })} />
          </label>
          <label className="field" htmlFor="grade-tint">
            Tint
            <input id="grade-tint" name="grade-tint" type="range" min={-1} max={1} step={0.05} value={grade.tint} onChange={(event) => patchLook({ ...look, grade: { ...grade, tint: Number(event.target.value) } })} />
          </label>
          <label className="field" htmlFor="grade-highlights">
            Highlights
            <input id="grade-highlights" name="grade-highlights" type="range" min={-1} max={1} step={0.05} value={grade.highlights} onChange={(event) => patchLook({ ...look, grade: { ...grade, highlights: Number(event.target.value) } })} />
          </label>
          <label className="field" htmlFor="grade-shadows">
            Shadows
            <input id="grade-shadows" name="grade-shadows" type="range" min={-1} max={1} step={0.05} value={grade.shadows} onChange={(event) => patchLook({ ...look, grade: { ...grade, shadows: Number(event.target.value) } })} />
          </label>
          <label className="field" htmlFor="grade-saturation">
            Saturation
            <input id="grade-saturation" name="grade-saturation" type="range" min={-1} max={1} step={0.05} value={grade.saturation} onChange={(event) => patchLook({ ...look, grade: { ...grade, saturation: Number(event.target.value) } })} />
          </label>
          <label className="field" htmlFor="curve-mid">
            Curve midpoint
            <input id="curve-mid" name="curve-mid" data-testid="curve-mid" type="range" min={0} max={1} step={0.01} value={grade.curve.find((point) => Math.abs(point.x - 0.5) < 0.02)?.y ?? 0.5} onChange={(event) => patchLook({ ...look, grade: { ...grade, curve: [{ x: 0, y: 0 }, { x: 0.5, y: Number(event.target.value) }, { x: 1, y: 1 }] } })} />
          </label>
          <Wheel label="Lift" wheel={grade.lift} onChange={(lift) => patchLook({ ...look, grade: { ...grade, lift } })} />
          <Wheel label="Gamma" wheel={grade.gamma} onChange={(gamma) => patchLook({ ...look, grade: { ...grade, gamma } })} />
          <Wheel label="Gain" wheel={grade.gain} onChange={(gain) => patchLook({ ...look, grade: { ...grade, gain } })} />
          <Wheel label="Offset" wheel={grade.offset} onChange={(offset) => patchLook({ ...look, grade: { ...grade, offset } })} />
          <div className="field-pair">
            <button type="button" className="btn" data-testid="reset-grade" onClick={() => patchLook({ ...look, grade: undefined })}>Reset grade</button>
            <button type="button" className="btn" data-testid="copy-grade" onClick={() => copyGradeToSelection()}>Copy grade</button>
          </div>
          <button
            type="button"
            className="btn"
            data-testid="auto-adjust"
            onClick={() => {
              const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="preview-canvas"]')
              const ctx = canvas?.getContext('2d')
              if (!canvas || !ctx) return
              const result = analyzeAutoAdjust(ctx.getImageData(0, 0, canvas.width, canvas.height))
              patchLook({ ...look, grade: gradeFromAutoAdjust(grade, result) })
            }}
          >
            Auto adjust
          </button>
          <input ref={lutInput} id="lut-file" name="lut-file" type="file" accept=".cube,text/plain" hidden onChange={(event) => {
            const file = event.target.files?.[0]
            if (!file) return
            void file.text().then((text) => {
              const lut = parseCubeLut(text)
              patchLook({ ...look, grade: { ...grade, lutSize: lut.size, lut: lut.data, lutIntensity: 1 } })
            }).catch(() => undefined)
            event.target.value = ''
          }} />
          <label className="field" htmlFor="lut-intensity">
            LUT intensity
            <input id="lut-intensity" name="lut-intensity" type="range" min={0} max={1} step={0.05} value={grade.lutIntensity} onChange={(event) => patchLook({ ...look, grade: { ...grade, lutIntensity: Number(event.target.value) } })} />
          </label>
          <button type="button" className="btn" data-testid="import-lut" onClick={() => lutInput.current?.click()}>Import .cube LUT</button>
          <label className="field" htmlFor="blend-mode">
            Blend mode
            <select id="blend-mode" name="blend-mode" data-testid="blend-mode" value={look.blendMode ?? 'normal'} onChange={(event) => patchLook({ ...look, blendMode: event.target.value as ClipLook['blendMode'] })}>
              <option value="normal">Normal</option>
              <option value="multiply">Multiply</option>
              <option value="screen">Screen</option>
              <option value="overlay">Overlay</option>
              <option value="darken">Darken</option>
              <option value="lighten">Lighten</option>
              <option value="add">Add</option>
              <option value="difference">Difference</option>
            </select>
          </label>
          <label className="field">
            <input type="checkbox" checked={Boolean(look.chroma?.enabled)} onChange={(event) => patchLook({ ...look, chroma: { enabled: event.target.checked, color: look.chroma?.color ?? '#00ff00', similarity: look.chroma?.similarity ?? 0.35, smoothness: look.chroma?.smoothness ?? 0.12, spill: look.chroma?.spill ?? 0.25 } })} />
            Chroma key
          </label>
          {look.chroma?.enabled ? (
            <>
              <input aria-label="Key colour" type="color" value={look.chroma.color} onChange={(event) => patchLook({ ...look, chroma: { ...look.chroma!, color: event.target.value } })} />
              <label className="field" htmlFor="chroma-similarity">Similarity<input id="chroma-similarity" name="chroma-similarity" type="range" min={0} max={1} step={0.01} value={look.chroma.similarity} onChange={(event) => patchLook({ ...look, chroma: { ...look.chroma!, similarity: Number(event.target.value) } })} /></label>
              <label className="field" htmlFor="chroma-smooth">Smoothness<input id="chroma-smooth" name="chroma-smooth" type="range" min={0} max={1} step={0.01} value={look.chroma.smoothness} onChange={(event) => patchLook({ ...look, chroma: { ...look.chroma!, smoothness: Number(event.target.value) } })} /></label>
              <label className="field" htmlFor="chroma-spill">Spill<input id="chroma-spill" name="chroma-spill" type="range" min={0} max={1} step={0.01} value={look.chroma.spill} onChange={(event) => patchLook({ ...look, chroma: { ...look.chroma!, spill: Number(event.target.value) } })} /></label>
            </>
          ) : null}
          <label className="field">
            <input type="checkbox" checked={Boolean(look.luma?.enabled)} onChange={(event) => patchLook({ ...look, luma: { enabled: event.target.checked, mode: look.luma?.mode ?? 'bright', threshold: look.luma?.threshold ?? 0.85, softness: look.luma?.softness ?? 0.08, invert: false, showMatte: false } })} />
            Luma key
          </label>
          {look.luma?.enabled ? (
            <>
              <select aria-label="Luma key mode" value={look.luma.mode} onChange={(event) => patchLook({ ...look, luma: { ...look.luma!, mode: event.target.value === 'dark' ? 'dark' : 'bright' } })}>
                <option value="bright">Key out bright</option>
                <option value="dark">Key out dark</option>
              </select>
              <label className="field" htmlFor="luma-threshold">Threshold<input id="luma-threshold" name="luma-threshold" type="range" min={0} max={1} step={0.01} value={look.luma.threshold} onChange={(event) => patchLook({ ...look, luma: { ...look.luma!, threshold: Number(event.target.value) } })} /></label>
              <label className="field"><input type="checkbox" checked={look.luma.showMatte} onChange={(event) => patchLook({ ...look, luma: { ...look.luma!, showMatte: event.target.checked } })} /> Show matte</label>
            </>
          ) : null}
          <label className="field">
            <input type="checkbox" data-testid="mask-enabled" checked={Boolean(look.mask?.enabled)} onChange={(event) => patchLook({ ...look, mask: { enabled: event.target.checked, shape: 'ellipse', x: 0.5, y: 0.5, w: 0.6, h: 0.6, rotation: 0, feather: 0.08, invert: false } })} />
            Shape mask
          </label>
          {look.mask?.enabled ? (
            <>
              <select aria-label="Mask shape" value={look.mask.shape} onChange={(event) => patchLook({ ...look, mask: { ...look.mask!, shape: event.target.value as 'rect' | 'ellipse' | 'linear' } })}>
                <option value="rect">Rectangle</option>
                <option value="ellipse">Ellipse</option>
                <option value="linear">Linear</option>
              </select>
              <label className="field" htmlFor="mask-feather">Feather<input id="mask-feather" name="mask-feather" type="range" min={0} max={0.4} step={0.01} value={look.mask.feather} onChange={(event) => patchLook({ ...look, mask: { ...look.mask!, feather: Number(event.target.value) } })} /></label>
              <label className="field"><input type="checkbox" checked={look.mask.invert} onChange={(event) => patchLook({ ...look, mask: { ...look.mask!, invert: event.target.checked } })} /> Invert mask</label>
            </>
          ) : null}
          <label className="field">
            <input type="checkbox" checked={Boolean(look.region?.enabled)} onChange={(event) => patchLook({ ...look, region: { enabled: event.target.checked, mode: 'blur', shape: 'ellipse', x: 0.5, y: 0.5, w: 0.28, h: 0.28, strength: 0.7, feather: 0.08 } })} />
            Blur or pixelate region
          </label>
          {look.region?.enabled ? (
            <>
              <select aria-label="Region mode" value={look.region.mode} onChange={(event) => patchLook({ ...look, region: { ...look.region!, mode: event.target.value === 'pixelate' ? 'pixelate' : 'blur' } })}>
                <option value="blur">Blur</option>
                <option value="pixelate">Pixelate</option>
              </select>
              <label className="field" htmlFor="region-x">Region X<input id="region-x" name="region-x" type="range" min={0} max={1} step={0.01} value={look.region.x} onChange={(event) => patchLook({ ...look, region: { ...look.region!, x: Number(event.target.value) } })} /></label>
              <label className="field" htmlFor="region-strength">Strength<input id="region-strength" name="region-strength" type="range" min={0} max={1} step={0.05} value={look.region.strength} onChange={(event) => patchLook({ ...look, region: { ...look.region!, strength: Number(event.target.value) } })} /></label>
            </>
          ) : null}
          <label className="field" htmlFor="effect-add">
            Add effect
            <select id="effect-add" name="effect-add" data-testid="effect-add" defaultValue="" onChange={(event) => {
              const type = event.target.value as EffectType
              if (!type) return
              patchLook({ ...look, effects: [...(look.effects ?? []), { id: `fx_${Date.now()}`, type, enabled: true, amount: 0.45 }] })
              event.target.value = ''
            }}>
              <option value="">Choose</option>
              <option value="blur">Blur</option>
              <option value="sharpen">Sharpen</option>
              <option value="glow">Glow</option>
              <option value="vignette">Vignette</option>
              <option value="grain">Grain</option>
              <option value="mosaic">Mosaic</option>
            </select>
          </label>
          {(look.effects ?? []).map((effect, index) => (
            <div key={effect.id} className="field-pair">
              <label className="field">{effect.type}
                <input type="range" min={0} max={1} step={0.05} value={effect.amount} onChange={(event) => {
                  const effects = [...(look.effects ?? [])]
                  effects[index] = { ...effect, amount: Number(event.target.value) }
                  patchLook({ ...look, effects })
                }} />
              </label>
              <button type="button" className="btn" onClick={() => patchLook({ ...look, effects: (look.effects ?? []).filter((item) => item.id !== effect.id) })}>Remove</button>
              <button type="button" className="btn" disabled={index === 0} onClick={() => {
                const effects = [...(look.effects ?? [])]
                ;[effects[index - 1], effects[index]] = [effects[index], effects[index - 1]]
                patchLook({ ...look, effects })
              }}>Up</button>
            </div>
          ))}
          <label className="field" htmlFor="corner-radius">
            Corner radius
            <input id="corner-radius" name="corner-radius" data-testid="corner-radius" type="range" min={0} max={0.4} step={0.01} value={look.style?.radius ?? 0} onChange={(event) => patchLook({ ...look, style: { radius: Number(event.target.value), borderWidth: look.style?.borderWidth ?? 0, borderColor: look.style?.borderColor ?? '#ffffff', shadowColor: '#000000', shadowBlur: look.style?.shadowBlur ?? 0.04, shadowX: 0.01, shadowY: 0.02, shadowOpacity: look.style?.shadowOpacity ?? 0 } })} />
          </label>
          <label className="field" htmlFor="border-width">
            Border
            <input id="border-width" name="border-width" type="range" min={0} max={0.04} step={0.002} value={look.style?.borderWidth ?? 0} onChange={(event) => patchLook({ ...look, style: { radius: look.style?.radius ?? 0, borderWidth: Number(event.target.value), borderColor: look.style?.borderColor ?? '#ffffff', shadowColor: '#000000', shadowBlur: look.style?.shadowBlur ?? 0, shadowX: 0, shadowY: 0, shadowOpacity: look.style?.shadowOpacity ?? 0 } })} />
          </label>
          <label className="field" htmlFor="shadow-opacity">
            Shadow
            <input id="shadow-opacity" name="shadow-opacity" type="range" min={0} max={1} step={0.05} value={look.style?.shadowOpacity ?? 0} onChange={(event) => patchLook({ ...look, style: { radius: look.style?.radius ?? 0, borderWidth: look.style?.borderWidth ?? 0, borderColor: '#ffffff', shadowColor: '#000000', shadowBlur: 0.05, shadowX: 0.01, shadowY: 0.02, shadowOpacity: Number(event.target.value) } })} />
          </label>
          <label className="field">
            <input type="checkbox" data-testid="corner-pin" checked={Boolean(look.cornerPin?.enabled)} onChange={(event) => patchLook({ ...look, cornerPin: { enabled: event.target.checked, tl: [0, 0], tr: [1, 0], br: [1, 1], bl: [0, 1] } })} />
            Corner pin
          </label>
          {look.cornerPin?.enabled ? (
            <label className="field" htmlFor="pin-tr-x">
              Top-right X
              <input id="pin-tr-x" name="pin-tr-x" data-testid="pin-tr-x" type="range" min={0.4} max={1.4} step={0.01} value={look.cornerPin.tr[0]} onChange={(event) => patchLook({ ...look, cornerPin: { ...look.cornerPin!, tr: [Number(event.target.value), look.cornerPin!.tr[1]] } })} />
            </label>
          ) : null}
          <button type="button" className="btn" onClick={() => patchLook({ ...look, cornerPin: undefined })}>Reset corner pin</button>
        </>
      ) : (
        <label className="field" htmlFor="text-blend">
          Blend mode
          <select id="text-blend" name="text-blend" value={look.blendMode ?? 'normal'} onChange={(event) => patchLook({ ...look, blendMode: event.target.value as ClipLook['blendMode'] })}>
            <option value="normal">Normal</option>
            <option value="multiply">Multiply</option>
            <option value="screen">Screen</option>
            <option value="overlay">Overlay</option>
          </select>
        </label>
      )}
      <label className="field" htmlFor="layout-preset">
        Layout preset
        <select id="layout-preset" name="layout-preset" data-testid="layout-preset" defaultValue="" onChange={(event) => {
          if (event.target.value) applyLayoutPreset(event.target.value as LayoutPresetId)
        }}>
          <option value="">Choose</option>
          {LAYOUT_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
        </select>
      </label>
      <button type="button" className="btn" data-testid="add-adjustment" onClick={() => addAdjustmentLayer()}>Add adjustment layer</button>
      <p className="hint">Playhead {playhead.toFixed(2)}s. Grades stay on this device.</p>
      <span hidden>{assets.length}</span>
    </section>
  )
}

function Wheel({ label, wheel, onChange }: { label: string; wheel: ColorWheel; onChange: (wheel: ColorWheel) => void }) {
  return (
    <div className="field">
      <span>{label}</span>
      <canvas
        width={84}
        height={84}
        aria-label={`${label} colour wheel`}
        data-testid={`wheel-${label.toLowerCase()}`}
        tabIndex={0}
        onPointerDown={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          const x = ((event.clientX - rect.left) / rect.width) * 2 - 1
          const y = ((event.clientY - rect.top) / rect.height) * 2 - 1
          onChange({ ...wheel, r: Math.max(-1, Math.min(1, x)), b: Math.max(-1, Math.min(1, -x)), g: Math.max(-1, Math.min(1, -y)) })
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') onChange({ ...wheel, r: wheel.r - 0.05 })
          if (event.key === 'ArrowRight') onChange({ ...wheel, r: wheel.r + 0.05 })
          if (event.key === 'ArrowUp') onChange({ ...wheel, g: wheel.g + 0.05 })
          if (event.key === 'ArrowDown') onChange({ ...wheel, g: wheel.g - 0.05 })
        }}
        ref={(node) => {
          if (!node) return
          const ctx = node.getContext('2d')
          if (!ctx) return
          const gradient = ctx.createRadialGradient(42, 42, 4, 42, 42, 40)
          gradient.addColorStop(0, '#888')
          gradient.addColorStop(1, '#222')
          ctx.fillStyle = gradient
          ctx.beginPath()
          ctx.arc(42, 42, 40, 0, Math.PI * 2)
          ctx.fill()
          ctx.fillStyle = '#fff'
          ctx.beginPath()
          ctx.arc(42 + wheel.r * 28, 42 - wheel.g * 28, 4, 0, Math.PI * 2)
          ctx.fill()
        }}
      />
      <input aria-label={`${label} master`} type="range" min={-1} max={1} step={0.02} value={wheel.master} onChange={(event) => onChange({ ...wheel, master: Number(event.target.value) })} />
      <button type="button" className="btn btn-quiet" onClick={() => onChange({ r: 0, g: 0, b: 0, master: 0 })}>Reset {label}</button>
    </div>
  )
}

export function BackgroundControls() {
  const background = useProjectStore((state) => state.background)
  const setBackground = useProjectStore((state) => state.setBackground)
  const assets = useProjectStore((state) => state.assets)
  return (
    <section className="group" data-testid="background-controls">
      <h3>Canvas background</h3>
      <label className="field" htmlFor="background-mode">
        Fill
        <select id="background-mode" name="background-mode" data-testid="background-mode" value={background.mode} onChange={(event) => setBackground({ ...background, mode: event.target.value as typeof background.mode })}>
          <option value="black">Black</option>
          <option value="color">Colour</option>
          <option value="blur">Blurred clip</option>
          <option value="image">Image</option>
        </select>
      </label>
      {background.mode === 'color' ? (
        <input aria-label="Background colour" type="color" value={background.color} onChange={(event) => setBackground({ ...background, color: event.target.value })} />
      ) : null}
      {background.mode === 'image' ? (
        <select aria-label="Background image" value={background.imageAssetId ?? ''} onChange={(event) => setBackground({ ...background, imageAssetId: event.target.value || undefined })}>
          <option value="">Choose image</option>
          {assets.filter((asset) => asset.kind === 'image').map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
        </select>
      ) : null}
    </section>
  )
}

void DEFAULT_GRADE
