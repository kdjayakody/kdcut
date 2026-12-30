import { connectChannelMode, createLimiter, type ChannelMode } from '../lib/audioMix'
import { clampEq, connectCompressor, connectEq, DEFAULT_COMPRESSOR, effectKey } from '../lib/audioEffects'
import { emptyMeter, meterFromChannels, type MeterReading } from '../lib/meters'
import { composeTimelineFrame, type ComposeOptions, type FrameSource } from '../lib/composeFrame'
import { loadMediaBlob } from '../lib/idb'
import { reverseAudioBuffer, reverseCacheKey, reversedBufferOffset } from '../lib/reverseAudio'
import { clipPreservePitch, clipSpeed } from '../lib/clipSpeed'
import { timeStretchBuffer } from '../lib/timeStretch'
import { sourceTimeForClip } from '../lib/transform'
import { clipMixGain } from '../lib/audioMixGraph'
import type { MediaAsset, TimelineClip, TimelineTransition, Track } from '../types'

interface ClipAudioGraph {
  source: MediaElementAudioSourceNode
  gain: GainNode
  mode: ChannelMode
  mapped: AudioNode
  effects: string
}

interface ReverseVoice {
  source: AudioBufferSourceNode
  startedAt: number
  offset: number
}

function disposeMediaElement(el: HTMLMediaElement): void {
  el.pause()
  el.removeAttribute('src')
  el.load()
}

export class MediaRuntime {
  private videos = new Map<string, HTMLVideoElement>()
  private audios = new Map<string, HTMLAudioElement>()
  private images = new Map<string, HTMLImageElement>()
  /** Last decoded frame per video clip, drawn while a seek is in flight (reversed clips seek every frame). */
  private lastFrames = new Map<string, HTMLCanvasElement>()
  private audioCtx: AudioContext | null = null
  private graphs = new Map<string, ClipAudioGraph>()
  private trackNodes = new Map<string, AudioNode>()
  private trackEffectKeys = new Map<string, string>()
  private master: GainNode | null = null
  private limiter: DynamicsCompressorNode | null = null
  private streamDest: MediaStreamAudioDestinationNode | null = null
  private analyserL: AnalyserNode | null = null
  private analyserR: AnalyserNode | null = null
  private meterSplit: ChannelSplitterNode | null = null
  private decoded = new Map<string, AudioBuffer>()
  private reversed = new Map<string, AudioBuffer>()
  private stretchedReverse = new Map<string, AudioBuffer>()
  private decodeJobs = new Map<string, Promise<AudioBuffer | null>>()
  private reverseVoices = new Map<string, ReverseVoice>()
  private transitions: TimelineTransition[] = []
  private composeOptions: ComposeOptions = {}

  private ensureClipMedia(clip: TimelineClip, asset: MediaAsset): void {
    if (asset.kind === 'video') {
      const existing = this.videos.get(clip.id)
      if (!existing || existing.src !== asset.objectUrl) {
        if (existing) disposeMediaElement(existing)
        const video = document.createElement('video')
        video.src = asset.objectUrl
        video.playsInline = true
        video.preload = 'auto'
        video.preservesPitch = true
        video.crossOrigin = 'anonymous'
        this.videos.set(clip.id, video)
      }
      return
    }

    if (asset.kind === 'audio') {
      const existing = this.audios.get(clip.id)
      if (!existing || existing.src !== asset.objectUrl) {
        if (existing) disposeMediaElement(existing)
        const audio = document.createElement('audio')
        audio.src = asset.objectUrl
        audio.preload = 'auto'
        audio.preservesPitch = true
        this.audios.set(clip.id, audio)
      }
      return
    }

    if (asset.kind === 'image') {
      const existing = this.images.get(asset.id)
      if (!existing || existing.src !== asset.objectUrl) {
        const image = new Image()
        image.src = asset.objectUrl
        this.images.set(asset.id, image)
      }
    }
  }

