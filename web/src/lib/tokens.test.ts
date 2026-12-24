// Contrast check of the text tokens in styles/tokens.css (step 6 item 6: AA for text). Reads the CSS file itself, so the
// test fails if someone edits a colour without re-checking it. Two surfaces, each tested under EVERY page glow at its
// peak alpha (the glows are painted by the `page-glow` utility in index.css):
//   1. Glass: the `glass` utility's layers in paint order: glow, dark scrim, violet and teal tints, white fill.
//      The white fill is taken at its brightest (the raised / hover fill), so a card can sit anywhere on the page.
//   2. Bare page: text with no card under it. Only --ink-1 and --ink-2 may sit there (TopBar title and subtitle,
//      page-level SectionHeader); --ink-3 and the coloured inks live on glass or on the sidebar rail.
// Also the colour-blind check of the priority colours (ADR-0040), with the method and limits of the dataviz palette validator.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../styles/tokens.css', import.meta.url)), 'utf8')

function token(name: string): string {
  const match = css.match(new RegExp(`${name}:\\s*([^;]+);`))
  if (!match?.[1]) throw new Error(`${name} not found in tokens.css`)
  return match[1].replace(/\/\*.*?\*\//g, '').trim()
}

type Rgb = [number, number, number]
interface Rgba {
  rgb: Rgb
  alpha: number
}
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb
// "rgb(122 76 255 / 0.6)" -> colour and alpha
function rgba(value: string): Rgba {
  const m = value.match(/rgb\((\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)\)/)
  if (!m) throw new Error(`not an rgb() value: ${value}`)
  return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], alpha: Number(m[4]) }
}
// Source-over compositing of one translucent layer onto an opaque colour.
const over = (bg: Rgb, layer: Rgba): Rgb => layer.rgb.map((v, i) => v * layer.alpha + bg[i]! * (1 - layer.alpha)) as Rgb
const channel = (c: number) => {
  const s = c / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
const luminance = ([r, g, b]: Rgb) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

const page = hex(token('--bg-0'))
const GLOWS = ['--glow-violet', '--glow-teal', '--glow-magenta'] as const

// The page under one glow at its centre (bare-page text sits on this).
const underGlow = (glow: string): Rgb => over(page, rgba(token(glow)))

// A glass card over that glow, layer by layer as the `glass` utility paints it (bottom to top).
function glassOver(glow: string): Rgb {
  const brightestFill = { rgb: [255, 255, 255] as Rgb, alpha: rgba(token('--glass-fill-raised')).alpha }
  return [rgba(token('--glass-scrim')), rgba(token('--glass-tint-violet')), rgba(token('--glass-tint-teal')), brightestFill].reduce(
    over,
    underGlow(glow),
  )
}

const TEXT_TOKENS = ['--ink-1', '--ink-2', '--ink-3', '--accent-violet-ink', '--accent-teal-ink', '--status-healthy-ink', '--status-watch-ink', '--status-critical-ink', '--status-serviced-ink']
const PAGE_TEXT_TOKENS = ['--ink-1', '--ink-2']

describe('text tokens meet WCAG AA (4.5:1)', () => {
  it.each(TEXT_TOKENS)('%s on the plain page and on glass under every glow', (name) => {
    const ink = hex(token(name))
    expect(contrast(ink, page)).toBeGreaterThanOrEqual(4.5)
    for (const glow of GLOWS) expect(contrast(ink, glassOver(glow)), `${name} on glass under ${glow}`).toBeGreaterThanOrEqual(4.5)
  })

  it.each(PAGE_TEXT_TOKENS)('%s directly on the page under every glow at its peak', (name) => {
    const ink = hex(token(name))
    for (const glow of GLOWS) expect(contrast(ink, underGlow(glow)), `${name} under ${glow}`).toBeGreaterThanOrEqual(4.5)
  })

  it.each(TEXT_TOKENS)('%s on glass over the 3D stage, with pure white metal behind it', (name) => {
    // The twin's panels lie over a moving render, so the worst backdrop is white (glass-stage, ADR-0044).
    const panel = [rgba(token('--stage-scrim')), rgba(token('--glass-tint-violet')), rgba(token('--glass-tint-teal')), { rgb: [255, 255, 255] as Rgb, alpha: rgba(token('--glass-fill-raised')).alpha }].reduce(over, [255, 255, 255] as Rgb)
    expect(contrast(hex(token(name)), panel)).toBeGreaterThanOrEqual(4.5)
  })

  it('heat-map cell labels on every step of the ramp (HeatGrid, ADR-0031)', () => {
    // Cells are opaque fills, so the label is checked against the step itself: light ink on 0-3, dark ink on 4.
    const light = hex(token('--ink-1'))
    const dark = hex(token('--ink-on-accent'))
    for (const step of ['--heat-0', '--heat-1', '--heat-2', '--heat-3']) {
      expect(contrast(light, hex(token(step))), `--ink-1 on ${step}`).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrast(dark, hex(token('--heat-4'))), '--ink-on-accent on --heat-4').toBeGreaterThanOrEqual(4.5)
    // Step 0 (healthy cells) uses the quieter --ink-2, so the healthy majority recedes.
    expect(contrast(hex(token('--ink-2')), hex(token('--heat-0'))), '--ink-2 on --heat-0').toBeGreaterThanOrEqual(4.5)
  })

  it('heat-map ramp gets lighter at every step (sequential, one hue)', () => {
    const steps = ['--heat-0', '--heat-1', '--heat-2', '--heat-3', '--heat-4'].map((name) => luminance(hex(token(name))))
    for (let i = 1; i < steps.length; i++) expect(steps[i]!).toBeGreaterThan(steps[i - 1]!)
  })

  it('dark text on the solid violet and status fills (buttons, badges)', () => {
    const dark = hex(token('--ink-on-accent'))
    for (const fill of ['--accent-violet', '--status-watch', '--status-critical', '--status-healthy']) {
      expect(contrast(dark, hex(token(fill)))).toBeGreaterThanOrEqual(4.5)
    }
  })
})

// ---- Priority colours (ADR-0040) ---------------------------------------------------------------------------------
// Distance is Euclidean in OKLab x 100, on linear RGB passed through the Machado et al. (2009) full-severity matrices.
// Limits: 8 for red- and green-blind vision, 15 for normal vision, 3:1 against the chart surface.
const PROTAN = [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]]
const DEUTAN = [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]]
const NORMAL = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]

