// The shape of our own turbofan as plain data: every dimension, blade count and shaft of the 3D twin (ADR-0041).
// Nothing here is measured from, or meant to resemble, a real engine: proportions were chosen to read as "a jet engine".
// geometry.ts turns these numbers into meshes, EngineModel.tsx places them; engineLayout.test.ts checks the promises
// (one entry per ComponentId, blades that clear the casing, no strobing).
//
// Units are arbitrary. `s` is the distance along the shaft from the intake lip (0) towards the exhaust; `r` is the
// radius. A point is always [s, r].
import type { ComponentId } from '../api/types'

export type Point = readonly [s: number, r: number]

/** The model is centred on this `s`, so the camera orbits the middle of the engine. */
export const CENTRE_S = 2.35

/** All parts in gas-path order: the group names of the model and the ids of components.json (ADR-0011). */
export const COMPONENT_IDS = ['Fan', 'Lpc', 'Hpc', 'Combustor', 'Hpt', 'Lpt', 'Nozzle'] as const satisfies readonly ComponentId[]

/** LP: fan, LPC and LPT turn with Nf (s8). HP: HPC and HPT turn with Nc (s9). Null: does not turn. */
export type Shaft = 'lp' | 'hp'

/** One ring of blades. `chord` is the axial length of a blade, `twist` its extra stagger in radians (sign = direction). */
export interface BladeRow {
  s: number
  hub: number
  tip: number
  count: number
  chord: number
}

export interface ComponentLayout {
  shaft: Shaft | null
  /** Rotor blades, drawn as one InstancedMesh for the whole component. */
  rotors: BladeRow[]
  /** Fixed vanes between the rotors, one InstancedMesh, in structure metal. */
  stators: BladeRow[]
  /** Outline of the solid drum or disc that carries the blades, front to back. Empty for static parts. */
  drum: Point[]
  /** Invisible solid used for hover and click (ADR-0044), front to back. */
  hit: Point[]
}

// Evenly spaced rows whose hub and tip radii change linearly from the first to the last row.
function rows(n: number, from: number, to: number, hub: Point, tip: Point, count: number, chord: number): BladeRow[] {
  return Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0 : i / (n - 1)
    return { s: from + (to - from) * t, hub: hub[0] + (hub[1] - hub[0]) * t, tip: tip[0] + (tip[1] - tip[0]) * t, count, chord }
  })
}

export const LAYOUT: Record<ComponentId, ComponentLayout> = {
  Fan: {
    shaft: 'lp',
    rotors: rows(1, 0.8, 0.8, [0.34, 0.34], [1.235, 1.235], 22, 0.36),
    stators: [],
    // Spinner nose and hub in one profile.
    drum: [[0.3, 0], [0.32, 0.07], [0.4, 0.17], [0.52, 0.27], [0.66, 0.34], [0.98, 0.37], [1.02, 0.35], [1.02, 0]],
    hit: [[0.3, 0], [0.62, 0.34], [0.64, 1.24], [0.98, 1.24], [1.02, 0.4], [1.02, 0]],
  },
  Lpc: {
    shaft: 'lp',
    rotors: rows(3, 1.17, 1.51, [0.5, 0.53], [0.765, 0.735], 36, 0.075),
    stators: rows(3, 1.255, 1.595, [0.51, 0.535], [0.77, 0.73], 40, 0.06),
    drum: [[1.1, 0], [1.1, 0.46], [1.13, 0.5], [1.6, 0.535], [1.62, 0.5], [1.62, 0]],
    hit: [[1.09, 0], [1.09, 0.77], [1.64, 0.735], [1.64, 0]],
  },
  Hpc: {
    shaft: 'hp',
    rotors: rows(8, 1.73, 2.43, [0.41, 0.5], [0.685, 0.61], 40, 0.052),
    stators: rows(8, 1.78, 2.48, [0.415, 0.505], [0.69, 0.61], 44, 0.036),
    drum: [[1.68, 0], [1.68, 0.37], [1.71, 0.405], [2.48, 0.505], [2.51, 0.48], [2.51, 0]],
    hit: [[1.67, 0], [1.67, 0.695], [2.52, 0.62], [2.52, 0]],
  },
  Combustor: {
    shaft: null,
    rotors: [],
    stators: [],
    drum: [],
    hit: [[2.54, 0], [2.54, 0.66], [2.78, 0.71], [3.06, 0.66], [3.06, 0]],
  },
  Hpt: {
    shaft: 'hp',
    rotors: rows(2, 3.14, 3.3, [0.47, 0.47], [0.705, 0.725], 44, 0.075),
    stators: rows(2, 3.07, 3.225, [0.47, 0.47], [0.695, 0.715], 36, 0.055),
    drum: [[3.08, 0], [3.08, 0.36], [3.1, 0.465], [3.34, 0.47], [3.36, 0.4], [3.36, 0]],
    hit: [[3.06, 0], [3.06, 0.7], [3.37, 0.735], [3.37, 0]],
  },
  Lpt: {
    shaft: 'lp',
    rotors: rows(4, 3.49, 3.97, [0.46, 0.43], [0.75, 0.855], 48, 0.075),
    stators: rows(4, 3.41, 3.89, [0.465, 0.435], [0.735, 0.84], 44, 0.055),
    drum: [[3.4, 0], [3.4, 0.38], [3.43, 0.455], [4.01, 0.42], [4.03, 0.36], [4.03, 0]],
    hit: [[3.38, 0], [3.38, 0.74], [4.03, 0.87], [4.03, 0]],
  },
  Nozzle: {
    shaft: null,
    rotors: [],
    stators: [],
    drum: [],
    hit: [[4.05, 0], [4.05, 0.92], [4.4, 0.85], [4.72, 0.68], [5.12, 0.02]],
  },
}

