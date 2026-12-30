import { useState, type DragEvent } from 'react'
import { filesFromDrop } from './folderImport'
import { useProjectStore } from '../store/projectStore'

/** Drag handlers that import dropped files, and whether files are over the target. */
export function useFileDrop() {
  const [dragging, setDragging] = useState(false)
  const importFiles = useProjectStore((state) => state.importFiles)
  const busy = useProjectStore((state) => Boolean(state.busyLabel))

  return {
    dragging: dragging && !busy,
    dropHandlers: {
      onDragOver: (event: DragEvent<HTMLElement>) => {
        event.preventDefault()
        if (busy) event.dataTransfer.dropEffect = 'none'
        setDragging(!busy)
      },
      onDragLeave: (event: DragEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        event.preventDefault()
        setDragging(false)
        void filesFromDrop(event.dataTransfer).then((result) => importFiles(result.files, { skipped: result.skipped }))
      },
    },
  }
}
