# Engine command and snapshot protocol

KDCut talks to the timeline engine with a versioned JSON protocol. The same messages can be applied in process, posted to a worker, or sent through the WebAssembly module.

## Version

Every command and query includes `"v": 1`. If the engine sees another version it returns:

```json
{ "ok": false, "v": 1, "error": "Unsupported engine protocol version 99; this engine speaks version 1." }
```

Saved projects stay on `ProjectSnapshot` version 1. The engine protocol version is independent of that file format.

## Timeline state

```json
{
  "clips": [],
  "tracks": [],
  "markers": [],
  "playhead": 0
}
```

Clip, track and marker objects use the same camelCase fields as the TypeScript types in `src/types.ts`.

## Commands

| Type | Purpose |
| --- | --- |
| `SplitClip` | Split a clip at the playhead. The UI supplies `newClipId`. |
| `TrimClip` | Trim the start or end edge. |
| `MoveClip` / `MoveClips` | Move one clip or a group. |
| `DeleteClips` | Remove clips by id. |
| `AddClip` | Append a clip. |
| `UpdateClip` | Apply an inspector-style patch. |
| `SetClipFade` | Set fade in or fade out. |
| `SetClipLabelColor` | Set or clear clip label colours. |
| `AddMarker` / `UpdateMarker` / `DeleteMarker` | Marker edits. |
| `SetPlayhead` | Clamp the playhead to the seek limit. |
| `PasteClips` / `DuplicateClips` | Insert already-built clips. |
| `ReplaceTimeline` | Restore clips, markers, tracks, playhead, frame rate and in/out points. Used as the inverse of other commands. |
| `AddTrack` / `RemoveTrack` / `ReorderTracks` / `UpdateTrack` | Add, delete, reorder, lock, mute, solo or hide tracks. |
| `RippleDelete` / `RippleTrim` / `CloseGap` | Ripple edits that close gaps on a track. |
| `SetClipTransform` / `ResetClipTransform` | Position, scale, rotation, crop and fit/fill. |
| `ReverseClip` | Play a video or audio clip backwards. |
| `DetachAudio` / `RestoreAudio` | Split embedded video audio onto an audio track. |
| `LinkClips` / `UnlinkClips` | Keep related clips in sync. |
| `InsertClip` / `OverwriteClip` / `AppendClip` | Three-point style timeline placement. Insert splits a clip that spans the insertion point, then pushes later clips right. The UI may supply `newClipIds` for those splits. |
| `SlipClip` / `SlideClip` / `RollTrim` | Trim tools that keep surrounding layout. |
| `PasteAttributes` | Copy fades, opacity, volume and transform onto other clips. |
| `SetFrameRate` / `NormalizeFrames` | Project frame rate and frame-boundary rounding. |
| `SetInOut` / `ClearInOut` | Timeline in and out points. |
| `SetClipKeyframes` | Replace or clear clip keyframes for opacity, transform and volume. |
| `AddTransition` / `UpdateTransition` / `DeleteTransition` | Crossfade, dip, wipe and slide between adjacent clips. |
| `SetClipSpeedCurve` | Store a variable speed ramp and update clip duration. |
| `NumericTrim` | Apply a slip, slide, roll or ripple trim of a typed frame count. |
| `SplitClipAtTimes` | Split a clip at several times in one undoable step. |
| `CreateCompoundClip` / `DecomposeCompoundClip` | Group clips into a nested sequence, or restore the inner clips. |

A successful apply returns the next timeline, a human-readable `message` when the UI already shows one, and an `inverse` command. Applying the inverse restores the previous clips, markers and playhead, which is enough for engine-driven undo and redo.

`sourceDuration` is `null` for image, text and generated clips, which can grow without a media bound.

## Queries

| Type | Result |
| --- | --- |
| `TimelineSnapshot` | Current engine timeline |
| `Duration` | Clip duration and seek limit, including markers past the last clip |
| `ClipAtTime` | Topmost clip covering a time, optionally on one track |

## Snapshots

`parse_snapshot` accepts `ProjectSnapshot` v1 JSON and rejects malformed input without panicking. The TypeScript loader in `src/lib/persist.ts` remains the path that restores a saved browser project.

## Loading

The UI lazy-loads the `.wasm` module after first paint. If the module is missing, fails to start, speaks a different protocol version, or disagrees with the TypeScript fallback on the parity checks, edits stay on the TypeScript implementation.
