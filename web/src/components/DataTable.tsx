// A typed table for lists of records: columns declared once, rows that can be clicked as a whole. Clicking a row is a
// mouse convenience only; each row must also contain a real link (e.g. the engine id) so keyboard and screen-reader
// users reach the same place. Header text in the caption size, body rows separated by hairlines, hover lifts the row.
// Used by the Overview's priority engines (step 7) and the Maintenance page's service plan (step 8).
import type { ReactNode } from 'react'
import { cn } from '../lib/cn'

export interface DataColumn<T> {
  id: string
  header: string
  cell: (row: T) => ReactNode
  align?: 'left' | 'right'
  /** Width and responsive visibility, e.g. 'w-20' or 'hidden md:table-cell'. */
  className?: string
}

export interface DataTableProps<T> {
  caption: string
  columns: DataColumn<T>[]
  rows: T[]
  rowKey: (row: T) => string | number
  /** Whole-row click (mouse). Keep a link inside the row for keyboard users. */
  onRowClick?: (row: T) => void
  className?: string
}

export function DataTable<T>({ caption, columns, rows, rowKey, onRowClick, className }: DataTableProps<T>) {
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c.id}
                scope="col"
                className={cn('px-3 pb-2 text-caption font-medium text-ink-3', c.align === 'right' && 'text-right', c.className)}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={cn(
                'border-t border-glass-border transition-colors duration-(--motion-fast)',
                onRowClick && 'cursor-pointer hover:bg-white/4',
              )}
            >
              {columns.map((c) => (
                <td key={c.id} className={cn('px-3 py-2.5 align-middle text-body text-ink-1', c.align === 'right' && 'text-right', c.className)}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
