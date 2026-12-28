import type { CSSProperties, InputHTMLAttributes } from 'react'

type RangeProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'min' | 'max'> & {
  value: number
  min: number
  max: number
}

/** Range input that also paints the filled part of its track. */
export function Range({ value, min, max, style, ...rest }: RangeProps) {
  const fill = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0
  return (
    <input
      {...rest}
      type="range"
      min={min}
      max={max}
      value={value}
      style={{ ...style, ['--fill' as string]: fill } as CSSProperties}
    />
  )
}
