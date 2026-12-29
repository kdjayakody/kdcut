import { useId, type CSSProperties, type InputHTMLAttributes } from 'react'

type RangeProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'min' | 'max'> & {
  value: number
  min: number
  max: number
}

/** Range input that also paints the filled part of its track. */
export function Range({ value, min, max, style, id, name, ...rest }: RangeProps) {
  const fill = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0
  // Every slider needs an id or name (Chrome flags fields without one); callers
  // that pass neither get a stable generated id, unique per slider instance.
  const generatedId = useId().replace(/:/g, '')
  return (
    <input
      {...rest}
      id={id ?? generatedId}
      name={name ?? id ?? generatedId}
      type="range"
      min={min}
      max={max}
      value={value}
      style={{ ...style, ['--fill' as string]: fill } as CSSProperties}
    />
  )
}
