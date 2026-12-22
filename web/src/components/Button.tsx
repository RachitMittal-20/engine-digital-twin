// Buttons and button-styled links. Three variants: primary (violet fill, the one main action on a screen),
// glass (secondary, e.g. the TopBar's export), ghost (quiet, inside cards). Pass `href` to get an <a> (downloads,
// other origins), or `to` to get a router <Link> (pages inside the app, no reload; step 7 card actions).
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { cn } from '../lib/cn'

type Variant = 'primary' | 'glass' | 'ghost'
type Size = 'sm' | 'md'

// Glass hover uses `glass-raised` (index.css): brighter fill over the same scrim, so text contrast holds on hover.
const VARIANT: Record<Variant, string> = {
  primary: 'bg-violet text-ink-on-accent hover:bg-violet-ink font-semibold',
  glass: 'glass text-ink-1 hover:glass-raised',
  ghost: 'text-ink-2 hover:text-ink-1 hover:bg-glass-raised',
}

const SIZE: Record<Size, string> = {
  sm: 'h-8 px-3 text-label gap-1.5',
  md: 'h-9 px-3.5 text-body gap-2',
}

interface CommonProps {
  variant?: Variant
  size?: Size
  icon?: LucideIcon
  children: ReactNode
}

type ButtonProps = CommonProps & ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined; to?: undefined }
type LinkProps = CommonProps & AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; disabled?: boolean; to?: undefined }
type RouteProps = CommonProps & { to: string; href?: undefined; className?: string; title?: string }

export function Button(props: ButtonProps | LinkProps | RouteProps) {
  const { variant = 'glass', size = 'md', icon: Icon, children, className, ...rest } = props
  const classes = cn(
    'inline-flex items-center justify-center whitespace-nowrap rounded-control transition-colors duration-(--motion-fast)',
    'disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45',
    VARIANT[variant],
    SIZE[size],
    className,
  )
  const content = (
    <>
      {Icon && <Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />}
      <span>{children}</span>
    </>
  )

  if (rest.to !== undefined) {
    const route = rest as RouteProps
    return (
      <Link to={route.to} title={route.title} className={classes}>
        {content}
      </Link>
    )
  }
  if (rest.href !== undefined) {
    const { disabled, ...anchor } = rest as LinkProps
    // A disabled link keeps its place but cannot be followed or focused.
    return (
      <a {...anchor} className={classes} aria-disabled={disabled || undefined} tabIndex={disabled ? -1 : anchor.tabIndex}>
        {content}
      </a>
    )
  }
  const button = rest as ButtonHTMLAttributes<HTMLButtonElement>
  return (
    <button type="button" {...button} className={classes}>
      {content}
    </button>
  )
}