// Follows one alias: "--priority-high: var(--status-watch)" -> the hex of --status-watch.
const solid = (name: string): Rgb => {
  const value = token(name)
  return hex(value.startsWith('var(') ? token(value.slice(4, -1)) : value)
}
function oklab(color: Rgb, vision: number[][]): Rgb {
  const linear = color.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4))
  const [r, g, b] = vision.map((row) => Math.min(1, Math.max(0, row.reduce((sum, m, i) => sum + m * linear[i]!, 0)))) as Rgb
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
const distance = (a: Rgb, b: Rgb, vision: number[][]) => {
  const [x, y] = [oklab(a, vision), oklab(b, vision)]
  return 100 * Math.hypot(...x.map((v, i) => v - y[i]!))
}

describe('priority colours stay apart for colour-blind readers', () => {
  const levels = ['--priority-immediate', '--priority-high', '--priority-medium', '--priority-low']
  // Every pair, not only neighbours: on a day with no High or Medium service, Immediate and Low touch in the stack.
  const pairs = levels.flatMap((a, i) => levels.slice(i + 1).map((b) => [a, b] as const))

  it.each(pairs)('%s and %s', (a, b) => {
    expect(distance(solid(a), solid(b), PROTAN), 'red-blind').toBeGreaterThanOrEqual(8)
    expect(distance(solid(a), solid(b), DEUTAN), 'green-blind').toBeGreaterThanOrEqual(8)
    expect(distance(solid(a), solid(b), NORMAL), 'normal vision').toBeGreaterThanOrEqual(15)
  })

  it.each(levels)('%s is at least 3:1 on the chart surface', (name) => {
    expect(contrast(solid(name), hex(token('--bg-2')))).toBeGreaterThanOrEqual(3)
  })

  it('pill text is AA on its own tint, on glass under every glow', () => {
    // The fills of lib/priority.ts: [ink, tint, alpha].
    const pills = [['--status-critical-ink', '--status-critical', 0.16], ['--status-watch-ink', '--status-watch', 0.14], ['--accent-violet-ink', '--accent-violet', 0.14], ['--ink-2', '--priority-low', 0.1]] as const
    for (const [ink, tint, alpha] of pills) {
      for (const glow of GLOWS) {
        expect(contrast(hex(token(ink)), over(glassOver(glow), { rgb: solid(tint), alpha })), `${ink} under ${glow}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})