  private pruneRemoved(clips: TimelineClip[], assets: MediaAsset[]): void {
    const clipIds = new Set(clips.map((clip) => clip.id))
    for (const [id, video] of this.videos) {
      if (!clipIds.has(id)) {
        disposeMediaElement(video)
        this.videos.delete(id)
      }
    }
    for (const [id, audio] of this.audios) {
      if (!clipIds.has(id)) {
        disposeMediaElement(audio)
        this.audios.delete(id)
        this.stopReverseVoice(id)
      }
    }
    for (const id of [...this.reverseVoices.keys()]) {
      if (!clipIds.has(id)) this.stopReverseVoice(id)
    }

    const assetIds = new Set(assets.map((asset) => asset.id))
    for (const id of this.images.keys()) {
      if (!assetIds.has(id)) {
        this.images.delete(id)
      }
    }
  }

  private ensureAudio(): AudioContext | null {
    if (typeof AudioContext === 'undefined') return null
    if (!this.audioCtx) {
      // Creating or resuming a context before the user interacts logs an autoplay warning.
      const activation = typeof navigator !== 'undefined' ? navigator.userActivation : undefined
      if (activation && !activation.hasBeenActive) return null
      this.audioCtx = new AudioContext()
      this.master = this.audioCtx.createGain()
      this.limiter = createLimiter(this.audioCtx)
      this.master.connect(this.limiter)
      this.limiter.connect(this.audioCtx.destination)
      this.attachMeter(this.audioCtx, this.limiter)
    }
    const activation = typeof navigator !== 'undefined' ? navigator.userActivation : undefined
    if (this.audioCtx.state === 'suspended' && (!activation || activation.hasBeenActive)) {
      void this.audioCtx.resume().catch(() => undefined)
    }
    return this.audioCtx
  }

  private ensureTrackGraphs(tracks: Track[]): void {
    const ctx = this.ensureAudio()
    if (!ctx || !this.master) return
    for (const track of tracks) {
      const key = `${effectKey(track.eq, track.compressor)}:${track.gain ?? 1}:${track.pan ?? 0}`
      if (this.trackNodes.has(track.id) && this.trackEffectKeys.get(track.id) === key) continue
      const input = ctx.createGain()
      input.gain.value = Number.isFinite(track.gain) ? Math.min(2, Math.max(0, track.gain ?? 1)) : 1
      const eqed = connectEq(ctx, input, clampEq(track.eq))
      const compressed = connectCompressor(ctx, eqed, track.compressor ?? DEFAULT_COMPRESSOR)
      const panner = ctx.createStereoPanner()
      panner.pan.value = Number.isFinite(track.pan) ? Math.min(1, Math.max(-1, track.pan ?? 0)) : 0
      compressed.connect(panner)
      panner.connect(this.master)
      this.trackNodes.set(track.id, input)
      this.trackEffectKeys.set(track.id, key)
    }
  }

  private graphFor(clip: TimelineClip, element: HTMLMediaElement): ClipAudioGraph | null {
    const ctx = this.ensureAudio()
    if (!ctx || !this.master) return null
    const mode = clip.channels ?? 'stereo'
    const existing = this.graphs.get(clip.id)
    const effects = effectKey(clip.eq, clip.compressor)
    if (existing && existing.mode === mode && existing.effects === effects) return existing
    if (existing) {
      try { existing.mapped.disconnect() } catch { /* already disconnected */ }
      try { existing.gain.disconnect() } catch { /* already disconnected */ }
    }
    try {
      const source = existing?.source ?? ctx.createMediaElementSource(element)
      const mapped = connectChannelMode(ctx, source, mode)
      const eqed = connectEq(ctx, mapped, clampEq(clip.eq))
      const compressed = connectCompressor(ctx, eqed, clip.compressor ?? DEFAULT_COMPRESSOR)
      const gain = ctx.createGain()
      compressed.connect(gain)
      const track = this.trackNodes.get(clip.trackId)
      gain.connect(track ?? this.master)
      const graph = { source, gain, mode, mapped, effects }
      this.graphs.set(clip.id, graph)
      element.volume = 1
      return graph
    } catch {
      return existing ?? null
    }
  }

