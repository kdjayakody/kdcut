import { useId, useRef, type ReactNode } from 'react'
import { ACCEPT_MEDIA } from '../lib/mime'
import { useProjectStore } from '../store/projectStore'

export function ImportButton({ className, children }: { className: string; children: ReactNode }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const inputId = useId().replace(/:/g, '')
  const importFiles = useProjectStore((state) => state.importFiles)
  const busy = useProjectStore((state) => Boolean(state.busyLabel))

  return (
    <>
      <button type="button" className={className} onClick={() => inputRef.current?.click()} disabled={busy}>
        {children}
      </button>
      <input
        ref={inputRef}
        id={inputId}
        name="import-files"
        type="file"
        accept={`${ACCEPT_MEDIA},.srt,text/plain`}
        multiple
        disabled={busy}
        hidden
        onChange={(event) => {
          if (event.target.files) void importFiles(event.target.files)
          event.target.value = ''
        }}
      />
    </>
  )
}
