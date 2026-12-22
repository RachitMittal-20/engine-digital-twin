// Loading placeholders with the shape of what is coming, so the layout does not jump when data arrives.
// The pulse is a CSS animation, stopped under prefers-reduced-motion by styles/index.css. Hidden from screen readers;
// the region that is loading sets aria-busy instead.
import type { CSSProperties } from 'react'
import { cn } from '../lib/cn'
import { GlassCard } from './GlassCard'

/** One grey block. Size it with className (h-4 w-24, size-8, ...) or style for computed sizes. */
export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return <span aria-hidden style={style} className={cn('block animate-pulse rounded-inner bg-white/7', className)} />
}

/** A few lines of text; the last one shorter. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <span aria-hidden className={cn('flex flex-col gap-2', className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn('h-3', i === lines - 1 ? 'w-2/3' : 'w-full')} />
      ))}
    </span>
  )
}

/** The shape of a KpiCard. */
export function KpiCardSkeleton({ className }: { className?: string }) {
  return (
    <GlassCard as="div" aria-busy="true" aria-label="Loading" className={cn('flex flex-col gap-3', className)}>
      <span className="flex items-center gap-2.5">
        <Skeleton className="size-8" />
        <Skeleton className="h-3 w-24" />
      </span>
      <span className="flex items-end justify-between">
        <span className="flex flex-col gap-2">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-3 w-20" />
        </span>
        <Skeleton className="h-9 w-28" />
      </span>
    </GlassCard>
  )
}

/** The shape of a chart card: a header and a plot area. */
export function ChartCardSkeleton({ height = 240, className }: { height?: number; className?: string }) {
  return (
    <GlassCard as="div" aria-busy="true" aria-label="Loading" className={cn('flex flex-col gap-4', className)}>
      <span className="flex flex-col gap-2">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-3 w-56" />
      </span>
      <Skeleton className="w-full" style={{ height }} />
    </GlassCard>
  )
}