// ---- Closed wall sections: the outer surface front to back, then the inner surface back to front -----------------

/** Nacelle: a thick aerofoil section, intake lip to bypass exit. Smoothed by geometry.ts. */
export const NACELLE: Point[] = [
  [0, 1.37], [0.08, 1.46], [0.4, 1.565], [1, 1.62], [1.7, 1.6], [2.4, 1.49], [2.95, 1.35], [3.22, 1.275],
  [3.2, 1.25], [2.8, 1.285], [2.2, 1.315], [1.5, 1.305], [0.95, 1.27], [0.6, 1.262], [0.25, 1.25], [0.06, 1.29],
]

/** Casing round the core, from the splitter lip behind the fan to the core nozzle. */
export const CORE_CASING: Point[] = [
  [1.05, 0.8], [1.2, 0.865], [1.5, 0.895], [1.9, 0.88], [2.5, 0.83], [3, 0.835], [3.6, 0.9], [4.04, 0.935],
  [4.04, 0.88], [3.6, 0.815], [3.35, 0.755], [3, 0.73], [2.7, 0.735], [2.5, 0.68], [2.1, 0.685], [1.72, 0.715], [1.6, 0.765], [1.2, 0.795],
]

/** Combustor: an open annular liner (dome at the front, two walls), so the cut shows a chamber and not a solid ring. */
export const COMBUSTOR_LINER: Point[] = [
  [2.58, 0.54], [2.61, 0.64], [2.7, 0.685], [2.8, 0.7], [2.94, 0.685], [3.03, 0.63],
  [3.02, 0.6], [2.93, 0.652], [2.8, 0.667], [2.71, 0.652], [2.64, 0.615], [2.62, 0.54], [2.64, 0.465], [2.71, 0.428], [2.8, 0.413], [2.93, 0.428], [3.02, 0.48],
  [3.03, 0.45], [2.94, 0.395], [2.8, 0.38], [2.7, 0.395], [2.61, 0.44],
]
/** Fuel nozzles in the combustor dome. */
export const FUEL_NOZZLES = { count: 18, s: 2.55, r: 0.54, length: 0.12, radius: 0.022 }

/** Core nozzle: a thin converging cowl behind the LPT. */
export const CORE_NOZZLE: Point[] = [
  [4.07, 0.935], [4.3, 0.895], [4.55, 0.795], [4.74, 0.69], [4.735, 0.665], [4.53, 0.76], [4.28, 0.855], [4.07, 0.89],
]
/** Exhaust plug cone, solid. */
export const PLUG: Point[] = [[4.06, 0], [4.06, 0.4], [4.2, 0.415], [4.45, 0.36], [4.75, 0.21], [5, 0.07], [5.08, 0]]
/** Bypass exit ring on the nacelle's trailing edge: the "bypass" half of the Nozzle/Bypass component. */
export const BYPASS_RING: Point[] = [[3.2, 1.284], [3.34, 1.245], [3.34, 1.225], [3.2, 1.242]]

/** Outlet guide vanes: they carry the core inside the nacelle, behind the fan. */
export const GUIDE_VANES: BladeRow[] = [{ s: 1.3, hub: 0.87, tip: 1.3, count: 30, chord: 0.2 }]

/** The two concentric shafts, visible where the cut opens the combustor. */
export const SHAFTS: Record<Shaft, Point[]> = {
  lp: [[0.7, 0], [0.7, 0.12], [4.02, 0.12], [4.02, 0]],
  hp: [[1.7, 0], [1.7, 0.21], [3.34, 0.21], [3.34, 0]],
}

// ---- The cut (ADR-0044) --------------------------------------------------------------------------------------------

/** Angles in radians round the shaft; 0 faces the default camera, +90 degrees is straight up. */
export interface Arc {
  start: number
  length: number
}
const deg = (d: number) => (d * Math.PI) / 180
/** The metal that is LEFT when the casing is cut away. The core's opening is a little wider, so its edge shows. */
export const CUT = {
  nacelle: { start: deg(92), length: deg(360 - 116) },
  core: { start: deg(100), length: deg(360 - 134) },
  // A narrow slot: enough to see the chamber and the shafts inside, while the ring still reads as a ring.
  liner: { start: deg(72), length: deg(360 - 62) },
} satisfies Record<string, Arc>
export const FULL_CIRCLE: Arc = { start: 0, length: Math.PI * 2 }

// ---- Rotation --------------------------------------------------------------------------------------------------------

/** Rotors are drawn this many times slower than the simulated shaft speed, or the blades would strobe (test). */
export const SLOWDOWN = 400

/** Shaft speeds in rpm, from the engine's own simulated sensors: s8 (Nf) and s9 (Nc). */
export interface ShaftSpeeds {
  lp: number
  hp: number
}

/** Radians per second to turn a rotor on screen, for a simulated speed in rpm. */
export function screenSpeed(rpm: number): number {
  return Number.isFinite(rpm) && rpm > 0 ? (rpm / 60 / SLOWDOWN) * Math.PI * 2 : 0
}

// ---- The stage (px) ------------------------------------------------------------------------------------------------

/** What the floating panels cover: their widths in TwinPage plus margins. Below lg they stack and cover nothing. */
export const LIST_WIDTH = 288
export const DRAWER_WIDTH = 416
