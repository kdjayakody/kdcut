const PATHS = {
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  split: 'M12 3v18M8 7H4v10h4M16 7h4v10h-4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  text: 'M5 7V5h14v2M12 5v14M9 19h6',
  marker: 'M7 4h10v9l-5 6-5-6z',
  minus: 'M5 12h14',
  plus: 'M12 5v14M5 12h14',
  fit: 'M4 5v14M20 5v14M8 12h8M10.5 9.5 8 12l2.5 2.5M13.5 9.5 16 12l-2.5 2.5',
  help: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M8 14h8',
  start: 'M6 5v14M19 5 9 12l10 7z',
  back: 'm14 6-6 6 6 6',
  forward: 'm10 6 6 6-6 6',
  play: 'M8 5v14l11-7z',
  pause: 'M9 5v14M15 5v14',
  volume: 'M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11',
  muted: 'M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5',
  import: 'M12 4v11M7.5 10.5 12 15l4.5-4.5M4 19h16',
  export: 'M12 15V4M7.5 8.5 12 4l4.5 4.5M4 19h16',
  video: 'M3 6h12v12H3zM15 10.5l6-3.5v10l-6-3.5',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
  audio: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0',
  sliders: 'M4 8h9M17 8h3M15 5.5v5M4 16h3M11 16h9M9 13.5v5',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  unlock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 6.2-2.2',
  hide: 'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5',
  show: 'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM4 4l16 16',
  blade: 'M4 20 20 4M14 4h6v6',
  slip: 'M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4',
  slide: 'M7 7h10v10H7zM3 12h4M17 12h4',
  roll: 'M5 8h6v8H5zM13 8h6v8h-6z',
  ripple: 'M4 12h10M10 8l4 4-4 4M18 7v10',
  markIn: 'M7 5v14M7 5h6M7 19h6',
  markOut: 'M17 5v14M11 5h6M11 19h6',
  freeze: 'M12 3v18M5 7l14 10M19 7 5 17',
  close: 'M6 6l12 12M18 6 6 18',
  copy: 'M9 9h10v10H9zM15 9V5H5v10h4',
  solo: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z',
  loop: 'M17 2v4h-4M7 22v-4h4M20 12a8 8 0 0 0-13.5-5.8L4 8M4 12a8 8 0 0 0 13.5 5.8L20 16',
} as const

export type IconName = keyof typeof PATHS

/** Decorative icon. Give the surrounding button its own accessible name. */
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={name === 'play' ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={name === 'pause' ? 3.5 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
