// Groups the service plan by calendar day for the Maintenance page's timeline and stacked bar (ADR-0038).
// "Day" is the local calendar day of the planner's serviceDate, counted from the day of `now` (the snapshot's server
// time, so the replay and the dates agree). Items due later than the horizon are counted, not drawn. Items already due
// (Immediate, date = now) fall on day 0, "Today". Tested in maintenanceTimeline.test.ts.
import type { ServicePriority, ServiceRecommendation } from '../api/types'

/** Days shown: today plus the next 13. */
export const HORIZON_DAYS = 14

/** Highest priority first. This is also the stacking order of the bar chart. */
export const PRIORITIES: readonly ServicePriority[] = ['Immediate', 'High', 'Medium', 'Low']

export interface DayGroup {
  /** 0 for today. */
  dayIndex: number
  /** "Today", "Tomorrow", then "Thu, Dec 24". */
  label: string
  /** Short axis label: "Today", "Thu 24". */
  axisLabel: string
  /** Items due that day, in plan (rank) order. */
  items: ServiceRecommendation[]
  counts: Record<ServicePriority, number>
}

export interface Timeline {
  /** One entry per day of the horizon, empty days included (the bar chart needs them). */
  days: DayGroup[]
  /** Items due after the horizon. */
  later: number
  /** Items inside the horizon. */
  within: number
}

// Whole local calendar days between two instants, immune to daylight-saving changes (compares y/m/d only).
function calendarDays(from: Date, to: Date): number {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate())
  return Math.round((b - a) / 86_400_000)
}

const longDay = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short' })

function labelsFor(date: Date, dayIndex: number): Pick<DayGroup, 'label' | 'axisLabel'> {
  if (dayIndex === 0) return { label: 'Today', axisLabel: 'Today' }
  return {
    label: dayIndex === 1 ? 'Tomorrow' : longDay.format(date),
    axisLabel: `${weekday.format(date)} ${date.getDate()}`,
  }
}

const emptyCounts = (): Record<ServicePriority, number> => ({ Immediate: 0, High: 0, Medium: 0, Low: 0 })

/** Builds the timeline of `items` (plan order) as seen at `now`. */
export function buildTimeline(items: readonly ServiceRecommendation[], now: Date, horizon = HORIZON_DAYS): Timeline {
  const days: DayGroup[] = Array.from({ length: horizon }, (_, dayIndex) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayIndex)
    return { dayIndex, ...labelsFor(date, dayIndex), items: [], counts: emptyCounts() }
  })

  let later = 0
  for (const item of items) {
    const due = new Date(item.serviceDate)
    const index = Math.max(0, calendarDays(now, due)) // a date in the past is due today
    if (index >= horizon) {
      later++
      continue
    }
    const day = days[index]!
    day.items.push(item)
    day.counts[item.priority]++
  }
  return { days, later, within: items.length - later }
}