  private stopReverseVoice(clipId: string): void {
    const voice = this.reverseVoices.get(clipId)
    if (!voice) return
    try { voice.source.stop() } catch { /* already stopped */ }
    try { voice.source.disconnect() } catch { /* already disconnected */ }
    this.reverseVoices.delete(clipId)
  }

  private stopAllReverseVoices(): void {
    for (const id of [...this.reverseVoices.keys()]) this.stopReverseVoice(id)
  }

  private async decodeAsset(asset: MediaAsset): Promise<AudioBuffer | null> {
    const cached = this.decoded.get(asset.id)
    if (cached) return cached
    const pending = this.decodeJobs.get(asset.id)
    if (pending) return pending
    const job = (async () => {
      const ctx = this.ensureAudio()
      if (!ctx) return null
      try {
        const stored = await loadMediaBlob(asset.id)
        const blob = stored?.blob ?? await fetch(asset.objectUrl).then((response) => response.blob())
        if (!blob) return null
        const copy = await blob.arrayBuffer()
        const buffer = await ctx.decodeAudioData(copy.slice(0))
        this.decoded.set(asset.id, buffer)
        return buffer
      } catch {
        return null
      } finally {
        this.decodeJobs.delete(asset.id)
      }
    })()
    this.decodeJobs.set(asset.id, job)
    return job
  }

  private reversedBuffer(assetId: string, buffer: AudioBuffer): AudioBuffer | null {
    const ctx = this.audioCtx
    if (!ctx) return null
    const key = reverseCacheKey(assetId, buffer.sampleRate)
    const cached = this.reversed.get(key)
    if (cached) return cached
    const reversed = reverseAudioBuffer(ctx, buffer)
    this.reversed.set(key, reversed)
    return reversed
  }

  private syncReverseVoice(
    clip: TimelineClip,
    asset: MediaAsset,
    sourceTime: number,
    playing: boolean,
    graph: ClipAudioGraph | null,
  ): void {
    if (!playing || !graph || !this.audioCtx) {
      this.stopReverseVoice(clip.id)
      return
    }
    const buffer = this.decoded.get(asset.id)
    if (!buffer) {
      void this.decodeAsset(asset)
      this.stopReverseVoice(clip.id)
      return
    }
    let reversed = this.reversedBuffer(asset.id, buffer)
    if (!reversed) {
      this.stopReverseVoice(clip.id)
      return
    }
    const speed = clipSpeed(clip)
    // Buffer sources change pitch with playbackRate, so stretch the reversed audio instead when pitch should stay natural.
    const keepPitch = clipPreservePitch(clip) && Math.abs(speed - 1) > 1e-4
    if (keepPitch) {
      const key = reverseCacheKey(asset.id, reversed.sampleRate) + ':' + speed
      let stretched = this.stretchedReverse.get(key)
      if (!stretched) {
        stretched = timeStretchBuffer(this.audioCtx, reversed, speed)
        this.stretchedReverse.set(key, stretched)
      }
      reversed = stretched
    }
    const offset = reversedBufferOffset(reversed.duration, keepPitch ? sourceTime / speed : sourceTime)
    const existing = this.reverseVoices.get(clip.id)
    if (existing) {
      const elapsed = this.audioCtx.currentTime - existing.startedAt
      if (Math.abs(existing.offset + elapsed - offset) < 0.08) return
      this.stopReverseVoice(clip.id)
    }
    try {
      const source = this.audioCtx.createBufferSource()
      source.buffer = reversed
      source.playbackRate.value = keepPitch ? 1 : speed
      source.connect(graph.gain)
      source.start(0, Math.min(offset, Math.max(0, reversed.duration - 0.001)))
      this.reverseVoices.set(clip.id, {
        source,
        startedAt: this.audioCtx.currentTime,
        offset,
      })
    } catch {
      this.stopReverseVoice(clip.id)
    }
  }

