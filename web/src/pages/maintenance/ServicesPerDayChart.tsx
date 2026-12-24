// The Maintenance page's stacked bar (ADR-0038): services due per day for the next 14 days, stacked by priority.
// The segments use the urgency colours of lib/priority.ts (red, amber, violet, grey; ADR-0040), most urgent at the
// bottom, with a thin surface-coloured gap between them; the legend and the "Show data" table carry the words, so
// nothing depends on colour. Every day of the horizon is drawn, empty days included, so the bars read as a
// calendar. Draws through EChart (ADR-0025).
import { useMemo } from 'react'
import { EChart, type ChartTable } from '../../charts/EChart'
import { GlassCard } from '../../components/GlassCard'
import { SectionHeader } from '../../components/SectionHeader'
import { cssVar } from '../../lib/cssVar'
import { HORIZON_DAYS, PRIORITIES, type Timeline } from '../../lib/maintenanceTimeline'
import { PRIORITY } from '../../lib/priority'

const PLOT_HEIGHT = 288

export function ServicesPerDayChart({ timeline }: { timeline: Timeline }) {
  const chart = useMemo(() => {
    const surface = cssVar('--bg-2', '#191723')
    const labels = timeline.days.map((d) => d.axisLabel)
    const max = Math.max(1, ...timeline.days.map((d) => PRIORITIES.reduce((n, p) => n + d.counts[p], 0)))

    const option = {
      grid: { left: 36, right: 16, top: 40, bottom: 36 },
      legend: { top: 0, right: 0, data: PRIORITIES.map((p) => PRIORITY[p].label) },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: number) => `${v} ${v === 1 ? 'service' : 'services'}` },
      xAxis: { type: 'category', data: labels, axisLabel: { interval: 0, fontSize: 10 } },
      yAxis: { type: 'value', min: 0, max: Math.max(max, 2), minInterval: 1 },
      series: PRIORITIES.map((p) => ({
        type: 'bar',
        name: PRIORITY[p].label,
        stack: 'due',
        barMaxWidth: 28,
        data: timeline.days.map((d) => d.counts[p]),
        itemStyle: { color: cssVar(PRIORITY[p].color, '#a7a4ba'), borderColor: surface, borderWidth: 1.5, borderRadius: 0 },
        emphasis: { focus: 'series' },
      })),
    }

    const table: ChartTable = {
      caption: 'Services due per day, by priority',
      columns: ['Day', ...PRIORITIES.map((p) => PRIORITY[p].label), 'Total'],
      rows: timeline.days.map((d) => [d.label, ...PRIORITIES.map((p) => String(d.counts[p])), String(PRIORITIES.reduce((n, p) => n + d.counts[p], 0))]),
    }
    const description = `Services due on each of the next ${HORIZON_DAYS} days, stacked by priority. ${timeline.within} services fall inside the window and ${timeline.later} are later.`
    return { option, table, description }
  }, [timeline])

  return (
    <GlassCard className="flex h-full flex-col gap-4">
      <SectionHeader level={2} title="Services due per day" description="Engines by planned service day, stacked by priority" />
      <EChart option={chart.option} height={PLOT_HEIGHT} description={chart.description} table={chart.table} />
    </GlassCard>
  )
}
