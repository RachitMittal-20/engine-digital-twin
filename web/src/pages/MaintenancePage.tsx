// The Maintenance page (route "/maintenance", step 8). Layout (12 columns at xl; stacks below):
//   Upcoming services timeline (5)  | Services due per day, stacked by priority (7)
//   Service plan table (12), with "Export CSV" in the TopBar
// Everything comes from the plan inside the live snapshot (ADR-0034), so the three views describe one tick. The export
// asks GET /api/maintenance once, on click, and builds the file in the browser (lib/csv.ts, ADR-0038). Skeletons of the
// final shapes show until the first snapshot (ADR-0032).
import { useCallback, useMemo, useState } from 'react'
import { getMaintenance } from '../api/client'
import { FadeIn } from '../components/FadeIn'
import { ChartCardSkeleton, TableSkeleton } from '../components/Skeleton'
import { downloadText, planFileName, planToCsv } from '../lib/csv'
import { livePlan } from '../lib/fleetMetrics'
import { buildTimeline } from '../lib/maintenanceTimeline'
import { selectPlan, useFleetStore } from '../state/fleetStore'
import { usePageHeader, type ExportAction } from '../state/uiStore'
import { PlanTable } from './maintenance/PlanTable'
import { ServiceTimeline } from './maintenance/ServiceTimeline'
import { ServicesPerDayChart } from './maintenance/ServicesPerDayChart'

export function MaintenancePage() {
  const plan = useFleetStore(selectPlan)
  const engines = useFleetStore((s) => s.snapshot?.engines)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)

  const items = useMemo(() => livePlan(plan, engines), [plan, engines])
  const timeline = useMemo(() => (plan ? buildTimeline(items, new Date(plan.time)) : null), [plan, items])
  const urgent = items.filter((i) => i.priority === 'Immediate' || i.priority === 'High').length

  // One request on click: the file describes the tick the server answers for, named in the file name.
  const exportCsv = useCallback(async () => {
    setExporting(true)
    setExportError(null)
    try {
      const fresh = await getMaintenance()
      downloadText(planFileName(fresh), planToCsv(fresh))
    } catch (error) {
      setExportError(error instanceof Error ? error.message : String(error))
    } finally {
      setExporting(false)
    }
  }, [])
  const exportAction = useMemo<ExportAction>(() => ({ label: 'Export CSV', onClick: () => void exportCsv(), disabled: exporting || !plan }), [exportCsv, exporting, plan])

  usePageHeader({
    title: 'Maintenance',
    subtitle: plan ? `${items.length} engines planned · ${urgent} Immediate or High priority` : 'Waiting for the live fleet',
    exportAction,
  })

  if (!plan || !timeline) {
    return (
      <div className="grid grid-cols-12 gap-4 lg:gap-6">
        <ChartCardSkeleton height={300} className="col-span-12 xl:col-span-5" />
        <ChartCardSkeleton height={288} className="col-span-12 xl:col-span-7" />
        <TableSkeleton rows={8} className="col-span-12" />
      </div>
    )
  }

  return (
    <div className="grid grid-cols-12 gap-4 lg:gap-6">
      <FadeIn index={0} className="col-span-12 xl:col-span-5">
        <ServiceTimeline timeline={timeline} />
      </FadeIn>
      <FadeIn index={1} className="col-span-12 xl:col-span-7">
        <ServicesPerDayChart timeline={timeline} />
      </FadeIn>
      <FadeIn index={2} className="col-span-12">
        <PlanTable items={items} tick={plan.tick} margin={plan.safetyMarginCycles} exportError={exportError} />
      </FadeIn>
    </div>
  )
}
