export interface SystemCheckLine {
  label: string
  value: string
}

async function codecSupported(kind: 'video' | 'audio', codec: string, encode: boolean): Promise<boolean> {
  try {
    if (kind === 'video') {
      if (encode) {
        if (typeof VideoEncoder === 'undefined') return false
        const result = await VideoEncoder.isConfigSupported({ codec, width: 1280, height: 720, bitrate: 1_000_000 })
        return Boolean(result.supported)
      }
      if (typeof VideoDecoder === 'undefined') return false
      const result = await VideoDecoder.isConfigSupported({ codec })
      return Boolean(result.supported)
    }
    if (encode) {
      if (typeof AudioEncoder === 'undefined') return false
      const result = await AudioEncoder.isConfigSupported({ codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 })
      return Boolean(result.supported)
    }
    if (typeof AudioDecoder === 'undefined') return false
    const result = await AudioDecoder.isConfigSupported({ codec, sampleRate: 48000, numberOfChannels: 2 })
    return Boolean(result.supported)
  } catch {
    return false
  }
}

function yesNo(value: boolean): string {
  return value ? 'yes' : 'no'
}

export async function collectSystemCheck(): Promise<SystemCheckLine[]> {
  const lines: SystemCheckLine[] = []
  const webCodecs = typeof VideoDecoder !== 'undefined' && typeof VideoEncoder !== 'undefined'
  lines.push({ label: 'WebCodecs', value: yesNo(webCodecs) })
  const codecs: Array<{ label: string; kind: 'video' | 'audio'; codec: string }> = [
    { label: 'H.264', kind: 'video', codec: 'avc1.42E01E' },
    { label: 'VP9', kind: 'video', codec: 'vp09.00.10.08' },
    { label: 'AV1', kind: 'video', codec: 'av01.0.04M.08' },
    { label: 'AAC', kind: 'audio', codec: 'mp4a.40.2' },
    { label: 'Opus', kind: 'audio', codec: 'opus' },
  ]
  for (const item of codecs) {
    const decode = await codecSupported(item.kind, item.codec, false)
    const encode = await codecSupported(item.kind, item.codec, true)
    lines.push({ label: item.label, value: `decode ${yesNo(decode)}, encode ${yesNo(encode)}` })
  }
  let webgpu = 'unavailable'
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu
    webgpu = gpu && (await gpu.requestAdapter()) ? 'available' : 'unavailable'
  } catch {
    webgpu = 'unavailable'
  }
  lines.push({ label: 'WebGPU', value: webgpu })
  lines.push({ label: 'crossOriginIsolated', value: yesNo(Boolean(globalThis.crossOriginIsolated)) })
  try {
    const estimate = await navigator.storage?.estimate?.()
    const persisted = await navigator.storage?.persisted?.()
    const usage = estimate?.usage ?? 0
    const quota = estimate?.quota ?? 0
    lines.push({
      label: 'Storage',
      value: `${Math.round(usage / 1_048_576)} MiB used of ${Math.round(quota / 1_048_576)} MiB, persisted ${yesNo(Boolean(persisted))}`,
    })
  } catch {
    lines.push({ label: 'Storage', value: 'unavailable' })
  }
  const sw = typeof navigator.serviceWorker !== 'undefined'
  const ready = sw ? Boolean(await navigator.serviceWorker.getRegistration()) : false
  lines.push({ label: 'Service worker', value: ready ? 'registered' : sw ? 'supported, not registered' : 'unsupported' })
  lines.push({ label: 'Offline', value: navigator.onLine ? 'online' : 'offline' })
  lines.push({ label: 'App', value: 'KDCut 0.1.0' })
  return lines
}

export function formatSystemCheck(lines: SystemCheckLine[]): string {
  return ['KDCut system check', ...lines.map((line) => `${line.label}: ${line.value}`)].join('\n')
}
