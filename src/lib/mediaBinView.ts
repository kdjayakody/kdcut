import type { MediaAsset, MediaKind, TimelineClip } from '../types'
import { clipLabelFor } from './labels'
import { assetUsageCounts } from './assetUsage'

/** How the Media Bin orders what it shows. */
export type BinSort = 'name' | 'added' | 'duration' | 'kind'

/** Which kinds the Media Bin shows: everything, or one of them. */
export type BinKind = 'all' | MediaKind
export type BinUsage = 'all' | 'used' | 'unused'

export interface BinView {
  /** The text a file name has to contain, ignoring case. */
  query: string
  sort: BinSort
  kind: BinKind
  usage: BinUsage
  label: string
}

export const DEFAULT_BIN_VIEW: BinView = { query: '', sort: 'added', kind: 'all', usage: 'all', label: 'all' }

const SORTS: BinSort[] = ['name', 'added', 'duration', 'kind']
const KINDS: BinKind[] = ['all', 'video', 'audio', 'image']
const USAGES: BinUsage[] = ['all', 'used', 'unused']
const KIND_ORDER: Record<MediaKind, number> = { video: 0, audio: 1, image: 2 }
const STORAGE_KEY = 'kdcut.mediaBinView'

/** The assets the bin shows: the kind and the search text narrow them, then the sort orders them. */
export function binAssets(assets: MediaAsset[], view: BinView, clips: TimelineClip[] = []): MediaAsset[] {
  const needle = view.query.trim().toLowerCase()
  const usage = assetUsageCounts(clips)
  const kept = assets.filter((asset) => {
    if (view.kind !== 'all' && asset.kind !== view.kind) return false
    if (needle !== '' && !asset.name.toLowerCase().includes(needle)) return false
    const count = usage.get(asset.id) ?? 0
    if (view.usage === 'used' && count === 0) return false
    if (view.usage === 'unused' && count > 0) return false
    if (view.label === 'none' && asset.labelColor) return false
    if (view.label !== 'all' && view.label !== 'none' && asset.labelColor !== view.label) return false
    return true
  })
  return kept.sort(bySort(view.sort))
}

function bySort(sort: BinSort): (a: MediaAsset, b: MediaAsset) => number {
  if (sort === 'name') return (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  if (sort === 'duration') return (a, b) => a.duration - b.duration || a.name.localeCompare(b.name)
  if (sort === 'kind') return (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name)
  // `added` is the order the bin holds them in, which is the order they were imported.
  return () => 0
}

/** Whether the view hides nothing: what the empty state offers to go back to. */
export function isNarrowed(view: BinView): boolean {
  return view.kind !== 'all' || view.query.trim() !== '' || view.usage !== 'all' || view.label !== 'all'
}

/** The saved view, or the default one when nothing was saved or what was saved is not a view. */
export function loadBinView(): BinView {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_BIN_VIEW
    const saved = JSON.parse(raw) as Partial<BinView>
    return {
      query: typeof saved.query === 'string' ? saved.query : DEFAULT_BIN_VIEW.query,
      sort: SORTS.includes(saved.sort as BinSort) ? (saved.sort as BinSort) : DEFAULT_BIN_VIEW.sort,
      kind: KINDS.includes(saved.kind as BinKind) ? (saved.kind as BinKind) : DEFAULT_BIN_VIEW.kind,
      usage: USAGES.includes(saved.usage as BinUsage) ? (saved.usage as BinUsage) : DEFAULT_BIN_VIEW.usage,
      label: typeof saved.label === 'string' && (saved.label === 'all' || saved.label === 'none' || clipLabelFor(saved.label))
        ? saved.label
        : DEFAULT_BIN_VIEW.label,
    }
  } catch {
    return DEFAULT_BIN_VIEW
  }
}

export function saveBinView(view: BinView): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(view))
  } catch {
    // A browser that refuses storage still gets the bin, it just forgets the choice.
  }
}