  private attachMeter(ctx: AudioContext, input: AudioNode): void {
    this.meterSplit = ctx.createChannelSplitter(2)
    this.analyserL = ctx.createAnalyser()
    this.analyserR = ctx.createAnalyser()
    this.analyserL.fftSize = 2048
    this.analyserR.fftSize = 2048
    input.connect(this.meterSplit)
    this.meterSplit.connect(this.analyserL, 0)
    this.meterSplit.connect(this.analyserR, 1)
  }

  readMeter(): MeterReading {
    if (!this.analyserL || !this.analyserR) return emptyMeter()
    const left = new Float32Array(this.analyserL.fftSize)
    const right = new Float32Array(this.analyserR.fftSize)
    this.analyserL.getFloatTimeDomainData(left)
    this.analyserR.getFloatTimeDomainData(right)
    return meterFromChannels(left, right)
  }

  async captureMixedAudio(): Promise<MediaStreamTrack[]> {
    const ctx = this.ensureAudio()
    if (!ctx || !this.limiter) return []
    if (!this.streamDest) {
      this.streamDest = ctx.createMediaStreamDestination()
      this.limiter.connect(this.streamDest)
    }
    return this.streamDest.stream.getAudioTracks()
  }

  sync(
    clips: TimelineClip[],
    assets: MediaAsset[],
    playhead: number,
    playing: boolean,
    masterVolume: number,
    muted: boolean,
    playbackRate = 1,
    tracks: Track[] = [],
    transitions: TimelineTransition[] = [],
  ): void {
    const assetMap = new Map(assets.map((asset) => [asset.id, asset]))
    this.transitions = transitions
    this.ensureTrackGraphs(tracks)
    this.pruneRemoved(clips, assets)

    const activeMedia = new Set<string>()

    for (const clip of clips) {
      if (!clip.assetId) continue
      const asset = assetMap.get(clip.assetId)
      if (!asset) continue

      this.ensureClipMedia(clip, asset)

      const localTime = sourceTimeForClip(clip, playhead)
      const active = playhead >= clip.start && playhead < clip.start + clip.duration
      const volume = clipMixGain(clip, clips, playhead, tracks, transitions, masterVolume, muted)

      if (asset.kind === 'video') {
        const video = this.videos.get(clip.id)
        if (!video) continue
        const graph = this.graphFor(clip, video)
        if (graph) graph.gain.gain.value = Math.max(0, volume)
        else video.volume = Math.max(0, Math.min(1, volume))
        if (active) {
          activeMedia.add(`v:${clip.id}`)
          const reverse = (playing && playbackRate < 0) || Boolean(clip.reversed)
          const targetRate = (playbackRate > 0 ? playbackRate : 1) * clipSpeed(clip)
          video.preservesPitch = clipPreservePitch(clip)
          if (video.playbackRate !== targetRate) video.playbackRate = targetRate
          const threshold = playing && !reverse ? 0.18 * Math.max(1, playbackRate) : 0.001
          if (
            Math.abs(video.currentTime - localTime) > threshold &&
            !(reverse && video.seeking)
          ) {
            try {
              video.currentTime = Math.max(0, localTime)
            } catch {
              // Ignore seek errors while metadata is loading.
            }
          }
          const shouldPlay = playing && !reverse && playbackRate > 0
          if (shouldPlay && video.paused) {
            void video.play().catch(() => undefined)
          }
          if (!shouldPlay && !video.paused) video.pause()
          if (reverse) {
            this.syncReverseVoice(clip, asset, localTime, playing && playbackRate > 0, graph)
          } else {
            this.stopReverseVoice(clip.id)
          }
        } else {
          this.stopReverseVoice(clip.id)
        }
      }

      if (asset.kind === 'audio') {
        const audio = this.audios.get(clip.id)
        if (!audio) continue
        const graph = this.graphFor(clip, audio)
        if (graph) graph.gain.gain.value = Math.max(0, volume)
        else audio.volume = Math.max(0, Math.min(1, volume))
        if (active) {
          activeMedia.add(`a:${clip.id}`)
          const reverse = (playing && playbackRate < 0) || Boolean(clip.reversed)
          const targetRate = (playbackRate > 0 ? playbackRate : 1) * clipSpeed(clip)
          audio.preservesPitch = clipPreservePitch(clip)
          if (audio.playbackRate !== targetRate) audio.playbackRate = targetRate
          const threshold = playing && !reverse ? 0.18 * Math.max(1, playbackRate) : 0.001
          if (
            Math.abs(audio.currentTime - localTime) > threshold &&
            !(reverse && audio.seeking)
          ) {
            try {
              audio.currentTime = Math.max(0, localTime)
            } catch {
              // Ignore seek errors while metadata is loading.
            }
          }
          const shouldPlay = playing && !reverse && playbackRate > 0
          if (shouldPlay && audio.paused) {
            void audio.play().catch(() => undefined)
          }
          if (!shouldPlay && !audio.paused) audio.pause()
          if (reverse) {
            this.syncReverseVoice(clip, asset, localTime, playing && playbackRate > 0, graph)
          } else {
            this.stopReverseVoice(clip.id)
          }
        } else {
          this.stopReverseVoice(clip.id)
        }
      }
    }

    for (const [id, video] of this.videos) {
      if (!activeMedia.has(`v:${id}`) && !video.paused) video.pause()
    }
    for (const [id, audio] of this.audios) {
      if (!activeMedia.has(`a:${id}`) && !audio.paused) audio.pause()
    }
    for (const id of [...this.reverseVoices.keys()]) {
      if (!activeMedia.has(`v:${id}`) && !activeMedia.has(`a:${id}`)) this.stopReverseVoice(id)
    }
  }

