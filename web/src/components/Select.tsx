// A dropdown for longer lists (the Fleet page's component filter, step 7): a native <select> in a glass pill, so keyboard,
// type-ahead and the platform picker all work as users expect. The visible label is a real <label>, tied by id. The box
// may shrink below its longest option (min-w-0), so a long part name is cut short on a phone instead of widening the page.
import { ChevronDown } from 'lucide-react'
import { useId } from 'react'
import { cn } from '../lib/cn'

export interface SelectOption<T extends string> {
  value: T
  label: string
}

export interface SelectProps<T extends string> {
  label: string
  options: readonly SelectOption<T>[]
  value: T
  onChange: (value: T) => void
  className?: string
}

export function Select<T extends string>({ label, options, value, onChange, className }: SelectProps<T>) {
  const id = useId()
  return (
    <div className={cn('inline-flex min-w-0 max-w-full items-center gap-2', className)}>
      <label htmlFor={id} className="shrink-0 text-label text-ink-3">
        {label}
      </label>
      <span className="relative inline-flex min-w-0">
        <select
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value as T)}
          className="glass h-9 min-w-0 max-w-full cursor-pointer appearance-none text-ellipsis rounded-pill py-0 pl-3.5 pr-9 text-label text-ink-1 hover:glass-raised"
        >
          {options.map((option) => (
            <option key={option.value} value={option.value} className="bg-bg-1 text-ink-1">
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" strokeWidth={1.75} />
      </span>
    </div>
  )
}
