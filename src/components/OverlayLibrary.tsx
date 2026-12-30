import { useMemo, useState } from 'react'
import { CAPTION_STYLES } from '../lib/captionStyles'
import { loadLocalFonts } from '../lib/fonts'
import { searchSounds } from '../lib/sounds'
import { searchStickers, SHAPE_LIBRARY } from '../lib/stickers'
import { listDeviceVoices } from '../lib/tts'
import { useProjectStore } from '../store/projectStore'

export function OverlayLibrary() {
  const [tab, setTab] = useState<'stickers' | 'sounds' | 'captions' | 'voice'>('stickers')
  const [query, setQuery] = useState('')
  const [language, setLanguage] = useState('english')
  const [voiceText, setVoiceText] = useState('Hello from KDCut')
  const [speed, setSpeed] = useState(1)
  const [pitch, setPitch] = useState(1)
  const captionStyleId = useProjectStore((state) => state.captionStyleId)
  const addSticker = useProjectStore((state) => state.addSticker)
  const addShape = useProjectStore((state) => state.addShape)
  const addBundledSound = useProjectStore((state) => state.addBundledSound)
  const generateCaptions = useProjectStore((state) => state.generateCaptions)
  const importSrtText = useProjectStore((state) => state.importSrtText)
  const exportSrtText = useProjectStore((state) => state.exportSrtText)
  const setCaptionStyle = useProjectStore((state) => state.setCaptionStyle)
  const generateVoiceover = useProjectStore((state) => state.generateVoiceover)
  const selectedClipId = useProjectStore((state) => state.selectedClipId)
  const stickers = useMemo(() => searchStickers(query), [query])
  const sounds = useMemo(() => searchSounds(query), [query])
  const voices = listDeviceVoices()

  return (
    <section className="overlay-library" data-testid="overlay-library">
      <div className="media-kinds" role="tablist" aria-label="Library">
        {(['stickers', 'sounds', 'captions', 'voice'] as const).map((item) => (
          <button key={item} type="button" className="btn btn-quiet" role="tab" aria-selected={tab === item} onClick={() => setTab(item)}>
            {item === 'stickers' ? 'Stickers' : item === 'sounds' ? 'Sounds' : item === 'captions' ? 'Captions' : 'Voice'}
          </button>
        ))}
      </div>
      {tab !== 'captions' && tab !== 'voice' ? (
        <input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" aria-label="Search library" />
      ) : null}
      {tab === 'stickers' ? (
        <div className="library-grid">
          {SHAPE_LIBRARY.filter((shape) => shape.name.toLowerCase().includes(query.toLowerCase())).map((shape) => (
            <button key={shape.id} type="button" className="btn" onClick={() => addShape(shape.id)}>{shape.name}</button>
          ))}
          {stickers.map((sticker) => (
            <button key={sticker.id} type="button" className="btn" data-testid={`sticker-${sticker.id}`} onClick={() => void addSticker(sticker.id)}>
              {sticker.name}
            </button>
          ))}
          <label className="btn">
            Import sticker
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (!file) return
                void useProjectStore.getState().importFiles([file]).then(() => {
                  const asset = useProjectStore.getState().assets.at(-1)
                  if (asset) useProjectStore.getState().addAssetToTimeline(asset.id)
                })
              }}
            />
          </label>
        </div>
      ) : null}
      {tab === 'sounds' ? (
        <div className="library-grid">
          {sounds.map((sound) => (
            <button
              key={sound.id}
              type="button"
              className="btn"
              data-testid={`sound-${sound.id}`}
              onClick={() => void addBundledSound(sound.id)}
              onMouseEnter={() => {
                const audio = new Audio()
                void import('../lib/sounds').then(async ({ loadSoundBlob }) => {
                  audio.src = URL.createObjectURL(await loadSoundBlob(sound))
                  void audio.play().catch(() => undefined)
                })
              }}
            >
              {sound.name}
            </button>
          ))}
        </div>
      ) : null}
      {tab === 'captions' ? (
        <div className="library-stack">
          <label className="field">
            Language
            <select value={language} onChange={(event) => setLanguage(event.target.value)}>
              <option value="english">English</option>
              <option value="sinhala">Sinhala</option>
              <option value="tamil">Tamil</option>
            </select>
          </label>
          <button type="button" className="btn btn-primary" data-testid="generate-captions" onClick={() => void generateCaptions(language)}>
            Generate offline captions
          </button>
          <label className="field">
            Caption style
            <select data-testid="caption-style" value={captionStyleId} onChange={(event) => setCaptionStyle(event.target.value)}>
              {CAPTION_STYLES.map((style) => (
                <option key={style.id} value={style.id}>{style.label}</option>
              ))}
            </select>
          </label>
          <label className="btn">
            Import SRT
            <input
              type="file"
              accept=".srt,text/plain"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (!file) return
                void file.text().then((text) => importSrtText(text))
              }}
            />
          </label>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const blob = new Blob([exportSrtText()], { type: 'text/plain' })
              const url = URL.createObjectURL(blob)
              const link = document.createElement('a')
              link.href = url
              link.download = 'captions.srt'
              link.click()
              URL.revokeObjectURL(url)
            }}
          >
            Export SRT
          </button>
        </div>
      ) : null}
      {tab === 'voice' ? (
        <div className="library-stack">
          <p className="hint">
            Device voices stay on this computer. Local voices are marked.
            {voices.filter((voice) => voice.local).length === 0 ? ' No local system voices were listed.' : ''}
          </p>
          <ul className="hint">
            {voices.slice(0, 6).map((voice) => (
              <li key={voice.id}>{voice.name} ({voice.lang}) {voice.local ? '· local' : '· not local'}</li>
            ))}
          </ul>
          <textarea className="input" rows={3} value={voiceText} onChange={(event) => setVoiceText(event.target.value)} />
          <label className="field">Speed
            <input type="number" min={0.5} max={2} step={0.1} value={speed} onChange={(event) => setSpeed(Number(event.target.value))} />
          </label>
          <label className="field">Pitch
            <input type="number" min={0.6} max={1.8} step={0.1} value={pitch} onChange={(event) => setPitch(Number(event.target.value))} />
          </label>
          <button type="button" className="btn btn-primary" data-testid="generate-voiceover" onClick={() => void generateVoiceover(voiceText, { speed, pitch })}>
            Generate voiceover
          </button>
          <button type="button" className="btn" onClick={() => void generateVoiceover(voiceText, { speed, pitch, replaceClipId: selectedClipId ?? undefined })}>
            Regenerate selected clip
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => void loadLocalFonts()}>Load local fonts</button>
        </div>
      ) : null}
    </section>
  )
}
