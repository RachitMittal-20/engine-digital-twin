// Turns the numbers of engineLayout.ts into three.js geometry (ADR-0041). Pure: no scene, no DOM, no randomness, so
// geometry.test.ts runs it in Node. In the model's own space the shaft is the Y axis with the intake at +Y (that is what
// LatheGeometry revolves around); EngineModel.tsx turns the whole engine on its side.
import {
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  Matrix4,
  Quaternion,
  Shape,
  ShapeGeometry,
  SplineCurve,
  Vector2,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CENTRE_S, FULL_CIRCLE, type Arc, type BladeRow, type Point } from './engineLayout'

/** Distance along the shaft -> height on the model's Y axis. */
export const toY = (s: number): number => CENTRE_S - s

const UP = new Vector3(0, 1, 0)

/** Merges and frees the parts. mergeGeometries returns null only when attributes differ, which would be a bug here. */
function merge(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  if (!merged) throw new Error('geometry parts have different attributes')
  return merged
}

/** A solid of revolution (drum, spinner, plug, hit volume) from its outline, front to back. */
export function solid(outline: readonly Point[], segments = 48): BufferGeometry {
  // LatheGeometry's faces point outwards when the profile runs up the axis, i.e. back to front.
  return new LatheGeometry(outline.map(([s, r]) => new Vector2(r, toY(s))).reverse(), segments)
}

/**
 * A wall of revolution from a closed section (outer surface front to back, inner surface back to front). An arc shorter
 * than a full circle leaves an opening, and the two cut faces are filled so the wall reads as solid metal.
 * `smooth` > 0 runs a closed spline through the points with that many samples (the nacelle's aerofoil).
 */
export function wall(section: readonly Point[], arc: Arc = FULL_CIRCLE, segments = 72, smooth = 0): BufferGeometry {
  let loop = section.map(([s, r]) => new Vector2(r, toY(s))).reverse()
  if (smooth > 0) loop = new SplineCurve([...loop, loop[0]!.clone()]).getPoints(smooth).slice(0, -1)
  const lathe = new LatheGeometry([...loop, loop[0]!.clone()], segments, arc.start, arc.length)
  if (arc.length >= Math.PI * 2 - 1e-6) return lathe
  return merge([lathe, cutFace(loop, arc.start, false), cutFace(loop, arc.start + arc.length, true)])
}

// The flat face where a wall is cut at angle phi. The section is drawn in the XY plane (x = radius) and swung into place;
// the end face is turned over so both look out of the metal.
function cutFace(loop: readonly Vector2[], phi: number, flip: boolean): BufferGeometry {
  const face = new ShapeGeometry(new Shape(loop.map((p) => p.clone())))
  if (flip) {
    const index = face.index!
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i)
      index.setX(i, index.getX(i + 1))
      index.setX(i + 1, a)
    }
    const normal = face.getAttribute('normal')
    for (let i = 0; i < normal.count; i++) normal.setZ(i, -1)
  }
  return face.rotateY(phi - Math.PI / 2)
}

export interface BladeShape {
  /** Stagger from the axial direction at root and tip, radians. */
  rootTwist: number
  tipTwist: number
  /** Tip chord relative to the root chord. */
  tipChord: number
  /** Thickness and camber relative to the chord. */
  thickness: number
  camber: number
  /** How far the tip leans back along the shaft, relative to the chord. */
  sweep: number
  /** Subdivisions along the span and along each side of the section. */
  spans: number
  sides: number
}

/** The wide, strongly twisted fan blade. */
export const FAN_BLADE: BladeShape = { rootTwist: 0.35, tipTwist: 1.02, tipChord: 1.18, thickness: 0.07, camber: 0.1, sweep: 0.28, spans: 10, sides: 5 }
/** One small blade shared by every compressor and turbine row. */
export const CORE_BLADE: BladeShape = { rootTwist: 0.45, tipTwist: 0.8, tipChord: 0.9, thickness: 0.14, camber: 0.14, sweep: 0, spans: 2, sides: 2 }
/** A straighter vane, leaning the other way: stators and outlet guide vanes. */
export const VANE: BladeShape = { rootTwist: -0.3, tipTwist: -0.3, tipChord: 1, thickness: 0.12, camber: 0.08, sweep: 0, spans: 1, sides: 2 }

/**
 * One blade of unit size: the root at z = 0, the tip at z = 1 (radial), a root chord of 1 along Y (axial). bladeMatrices
 * scales it to a row. The root is left open because it is always inside a drum.
 */
export function blade(shape: BladeShape): BufferGeometry {
  const { spans, sides } = shape
  const ring = sides * 2 // points round the section
  const positions: number[] = []
  const uvs: number[] = []
  for (let j = 0; j <= spans; j++) {
    const t = j / spans
    const chord = 1 + (shape.tipChord - 1) * t
    const twist = shape.rootTwist + (shape.tipTwist - shape.rootTwist) * t
    for (let k = 0; k < ring; k++) {
      // Walk from the leading edge along the suction side, then back along the pressure side.
      const u = k <= sides ? k / sides : 2 - k / sides
      const bulge = 4 * u * (1 - u) // 0 at both edges, 1 in the middle
      const side = k <= sides ? 0.5 : -0.5
      const along = (0.5 - u) * chord
      const across = (shape.camber + side * shape.thickness) * bulge * chord
      positions.push(across * Math.cos(twist) + along * Math.sin(twist), along * Math.cos(twist) - across * Math.sin(twist) - shape.sweep * t * t, t)
      uvs.push(k / ring, t)
    }
  }
  const index: number[] = []
  for (let j = 0; j < spans; j++) {
    for (let k = 0; k < ring; k++) {
      const a = j * ring + k
      const b = j * ring + ((k + 1) % ring)
      index.push(a, a + ring, b, b, a + ring, b + ring)
    }
  }
  // Close the tip with a fan of triangles.
  const tip = spans * ring
  for (let k = 1; k < ring - 1; k++) index.push(tip, tip + k + 1, tip + k)

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

/** One matrix per blade of all rows: the instances of a component's InstancedMesh. */
export function bladeMatrices(rows: readonly BladeRow[]): Matrix4[] {
  const matrices: Matrix4[] = []
  rows.forEach((row, n) => {
    const scale = new Vector3(row.chord, row.chord, row.tip - row.hub)
    for (let i = 0; i < row.count; i++) {
      // Each row is turned by a golden-ratio share of its pitch, so rows never line up into visible spokes.
      const angle = ((i + ((n * 0.618) % 1)) / row.count) * Math.PI * 2
      const position = new Vector3(Math.sin(angle) * row.hub, toY(row.s), Math.cos(angle) * row.hub)
      matrices.push(new Matrix4().compose(position, new Quaternion().setFromAxisAngle(UP, angle), scale))
    }
  })
  return matrices
}

/** A ring of short rods parallel to the shaft (the combustor's fuel nozzles), merged into one geometry. */
export function rods({ count, s, r, length, radius }: { count: number; s: number; r: number; length: number; radius: number }): BufferGeometry {
  return merge(
    Array.from({ length: count }, (_, i) => {
      const angle = (i / count) * Math.PI * 2
      return new CylinderGeometry(radius, radius, length, 8).translate(Math.sin(angle) * r, toY(s), Math.cos(angle) * r)
    }),
  )
}
