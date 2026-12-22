// The TopBar's time-range control: how many recent cycles charts show (uiStore.range, persisted).
// A SegmentedControl over TIME_RANGES (native radios, sliding pill, reduced-motion aware). The Overview's hero chart
// reads the same store value (step 7).
import { TIME_RANGES, useUiStore, type TimeRange } from '../state/uiStore'
import { SegmentedControl } from './SegmentedControl'

export interface TimeRangePillProps {
  /** Controlled use (styleguide); defaults to the store. */
  value?: TimeRange
  onChange?: (value: TimeRange) => void
  className?: string
}

export function TimeRangePill({ value: given, onChange, className }: TimeRangePillProps) {
  const storedRange = useUiStore((s) => s.range)
  const setRange = useUiStore((s) => s.setRange)
  return (
    <SegmentedControl
      legend="Time range"
      options={TIME_RANGES}
      value={given ?? storedRange}
      onChange={onChange ?? setRange}
      className={className}
    />
  )
}
