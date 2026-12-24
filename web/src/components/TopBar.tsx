// The bar above every page: page title and subtitle (from uiStore.header, set by usePageHeader), the time-range
// pill on pages whose charts follow it (header.range), the live indicator and the page's export button.
// Rendered by AppShell.
import { Download } from 'lucide-react'
import type { PageHeader } from '../state/uiStore'
import { cn } from '../lib/cn'
import { Button } from './Button'
import { LiveIndicator } from './LiveIndicator'
import { TimeRangePill } from './TimeRangePill'

export interface TopBarProps {
  header: PageHeader
  className?: string
}

export function TopBar({ header, className }: TopBarProps) {
  const { title, subtitle, exportAction, range } = header
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-x-6 gap-y-4', className)}>
      <div className="min-w-0">
        <h1 className="text-h1 font-semibold tracking-tight text-ink-1">{title}</h1>
        {subtitle && <p className="mt-1 text-body text-ink-2">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {range && <TimeRangePill />}
        <LiveIndicator />
        {exportAction &&
          (exportAction.href !== undefined ? (
            <Button href={exportAction.href} icon={Download} disabled={exportAction.disabled} download>
              {exportAction.label}
            </Button>
          ) : (
            <Button icon={Download} onClick={exportAction.onClick} disabled={exportAction.disabled}>
              {exportAction.label}
            </Button>
          ))}
      </div>
    </header>
  )
}