  setComposeOptions(options: ComposeOptions): void {
    this.composeOptions = options
  }

  draw(
    ctx: CanvasRenderingContext2D,
    clips: TimelineClip[],
    assets: MediaAsset[],
    playhead: number,
    width: number,
    height: number,
    tracks: Track[] = [],
    decodedFrames?: Map<string, CanvasImageSource>,
    options: ComposeOptions = {},
  ): void {
    const frames = new Map<string, FrameSource>()
    const images = new Map<string, FrameSource>()
    for (const clip of clips) {
      if (clip.kind !== 'video') continue
      const decoded = decodedFrames?.get(clip.id)
      if (decoded) {
        frames.set(clip.id, decoded as FrameSource)
        continue
      }
      const video = this.videos.get(clip.id)
      if (video && video.readyState >= 2 && video.videoWidth > 0 && !video.seeking) {
        frames.set(clip.id, video)
        this.rememberFrame(clip.id, video)
      } else {
        const cached = this.lastFrames.get(clip.id)
        if (cached && cached.width > 0 && cached.height > 0) frames.set(clip.id, cached)
        else if (video && video.readyState >= 2 && video.videoWidth > 0) frames.set(clip.id, video)
      }
    }
    for (const asset of assets) {
      if (asset.kind !== 'image') continue
      const image = this.images.get(asset.id)
      if (image && image.complete) images.set(asset.id, image)
    }
    composeTimelineFrame(
      ctx,
      clips,
      assets,
      playhead,
      width,
      height,
      tracks,
      frames,
      images,
      { transitions: options.transitions ?? this.transitions, transparent: options.transparent ?? this.composeOptions.transparent },
    )
  }

