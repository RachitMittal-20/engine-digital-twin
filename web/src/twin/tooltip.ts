// Where the part tooltip goes beside the pointer (TwinPage). Pure, checked by tooltip.test.ts. All in CSS pixels from the
// top left of the canvas.

/** w-64 in TwinTooltip, and its height with a two-line sensor text. */
export const TOOLTIP = { width: 256, height: 134 }
const POINTER_GAP = 16
const LENS_GAP = 12

/**
 * To the right of the pointer, or to its left where it would leave the free part of the stage. With the lens (radius > 0) it
 * stands beside the lens and level with it, because what the lens shows must stay visible; on a narrow stage, where neither
 * side has room, above the lens, or below it near the top. `free` is the width that no drawer covers.
 */
export function tooltipPlace(x: number, y: number, free: number, height: number, lens = 0): { left: number; top: number } {
  const gap = lens > 0 ? lens + LENS_GAP : POINTER_GAP
  const inside = (value: number, max: number) => Math.max(0, Math.min(value, max))
  const top = inside(lens > 0 ? y - TOOLTIP.height / 2 : y + POINTER_GAP, height - TOOLTIP.height)
  if (x + gap + TOOLTIP.width <= free) return { left: x + gap, top }
  if (x - gap - TOOLTIP.width >= 0) return { left: x - gap - TOOLTIP.width, top }
  const left = inside(x - TOOLTIP.width / 2, free - TOOLTIP.width)
  const above = y - gap - TOOLTIP.height
  return { left, top: above >= 0 ? above : inside(y + gap, height - TOOLTIP.height) }
}
