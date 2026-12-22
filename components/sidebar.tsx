"use client"

import { useEffect, useRef, type ReactNode } from "react"
import {
  Activity,
  ArrowLeftRight,
  ChevronRight,
  ChevronsUpDown,
  History,
  Layers,
  LayoutDashboard,
  PanelLeft,
  Pin,
  Wallet,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { MONITORED_ACCOUNTS, PINNED_STRATEGIES, VENUE_META } from "@/lib/venues"
import type { VenueHealth, VenueId } from "@/lib/types"
import { useLocale } from "./providers"
import { FigmaImg, popupClass } from "./primitives"

const MOVE = "duration-(--duration-slow) ease-out-strong group-data-instant/sb:transition-none"
const FADE =
  "transition-opacity duration-(--duration-fast) ease-out-strong group-data-collapsed/sb:opacity-0 group-data-instant/sb:transition-none"

export type NavSection = "overview" | "positions" | "arbitrage" | "trades" | "accounts"

type SidebarProps = {
  collapsed: boolean
  instant: boolean
  isDesktop: boolean
  mobileOpen: boolean
  onToggle: () => void
  onCloseMobile: () => void
  activeNav: NavSection
  onNavigate: (nav: NavSection) => void
  selectedVenue: VenueId | "all"
  onSelectVenue: (v: VenueId | "all") => void
  query: string
  onQuery: (q: string) => void
  venueHealth: VenueHealth[]
  totalEquity: number
}

export function Sidebar({
  collapsed,
  instant,
  isDesktop,
  mobileOpen,
  onToggle,
  onCloseMobile,
  activeNav,
  onNavigate,
  selectedVenue,
  onSelectVenue,
  query,
  onQuery,
  venueHealth,
  totalEquity,
}: SidebarProps) {
  const { t } = useLocale()
  const toggleRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (mobileOpen) toggleRef.current?.focus({ preventScroll: true })
  }, [mobileOpen])

  const pick = (fn: () => void) => () => {
    fn()
    if (!isDesktop) onCloseMobile()
  }

  const navItems: { id: NavSection; label: string; icon: ReactNode }[] = [
    { id: "overview", label: t.navOverview, icon: <LayoutDashboard className="size-3.5 shrink-0" strokeWidth={1.9} /> },
    { id: "positions", label: t.navPositions, icon: <Layers className="size-3.5 shrink-0" strokeWidth={1.9} /> },
    { id: "arbitrage", label: t.navArbitrage, icon: <ArrowLeftRight className="size-3.5 shrink-0" strokeWidth={1.9} /> },
    { id: "trades", label: t.navHistory, icon: <History className="size-3.5 shrink-0" strokeWidth={1.9} /> },
    { id: "accounts", label: t.navAccounts, icon: <Wallet className="size-3.5 shrink-0" strokeWidth={1.9} /> },
  ]

  const venues: VenueId[] = ["lighter-core", "lighter-rh", "txflow", "arcus"]
  const healthMap = new Map(venueHealth.map((v) => [v.venue, v]))
  const liveCount = venueHealth.filter((v) => v.status === "live").length

  return (
    <aside
      aria-label="Sidebar"
      data-collapsed={collapsed || undefined}
      data-instant={instant || undefined}
      data-mobile-open={mobileOpen || undefined}
      inert={!isDesktop && !mobileOpen}
      className={cn(
        "group/sb flex h-full shrink-0 flex-col overflow-hidden border-r border-(--as-line) bg-(--as-surface)",
        "w-(--as-sidebar) data-collapsed:w-(--as-sidebar-rail)",
        "fixed inset-y-0 left-0 z-50 -translate-x-full data-mobile-open:translate-x-0",
        "data-mobile-open:shadow-[16px_0_48px_-8px_rgba(2,21,19,0.35)]",
        "transition-[translate,box-shadow] duration-300 ease-drawer",
        "lg:relative lg:z-20 lg:translate-x-0 lg:shadow-none lg:transition-[width] lg:duration-(--duration-slow) lg:ease-out-strong",
        "data-instant:transition-none lg:data-instant:transition-none"
      )}
    >
      {/* Brand */}
      <div className="flex h-[63px] w-(--as-sidebar) shrink-0 items-center border-b border-(--as-line) p-4">
        <div className="flex items-center gap-2.5">
          <FigmaImg
            name="logo.svg"
            width={30}
            height={22}
            alt={t.brand}
            className={cn("transition-transform group-data-collapsed/sb:-translate-x-[4px]", MOVE)}
          />
          <div className={cn("flex flex-col leading-none", FADE)}>
            <span className="text-sm font-semibold tracking-[-0.28px] text-(--as-ink)">{t.brand}</span>
            <span className="mt-1 text-[11px] font-medium text-(--as-subtle)">{t.brandSub}</span>
          </div>
        </div>
      </div>

      {/* Sidebar toggle */}
      <div
        className={cn(
          "absolute top-0 left-0 z-20 translate-x-[214px] translate-y-4",
          "group-data-collapsed/sb:translate-x-3 group-data-collapsed/sb:translate-y-[75px]",
          "transition-transform",
          MOVE
        )}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                ref={toggleRef}
                type="button"
                onClick={isDesktop ? onToggle : onCloseMobile}
                aria-label={!isDesktop ? t.closeMenu : collapsed ? t.expandSidebar : t.collapseSidebar}
                aria-expanded={isDesktop ? !collapsed : undefined}
                className={cn(
                  "relative after:absolute after:-inset-[5px] lg:after:hidden",
                  "flex size-[30px] cursor-pointer items-center justify-center rounded-lg bg-(--as-surface) text-(--as-muted) shadow-(--as-shadow-control) outline-none",
                  "transition-[background-color,color] duration-[120ms] ease-out-strong",
                  "[@media(hover:hover)]:hover:bg-(--as-sunken) [@media(hover:hover)]:hover:text-(--as-ink) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgba(12,128,118,0.5)]"
                )}
              />
            }
          >
            <PanelLeft className={cn("size-3.5 transition-transform", MOVE, collapsed && "-scale-x-100")} strokeWidth={1.9} />
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8} className="as-popup">
            {!isDesktop ? t.closeMenu : collapsed ? t.expandSidebar : t.collapseSidebar} · ⌘B
          </TooltipContent>
        </Tooltip>
      </div>

      <nav aria-label="Main" className="flex min-h-0 w-(--as-sidebar) flex-1 flex-col overflow-x-hidden overflow-y-auto [scrollbar-width:none]">
        <Section label={t.mainMenu} toggleSlot>
          {navItems.map((item) => (
            <NavRow
              key={item.id}
              collapsed={collapsed}
              label={item.label}
              active={activeNav === item.id}
              icon={item.icon}
              onClick={pick(() => onNavigate(item.id))}
            />
          ))}
        </Section>

        <Section label={t.venuesSection}>
          {venues.map((vId) => {
            const meta = VENUE_META[vId]
            const h = healthMap.get(vId)
            const isSelected = selectedVenue === vId
            const dotColor =
              h?.status === "live"
                ? "#34d399"
                : h?.status === "degraded"
                  ? "#f59e0b"
                  : h?.status === "error"
                    ? "#fb7185"
                    : meta.color
            return (
              <NavRow
                key={vId}
                collapsed={collapsed}
                label={meta.label}
                selected={isSelected}
                trailing={
                  h ? (
                    <span className={cn("text-[11px] font-medium tabular-nums text-(--as-subtle)", FADE)}>
                      {h.latencyMs}ms
                    </span>
                  ) : null
                }
                icon={
                  <span
                    className="flex size-4 shrink-0 items-center justify-center rounded-full"
                    style={{ background: `${meta.color}26`, border: `1px solid ${meta.color}66` }}
                  >
                    <span className="size-1.5 rounded-full" style={{ background: dotColor }} />
                  </span>
                }
                onClick={pick(() => onSelectVenue(isSelected ? "all" : vId))}
              />
            )
          })}
        </Section>

        <Section label={t.walletsSection}>
          {MONITORED_ACCOUNTS.map((acc) => {
            const selected = query.toLowerCase() === acc.address.toLowerCase()
            return (
              <NavRow
                key={acc.id}
                collapsed={collapsed}
                label={acc.label}
                compact
                selected={selected}
                icon={
                  <span
                    className="size-3.5 shrink-0 rounded-full border border-white/25"
                    style={{ background: acc.color }}
                  />
                }
                onClick={pick(() => onQuery(selected ? "" : acc.address))}
              />
            )
          })}
        </Section>

        <Section label={t.pinnedSection} grow>
          {PINNED_STRATEGIES.map((p) => {
            const selected = query.toLowerCase() === p.query.toLowerCase()
            return (
              <NavRow
                key={p.id}
                collapsed={collapsed}
                label={p.name}
                selected={selected}
                icon={<Pin className="size-3.5 shrink-0 text-(--as-accent-fg)" strokeWidth={1.9} />}
                onClick={pick(() => onQuery(selected ? "" : p.query))}
              />
            )
          })}
        </Section>
      </nav>

      {/* Bottom Desk Summary Card */}
      <div
        className={cn(
          "w-(--as-sidebar) shrink-0 border-t border-(--as-line) p-4 transition-[padding] group-data-collapsed/sb:px-[9px]",
          MOVE
        )}
      >
        <DropdownMenu>
          <Tooltip disabled={!collapsed}>
            <TooltipTrigger
              render={
                <DropdownMenuTrigger
                  render={
                    <button
                      type="button"
                      aria-label="Desk status"
                      className={cn(
                        "flex w-full cursor-pointer items-center gap-1 rounded-lg bg-(--as-surface) p-2 text-left shadow-(--as-shadow-control) outline-none",
                        "transition-[background-color,box-shadow,padding]",
                        MOVE,
                        "[@media(hover:hover)]:hover:bg-(--as-sunken) data-popup-open:bg-(--as-sunken)",
                        "group-data-collapsed/sb:p-0 group-data-collapsed/sb:shadow-none group-data-collapsed/sb:hover:bg-transparent",
                        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgba(12,128,118,0.5)]"
                      )}
                    />
                  }
                />
              }
            >
              <span className="flex min-w-0 flex-1 items-center gap-2.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-(--as-avatar-bg) text-xs leading-none font-semibold text-(--as-accent-fg) shadow-(--as-shadow-control)">
                  <Activity className="size-4" strokeWidth={2} />
                </span>
                <span className={cn("flex min-w-0 flex-col justify-center gap-[5px] leading-none font-medium whitespace-nowrap", FADE)}>
                  <span className="text-sm tracking-[-0.21px] text-(--as-ink)">
                    {liveCount}/{venues.length} {t.live}
                  </span>
                  <span className="as-mono text-xs tracking-[-0.12px] text-(--as-subtle)">
                    ${totalEquity.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </span>
              </span>
              <ChevronsUpDown className={cn("size-3.5 shrink-0 text-(--as-subtle)", FADE)} />
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={10} className="as-popup">
              {liveCount}/{venues.length} {t.live} · ${totalEquity.toFixed(2)}
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent side="top" align="start" sideOffset={8} className={cn(popupClass, "w-[232px]")}>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="px-2 py-1.5 text-xs text-(--as-subtle)">{t.venuesSection}</DropdownMenuLabel>
              {venues.map((vId) => {
                const meta = VENUE_META[vId]
                const h = healthMap.get(vId)
                return (
                  <DropdownMenuItem
                    key={vId}
                    className={cn(
                      "cursor-pointer justify-between rounded-md px-2 py-1.5 text-sm font-medium text-(--as-muted) focus:bg-(--as-sunken) focus:text-(--as-ink)"
                    )}
                    onClick={() => onSelectVenue(vId)}
                  >
                    <span>{meta.label}</span>
                    <span className="flex items-center gap-1 text-xs text-(--as-subtle)">
                      {h?.status ?? "…"}
                      <ChevronRight className="size-3" />
                    </span>
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuGroup>
            <DropdownMenuSeparator className="bg-(--as-line)" />
            <DropdownMenuItem
              className="cursor-pointer rounded-md px-2 py-1.5 text-sm font-medium text-(--as-accent-fg) focus:bg-(--as-sunken)"
              onClick={() => {
                onSelectVenue("all")
                onQuery("")
              }}
            >
              {t.allVenues}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  )
}

function Section({
  label,
  children,
  grow,
  toggleSlot,
}: {
  label: string
  children: ReactNode
  grow?: boolean
  toggleSlot?: boolean
}) {
  return (
    <div className={cn("flex flex-col border-b border-(--as-line) p-3", grow && "flex-1 border-b-0")}>
      <div
        className={cn(
          "grid grid-rows-[1fr] transition-[grid-template-rows,opacity] group-data-collapsed/sb:grid-rows-[0fr] group-data-collapsed/sb:opacity-0",
          MOVE
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <p className="p-2 text-xs leading-none font-medium tracking-[-0.24px] whitespace-nowrap text-(--as-subtle)">{label}</p>
        </div>
      </div>
      {toggleSlot && (
        <div
          aria-hidden
          className={cn("grid grid-rows-[0fr] transition-[grid-template-rows] group-data-collapsed/sb:grid-rows-[1fr]", MOVE)}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="h-[38px]" />
          </div>
        </div>
      )}
      <ul className="flex flex-col gap-0.5">{children}</ul>
    </div>
  )
}

function NavRow({
  label,
  icon,
  trailing,
  active,
  selected,
  compact,
  collapsed,
  onClick,
}: {
  label: string
  icon: ReactNode
  trailing?: ReactNode
  active?: boolean
  selected?: boolean
  compact?: boolean
  collapsed: boolean
  onClick: () => void
}) {
  return (
    <li className="flex">
      <Tooltip disabled={!collapsed}>
        <TooltipTrigger
          render={
            <button
              type="button"
              onClick={onClick}
              aria-current={active ? "page" : undefined}
              aria-pressed={selected ?? undefined}
              aria-label={collapsed ? label : undefined}
              className={cn(
                "flex cursor-pointer items-center text-left text-sm leading-none tracking-[-0.28px] whitespace-nowrap outline-none",
                "[transition:background-color_120ms_var(--ease-out),color_120ms_var(--ease-out),width_var(--duration-slow)_var(--ease-out)]",
                "group-data-instant/sb:[transition-property:background-color,color]",
                "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[rgba(12,128,118,0.5)]",
                active
                  ? "-mx-3 w-(--as-sidebar) gap-2 bg-(--as-nav-active) px-5 py-2.5 font-semibold max-lg:py-[13px] text-(--as-ink) [&>svg]:text-(--as-accent-fg)"
                  : cn(
                      "w-full rounded-lg font-medium text-(--as-muted) group-data-collapsed/sb:w-[30px]",
                      compact ? "gap-2 px-[7px] py-[8px] max-lg:py-2.5" : "gap-2 px-2 py-2.5 max-lg:py-[13px]",
                      "[@media(hover:hover)]:hover:bg-(--as-nav-hover) [@media(hover:hover)]:hover:text-(--as-ink)",
                      selected && "bg-(--as-nav-active) text-(--as-ink) [@media(hover:hover)]:hover:bg-(--as-nav-active)"
                    )
              )}
            />
          }
        >
          {icon}
          <span className={cn("min-w-0 flex-1 truncate px-[1px]", FADE)}>{label}</span>
          {trailing}
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={10} className="as-popup">
          {label}
        </TooltipContent>
      </Tooltip>
    </li>
  )
}