  async waitForFrame(
    clips: TimelineClip[],
    assets: MediaAsset[],
    playhead: number,
    timeoutMs = 5000,
  ): Promise<void> {
    const assetMap = new Map(assets.map((asset) => [asset.id, asset]))
    const pending: Array<Promise<void>> = []

    const waitForEvent = (target: EventTarget, events: string[]) =>
      new Promise<void>((resolve) => {
        let settled = false
        const done = () => {
          if (settled) return
          settled = true
          globalThis.clearTimeout(timer)
          for (const event of events) target.removeEventListener(event, done)
          resolve()
        }
        const timer = globalThis.setTimeout(done, timeoutMs)
        for (const event of events) target.addEventListener(event, done, { once: true })
      })

    for (const clip of clips) {
      if (playhead < clip.start || playhead >= clip.start + clip.duration) continue
      if (!clip.assetId) continue
      const asset = assetMap.get(clip.assetId)
      if (!asset) continue

      if (clip.kind === 'video') {
        const video = this.videos.get(clip.id)
        if (!video || video.error) continue
        const localTime = Math.max(0, sourceTimeForClip(clip, playhead))
        pending.push(
          (async () => {
            if (video.readyState < 2 && !video.error) {
              await waitForEvent(video, ['loadeddata', 'canplay', 'error'])
            }
            if (video.error) return
            const targetTime = Number.isFinite(video.duration)
              ? Math.min(localTime, video.duration)
              : localTime
            if (!video.seeking && Math.abs(video.currentTime - targetTime) > 0.001) {
              try {
                video.currentTime = targetTime
              } catch {
                return
              }
            }
            if (video.seeking && !video.error) {
              await waitForEvent(video, ['seeked', 'error'])
            }
          })(),
        )
      }

      if (clip.kind === 'image') {
        const image = this.images.get(asset.id)
        if (image && !image.complete) {
          pending.push(waitForEvent(image, ['load', 'error']))
        }
      }

      if (clip.reversed && (clip.kind === 'video' || clip.kind === 'audio') && asset.kind !== 'image') {
        pending.push(this.decodeAsset(asset).then(() => undefined))
      }
    }

    if (pending.length > 0) {
      await Promise.all(pending)
    }
  }

  private rememberFrame(clipId: string, video: HTMLVideoElement): void {
    if (typeof document === 'undefined' || video.videoWidth <= 0 || video.videoHeight <= 0) return
    let canvas = this.lastFrames.get(clipId)
    if (!canvas) {
      canvas = document.createElement('canvas')
      this.lastFrames.set(clipId, canvas)
    }
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
    }
    const cacheCtx = canvas.getContext('2d')
    if (!cacheCtx) return
    try {
      cacheCtx.drawImage(video, 0, 0, canvas.width, canvas.height)
    } catch {
      // Keep the previous cached frame if the current frame cannot be copied.
    }
  }

  getMediaElements(): Array<HTMLMediaElement> {
    return [...this.videos.values(), ...this.audios.values()]
  }

  getImageElements(): HTMLImageElement[] {
    return [...this.images.values()]
  }

  dispose(): void {
    for (const video of this.videos.values()) {
      disposeMediaElement(video)
    }
    for (const audio of this.audios.values()) {
      disposeMediaElement(audio)
    }
    this.videos.clear()
    this.audios.clear()
    this.images.clear()
    this.lastFrames.clear()
    this.graphs.clear()
    this.trackNodes.clear()
    this.trackEffectKeys.clear()
    this.stopAllReverseVoices()
    this.decoded.clear()
    this.reversed.clear()
    this.stretchedReverse.clear()
    this.decodeJobs.clear()
    this.streamDest = null
    this.analyserL = null
    this.analyserR = null
    this.meterSplit = null
    this.master = null
    this.limiter = null
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined)
      this.audioCtx = null
    }
  }
}

export const mediaRuntime = new MediaRuntime()
