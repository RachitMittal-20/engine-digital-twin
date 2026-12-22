// Reads a design token (src/styles/tokens.css) at run time, so canvas and SVG code that cannot use CSS classes
// (ECharts in charts/echartsTheme.ts) still draws with the same values. Never hard-code a token's hex in TS.
export function cssVar(name: `--${string}`, fallback = ''): string {
  if (typeof document === 'undefined') return fallback
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}
