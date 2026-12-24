// A heat map as a real <table>: rows and columns are named headers, and every cell prints its value, so it reads
// without colour and screen readers can walk it like any table. Cell colour is a ONE-hue sequential ramp (--heat-0..4,
// ADR-0031): brighter means more degraded. It is not the status palette, because the cells show an amount, not a state.
// One readout line above the grid shows the hovered cell in words; it has a fixed height, so hovering never shifts
// the layout. Rows can be marked (a role tag) and one row highlighted (the active filter).
// Used by the Fleet page's component health map (step 7); the styling follows the reference's cohort grid.
import { useState, type ReactNode } from 'react'
import { cn } from '../lib/cn'

export type HeatStep = 0 | 1 | 2 | 3 | 4

// Fill and label ink per step. Labels: --ink-2 on 0, --ink-1 on 1-3, --ink-on-accent on 4 (all checked in tokens.test.ts).
const STEP: Record<HeatStep, string> = {
  0: 'bg-heat-0 text-ink-2',
  1: 'bg-heat-1 text-ink-1',
  2: 'bg-heat-2 text-ink-1',
  3: 'bg-heat-3 text-ink-1',
  4: 'bg-heat-4 text-ink-on-accent font-semibold',
}

export interface HeatRow {
  id: string
  label: string
  /** Small tag after the label ("derived"). */
  tag?: string
  /** Rings the row (e.g. the component the page is filtered by). */
  highlighted?: boolean
}

export interface HeatColumn {
  id: string
  /** Header content: text or a link. */
  header: ReactNode
  /** Plain-text name for the readout ("Engine 14"). */
  name: string
}

export interface HeatLegendStep {
  step: HeatStep
  label: string
}

export interface HeatGridProps {
  caption: string
  rows: HeatRow[]
  columns: HeatColumn[]
  /** The value of one cell, or null for no value. */
  value: (rowId: string, columnId: string) => number | null
  step: (value: number) => HeatStep
  /** Cell text: (v) => formatNumber(v, 0). */
  format: (value: number) => string
  /** Readout sentence for a hovered cell. */
  describe: (row: HeatRow, column: HeatColumn, value: number | null) => string
  legend: HeatLegendStep[]
  legendTitle: string
  className?: string
}

export function HeatGrid({ caption, rows, columns, value, step, format, describe, legend, legendTitle, className }: HeatGridProps) {
  const [hover, setHover] = useState<{ row: HeatRow; column: HeatColumn } | null>(null)
  const readout = hover ? describe(hover.row, hover.column, value(hover.row.id, hover.column.id)) : 'Point at a cell for the engine, the part and its health.'

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {/* Readout and legend share one fixed-height row. */}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <p aria-hidden className="h-5 min-w-0 truncate text-label text-ink-2">
          {readout}
        </p>
        {/* Wraps, with smaller swatches, so the legend fits a 320px screen. */}
        <div className="flex flex-wrap items-center gap-2 text-caption text-ink-3">
          <span>{legendTitle}</span>
          <ul className="flex items-center gap-0.5">
            {legend.map((l) => (
              <li key={l.step} className="flex flex-col items-center gap-1">
                <span aria-hidden className={cn('h-3 w-7 rounded-sm sm:w-9', STEP[l.step])} />
                <span className="num">{l.label}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="overflow-x-auto pb-1" onMouseLeave={() => setHover(null)}>
        <table className="w-full border-separate border-spacing-0.5 text-caption">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <td className="w-32" />
              {columns.map((column) => (
                <th key={column.id} scope="col" className="num min-w-10 px-0.5 pb-1 text-center font-medium text-ink-3">
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th
                  scope="row"
                  className={cn(
                    'whitespace-nowrap rounded-l-inner pr-3 text-left text-label font-normal',
                    row.highlighted ? 'text-ink-1' : 'text-ink-2',
                  )}
                >
                  {row.label}
                  {row.tag && <span className="ml-1.5 text-caption text-ink-3">{row.tag}</span>}
                </th>
                {columns.map((column) => {
                  const v = value(row.id, column.id)
                  return (
                    <td
                      key={column.id}
                      onMouseEnter={() => setHover({ row, column })}
                      className={cn(
                        'num h-8 rounded-sm text-center transition-colors duration-(--motion-fast)',
                        v === null ? 'bg-white/4 text-ink-3' : STEP[step(v)],
                        row.highlighted && 'ring-1 ring-inset ring-violet-ink/70',
                        hover?.row.id === row.id && hover.column.id === column.id && 'outline-2 outline-offset-0 outline-ink-1',
                      )}
                    >
                      {v === null ? '–' : format(v)}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
