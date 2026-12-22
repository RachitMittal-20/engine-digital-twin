// The Overview's four KPI cards (step 7): fleet health, engines at risk, mean predicted RUL, anomalies in the last 50
// cycles. Figures, deltas and sparklines come from fleetKpis() over the client-built trend (fleetStore.trend,
// ADR-0026). While fewer than 50 cycles have arrived, the captions name the real window ("since this page opened")
// instead of pretending to a full one (ADR-0030). Figures count to each new value (AnimatedNumber, ADR-0032).
import { Activity, Gauge, ShieldAlert, Timer } from 'lucide-react'
import { useMemo } from 'react'
import { AnimatedNumber } from '../../components/AnimatedNumber'
import { FadeIn } from '../../components/FadeIn'
import { KpiCard } from '../../components/KpiCard'
import { KpiCardSkeleton } from '../../components/Skeleton'
import { KPI_WINDOW, fleetKpis } from '../../lib/fleetMetrics'
import { formatNumber } from '../../lib/format'
import { useFleetStore } from '../../state/fleetStore'

const oneDecimal = (v: number | null) => formatNumber(v, 1)
const whole = (v: number | null) => formatNumber(v, 0)

export function KpiRow() {
  const trend = useFleetStore((s) => s.trend)
  const k = useMemo(() => fleetKpis(trend), [trend])

  if (!k) {
    return (
      <>
        {[0, 1, 2, 3].map((i) => (
          <KpiCardSkeleton key={i} className="col-span-12 md:col-span-6 xl:col-span-3" />
        ))}
      </>
    )
  }

  // What the level deltas compare against, in words, for the caption and the delta's accessible label.
  const partial = k.span < KPI_WINDOW
  const comparedTo = `${k.span} cycles ago`
  const levelCaption = k.span === 0 ? 'The change shows from the next cycle' : `vs ${comparedTo}${partial ? ', since this page opened' : ''}`
  const anomalyCaption = `Raised in the last ${k.anomalyWindow} cycles${k.anomalyWindow < KPI_WINDOW ? ', since this page opened' : ''}`

  const cards = [
    {
      key: 'health',
      icon: Activity,
      label: 'Fleet health',
      value: <AnimatedNumber value={k.health.value} format={oneDecimal} />,
      unit: '/ 100',
      delta: k.health.delta === null ? undefined : { value: k.health.delta, goodDirection: 'up' as const, comparedTo },
      caption: levelCaption,
      trend: k.health.spark,
      tone: '--series-1' as const,
    },
    {
      key: 'risk',
      icon: ShieldAlert,
      label: 'Engines at risk',
      value: <AnimatedNumber value={k.atRisk.value} format={whole} />,
      unit: 'Watch + Critical',
      delta: k.atRisk.delta === null ? undefined : { value: k.atRisk.delta, goodDirection: 'down' as const, digits: 0, comparedTo },
      caption: levelCaption,
      trend: k.atRisk.spark,
      tone: '--series-2' as const,
    },
    {
      key: 'rul',
      icon: Timer,
      label: 'Mean RUL',
      value: <AnimatedNumber value={k.meanRul.value} format={oneDecimal} />,
      unit: 'cycles',
      delta: k.meanRul.delta === null ? undefined : { value: k.meanRul.delta, goodDirection: 'up' as const, comparedTo },
      caption: levelCaption,
      trend: k.meanRul.spark,
      tone: '--series-3' as const,
    },
    {
      key: 'anomalies',
      icon: Gauge,
      label: `Anomalies, last ${KPI_WINDOW} cycles`,
      value: <AnimatedNumber value={k.anomalies.value} format={whole} />,
      unit: 'raised',
      delta:
        k.anomalies.delta === null
          ? undefined
          : { value: k.anomalies.delta, goodDirection: 'down' as const, digits: 0, comparedTo: `the ${KPI_WINDOW} cycles before` },
      caption: anomalyCaption,
      trend: k.anomalies.spark,
      tone: '--series-4' as const,
    },
  ]

  return (
    <>
      {cards.map(({ key, ...card }, i) => (
        <FadeIn key={key} index={i} className="col-span-12 md:col-span-6 xl:col-span-3">
          <KpiCard {...card} className="h-full" />
        </FadeIn>
      ))}
    </>
  )
}
