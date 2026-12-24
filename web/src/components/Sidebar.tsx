// The left navigation: our logo mark, two groups of sections (Monitor, Act) and live badge counts (critical engines
// on Fleet, urgent services on Maintenance). The foot holds the design-system link in development builds only.
// The active item gets a glass pill that slides between items (framer-motion layoutId; instant under reduced motion).
// Collapses to an icon rail below lg. Every link here has a route in router.tsx (checked by routes.test.ts).
import { motion } from 'framer-motion'
import { Activity, Boxes, LayoutDashboard, Palette, Wrench, type LucideIcon } from 'lucide-react'
import { NavLink } from 'react-router'
import { cn } from '../lib/cn'
import { selectPlan, useFleetStore } from '../state/fleetStore'
import { LogoMark } from './LogoMark'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  /** Live count shown as a badge; 0 or undefined hides it. */
  badge?: { count: number; label: string; tone: 'critical' | 'watch' }
}

// Badge sources. Fleet: engines Critical now (snapshot). Maintenance: Immediate + High items in the plan, which rides in the snapshot (ADR-0034).
function useBadges() {
  const critical = useFleetStore((s) => s.snapshot?.counts.critical ?? 0)
  const plan = useFleetStore(selectPlan)
  const urgent = plan?.items.filter((i) => i.priority === 'Immediate' || i.priority === 'High').length ?? 0
  return { critical, urgent }
}

export function Sidebar() {
  const { critical, urgent } = useBadges()

  const groups: { label: string; items: NavItem[] }[] = [
    {
      label: 'Monitor',
      items: [
        { to: '/', label: 'Overview', icon: LayoutDashboard },
        { to: '/fleet', label: 'Fleet', icon: Boxes, badge: { count: critical, label: 'critical engines', tone: 'critical' } },
        { to: '/twin', label: 'Digital twin', icon: Activity },
      ],
    },
    {
      label: 'Act',
      items: [
        { to: '/maintenance', label: 'Maintenance', icon: Wrench, badge: { count: urgent, label: 'urgent services', tone: 'watch' } },
      ],
    },
  ]
  // Empty in a production build, so the list is then left out (no empty list for screen readers).
  const foot: NavItem[] = import.meta.env.DEV ? [{ to: '/styleguide', label: 'Design system', icon: Palette }] : []

  return (
    <nav
      aria-label="Main"
      className="sticky top-0 flex h-dvh w-[4.5rem] shrink-0 flex-col gap-6 border-r border-glass-border bg-bg-1/70 px-3 py-5 backdrop-blur-xl lg:w-60 lg:px-4"
    >
      {/* Wordmark: our own name and mark. */}
      <div className="flex items-center gap-3 px-1.5">
        <LogoMark size={32} className="shrink-0" />
        <div className="hidden min-w-0 lg:block">
          <p className="text-body font-semibold leading-tight text-ink-1">Engine Twin</p>
          <p className="text-caption text-ink-3">Simulated turbofan fleet</p>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-5">
        {groups.map((group) => (
          <div key={group.label}>
            <p className="mb-1.5 hidden px-3 text-caption font-medium text-ink-3 lg:block">{group.label}</p>
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => (
                <li key={item.to}>
                  <NavEntry item={item} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {foot.length > 0 && (
        <ul className="flex flex-col gap-0.5">
          {foot.map((item) => (
            <li key={item.to}>
              <NavEntry item={item} />
            </li>
          ))}
        </ul>
      )}
    </nav>
  )
}

// One link. NavLink sets aria-current="page" on the active one; the pill and the colours follow it.
function NavEntry({ item }: { item: NavItem }) {
  const Icon = item.icon
  const badge = item.badge && item.badge.count > 0 ? item.badge : undefined
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      title={item.label}
      className={({ isActive }) =>
        cn(
          'group relative flex h-10 items-center gap-3 rounded-inner px-3 text-body transition-colors duration-(--motion-fast)',
          'justify-center lg:justify-start',
          isActive ? 'text-ink-1' : 'text-ink-2 hover:bg-white/4 hover:text-ink-1',
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <motion.span
              layoutId="sidebar-active-pill"
              aria-hidden
              className="absolute inset-0 rounded-inner bg-glass-raised ring-1 ring-inset ring-glass-border-strong"
              style={{ boxShadow: 'inset 0 0 24px -12px var(--accent-violet)' }}
              transition={{ type: 'spring', stiffness: 500, damping: 40 }}
            />
          )}
          <Icon aria-hidden className={cn('relative size-[1.125rem] shrink-0', isActive && 'text-violet-ink')} strokeWidth={1.75} />
          <span className="relative hidden flex-1 truncate lg:inline">{item.label}</span>
          <span className="sr-only lg:hidden">{item.label}</span>
          {badge && (
            <span
              aria-label={`${badge.count} ${badge.label}`}
              className={cn(
                'num relative grid h-5 min-w-5 place-items-center rounded-pill px-1.5 text-caption font-semibold',
                'absolute right-1 top-1 lg:static',
                badge.tone === 'critical' ? 'bg-critical text-ink-on-accent' : 'bg-watch text-ink-on-accent',
              )}
            >
              {badge.count}
            </span>
          )}
        </>
      )}
    </NavLink>
  )
}
