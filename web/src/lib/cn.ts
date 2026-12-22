// Joins class names, skipping falsy values: cn('a', cond && 'b'). Used by every component; no dependency needed.
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}
