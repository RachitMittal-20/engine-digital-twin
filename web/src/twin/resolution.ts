// How sharp the 3D canvas is drawn, as a pure rule (resolution.test.ts). TwinCanvas feeds it drei's PerformanceMonitor.
// Pixel ratio stays within [1, 2] (ADR-0043). A low frame rate lowers it by half a step, but only for as long as that helps:
// browsers and laptops also cap the rate themselves, for example to 30 fps when the battery is low, and then drawing
// fewer pixels makes the picture soft and nothing faster.

export const MAX_DPR = 2
const MIN_DPR = 1
const STEP = 0.5
/** A lower resolution has to raise the frame rate by at least this factor to count as the cure. */
const HELPED = 1.15

export interface Resolution {
  dpr: number
  /** The step being judged: what the resolution and the frame rate were before it. */
  trial: { dpr: number; fps: number } | null
  /** True once it is known that resolution does not limit the frame rate here: nothing changes any more. */
  settled: boolean
}

/** The sharpness to start with: the screen's own, within the limits. */
export const startResolution = (devicePixelRatio: number): Resolution => ({
  dpr: Math.min(MAX_DPR, Math.max(MIN_DPR, devicePixelRatio)),
  trial: null,
  settled: false,
})

/** The next state after the monitor has seen a low frame rate (`fps`, the mean of its samples) for a while. */
export function onSlow(now: Resolution, fps: number): Resolution {
  if (now.settled) return now
  // The last step did not help: go back to where it started and leave it there.
  if (now.trial && fps < now.trial.fps * HELPED) return { dpr: now.trial.dpr, trial: null, settled: true }
  const dpr = Math.max(MIN_DPR, now.dpr - STEP)
  if (dpr === now.dpr) return { dpr, trial: null, settled: true } // as low as it goes, and the steps did help
  return { dpr, trial: { dpr: now.dpr, fps }, settled: false }
}
