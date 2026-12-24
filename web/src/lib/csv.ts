// CSV for the Maintenance page's export (ADR-0038): RFC 4180 quoting (a cell with a comma, quote or line break is
// wrapped in quotes and its quotes doubled), CRLF line ends, one header row. planToCsv lays out the service plan.
// downloadText hands the text to the browser as a file. Tested in csv.test.ts.
import type { MaintenancePlan } from '../api/types'

/** Header row of the plan export; the order of planToCsv's columns. */
export const PLAN_COLUMNS = [
  'rank',
  'engine',
  'priority',
  'status',
  'health',
  'predicted_rul_cycles',
  'current_cycle',
  'service_cycle',
  'cycles_until_service',
  'days_until_service',
  'service_date',
  'reason',
] as const

// One cell: numbers as they are, text quoted only when it has to be.
function cell(value: string | number): string {
  const text = String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Rows of cells to CSV text, header first, CRLF between lines and after the last one. */
export function toCsv(header: readonly string[], rows: readonly (readonly (string | number)[])[]): string {
  return [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}

/** The whole plan as CSV, in plan (rank) order. The service date stays ISO 8601 so a spreadsheet sorts it. */
export function planToCsv(plan: MaintenancePlan): string {
  return toCsv(
    PLAN_COLUMNS,
    plan.items.map((i) => [
      i.rank,
      i.engineId,
      i.priority,
      i.status,
      i.health,
      i.predictedRul,
      i.currentCycle,
      i.serviceCycle,
      i.cyclesUntilService,
      i.daysUntilService,
      i.serviceDate,
      i.reason,
    ]),
  )
}

/** File name of an export: the tick it describes, so two exports never overwrite each other silently. */
export const planFileName = (plan: Pick<MaintenancePlan, 'tick'>) => `maintenance-plan-tick-${plan.tick}.csv`

/** Starts a browser download of `text`. A BOM first, so Excel reads the file as UTF-8. Browser only. */
export function downloadText(fileName: string, text: string, mime = 'text/csv;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: mime }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
