// "Model card" on the Overview (step 7): what predicts the RUL and how well, quoted from the running API (GET /api/model,
// polled every 5 s with usePolled). Test RMSE is read from metrics.json as training wrote it (testRmse; project rule:
// never retyped). Latency is the live p50/p95 of the one batched ONNX call per tick; "predictions served" counts the
// engine-cycles scored by those calls since the API started (LatencyTracker.TotalPredictions).
import { Cpu } from 'lucide-react'
import { getModel } from '../../api/client'
import { AnimatedNumber } from '../../components/AnimatedNumber'
import { EmptyState } from '../../components/EmptyState'
import { GlassCard } from '../../components/GlassCard'
import { SectionHeader } from '../../components/SectionHeader'
import { Skeleton } from '../../components/Skeleton'
import { StatTile } from '../../components/StatTile'
import { testRmse } from '../../lib/fleetMetrics'
import { formatMs, formatNumber } from '../../lib/format'
import { usePolled } from '../../lib/usePolled'

/** Refresh of GET /api/model. Latency moves every tick, but a 5 s view of it is plenty for a card. */
const MODEL_REFRESH_MS = 5_000

const served = (v: number | null) => formatNumber(v === null ? null : Math.round(v), 0, true)

export function ModelCardPanel() {
  const { data, error } = usePolled(getModel, MODEL_REFRESH_MS)
  const rmse = testRmse(data?.metrics)

  return (
    <GlassCard className="flex flex-col gap-4">
      <SectionHeader level={2} title="Model card" description="RUL model run by ONNX Runtime in the C# API" />
      {data ? (
        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile label="Model" value={data.model.type} caption={`${data.model.featureCount} features, ${data.model.window}-cycle window`} />
          <StatTile label="Test RMSE" value={formatNumber(rmse, 2)} unit="cycles" caption="Held-out FD003 test engines" />
          <StatTile
            label="Latency p50 / p95"
            value={`${formatMs(data.inference.p50Ms)} / ${formatMs(data.inference.p95Ms)}`}
            caption={`One call for ${data.inference.fleetSize} engines, last ${data.inference.samples} ticks`}
          />
          <StatTile
            label="Predictions served"
            value={<AnimatedNumber value={data.inference.totalPredictions ?? null} format={served} />}
            caption="Engine-cycles scored since start"
          />
        </dl>
      ) : error ? (
        <EmptyState icon={Cpu} tone="error" title="The model card did not load" description={`${error}. It is requested again every 5 s.`} />
      ) : (
        <div aria-busy="true" aria-label="Loading" className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      )}
    </GlassCard>
  )
}
