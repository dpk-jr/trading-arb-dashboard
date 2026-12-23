"use client"

import { useEffect, useRef, type ReactNode } from "react"
import {
  ArrowLeftRight,
  History,
  Layers,
  LayoutDashboard,
  LogOut,
  PanelLeft,
  Wallet,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useLocale, usePrivacy } from "./providers"

const MOVE = "duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-data-instant/sb:transition-none"
const FADE =
  "transition-opacity duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] group-data-collapsed/sb:opacity-0 group-data-instant/sb:transition-none"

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
  totalEquity: number
  onSignOut: () => void
}

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      className={cn("shrink-0", className)}
    >
      <rect x="2" y="2" width="20" height="20" rx="6" stroke="currentColor" strokeWidth="1.5" className="text-(--as-line)" />
      <path d="M7 15.5L10.5 11.5L13.5 13.5L17 8.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="text-(--as-accent-fg)" />
      <circle cx="17" cy="8.5" r="1.5" fill="currentColor" className="text-(--as-accent-fg)" />
    </svg>
  )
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
  totalEquity,
  onSignOut,
}: SidebarProps) {
  const { t } = useLocale()
  const { hideEquity } = usePrivacy()
  const toggleRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (mobileOpen) toggleRef.current?.focus({ preventScroll: true })
  }, [mobileOpen])

  const pick = (fn: () => void) => () => {
    fn()
    if (!isDesktop) onCloseMobile()
  }

  const navItems: { id: NavSection; label: string; icon: ReactNode }[] = [
    { id: "overview", label: t.navOverview, icon: <LayoutDashboard className="size-4 shrink-0" strokeWidth={1.5} /> },
    { id: "positions", label: t.navPositions, icon: <Layers className="size-4 shrink-0" strokeWidth={1.5} /> },
    { id: "arbitrage", label: t.navArbitrage, icon: <ArrowLeftRight className="size-4 shrink-0" strokeWidth={1.5} /> },
    { id: "trades", label: t.navHistory, icon: <History className="size-4 shrink-0" strokeWidth={1.5} /> },
    { id: "accounts", label: t.navAccounts, icon: <Wallet className="size-4 shrink-0" strokeWidth={1.5} /> },
  ]

  const equityLabel = hideEquity
    ? "$••••"
    : `$${totalEquity.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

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
        "data-mobile-open:shadow-[16px_0_48px_-8px_rgba(0,0,0,0.18)]",
        "transition-[translate,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
        "lg:relative lg:z-20 lg:translate-x-0 lg:shadow-none lg:transition-[width] lg:duration-200 lg:ease-[cubic-bezier(0.22,1,0.36,1)]",
        "data-instant:transition-none lg:data-instant:transition-none"
      )}
    >
      {/* Brand row: 64px height */}
      <div className="flex h-16 w-(--as-sidebar) shrink-0 items-center border-b border-(--as-line) px-4">
        <div className="flex items-center gap-2.5">
          <BrandMark className={cn("transition-transform group-data-collapsed/sb:-translate-x-0.5", MOVE)} />
          <div className={cn("flex flex-col leading-none", FADE)}>
            <span className="text-base font-medium text-(--as-ink)">{t.brand}</span>
            <span className="mt-1 text-xs font-normal text-(--as-subtle)">{t.brandSub}</span>
          </div>
        </div>
      </div>

      {/* Sidebar toggle */}
      <div
        className={cn(
          "absolute top-0 left-0 z-20 translate-x-[208px] translate-y-4",
          "group-data-collapsed/sb:translate-x-3 group-data-collapsed/sb:translate-y-20",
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
                  "relative after:absolute after:-inset-1 lg:after:hidden",
                  "flex size-8 cursor-pointer items-center justify-center rounded-lg bg-(--as-surface) text-(--as-muted) shadow-(--as-shadow-control) outline-none",
                  "transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
                  "[@media(hover:hover)]:hover:bg-(--as-sunken) [@media(hover:hover)]:hover:text-(--as-ink) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--as-accent-fg)"
                )}
              />
            }
          >
            <PanelLeft className={cn("size-4 transition-transform", MOVE, collapsed && "-scale-x-100")} strokeWidth={1.5} />
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8} className="as-popup">
            {!isDesktop ? t.closeMenu : collapsed ? t.expandSidebar : t.collapseSidebar} · ⌘B
          </TooltipContent>
        </Tooltip>
      </div>

      <nav aria-label="Main" className="flex min-h-0 w-(--as-sidebar) flex-1 flex-col overflow-x-hidden overflow-y-auto [scrollbar-width:none]">
        <Section label={t.mainMenu} toggleSlot first grow>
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
      </nav>

      {/* Bottom Total Equity + Sign out */}
      <div
        className={cn(
          "flex w-(--as-sidebar) shrink-0 flex-col gap-2 border-t border-(--as-line) p-4 transition-[padding] group-data-collapsed/sb:px-3",
          MOVE
        )}
      >
        <Tooltip disabled={!collapsed}>
          <TooltipTrigger
            render={
              <button
                type="button"
                onClick={pick(() => onNavigate("accounts"))}
                aria-label={collapsed ? `${t.kpiEquity}: ${equityLabel}` : undefined}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2.5 rounded-lg bg-(--as-surface) p-2 text-left shadow-(--as-shadow-control) outline-none",
                  "transition-[background-color,padding] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
                  "[@media(hover:hover)]:hover:bg-(--as-sunken)",
                  "group-data-collapsed/sb:p-0 group-data-collapsed/sb:shadow-none group-data-collapsed/sb:hover:bg-transparent",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--as-accent-fg)"
                )}
              />
            }
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-(--as-sunken) text-(--as-muted)">
              <Wallet className="size-4" strokeWidth={1.5} />
            </span>
            <span className={cn("flex min-w-0 flex-col justify-center gap-1 leading-none whitespace-nowrap", FADE)}>
              <span className="text-sm font-medium text-(--as-ink)">{t.kpiEquity}</span>
              <span className="as-mono text-xs text-(--as-subtle)">{equityLabel}</span>
            </span>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={10} className="as-popup">
            {equityLabel}
          </TooltipContent>
        </Tooltip>

        <Tooltip disabled={!collapsed}>
          <TooltipTrigger
            render={
              <button
                type="button"
                onClick={onSignOut}
                aria-label={collapsed ? t.signOut : undefined}
                className={cn(
                  "flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left text-sm leading-none whitespace-nowrap text-(--as-muted) outline-none",
                  "transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
                  "group-data-collapsed/sb:w-8 group-data-collapsed/sb:px-2",
                  "[@media(hover:hover)]:hover:bg-(--as-red)/10 [@media(hover:hover)]:hover:text-(--as-red)",
                  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--as-accent-fg)"
                )}
              />
            }
          >
            <LogOut className="size-4 shrink-0" strokeWidth={1.5} />
            <span className={cn("min-w-0 flex-1 truncate", FADE)}>{t.signOut}</span>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={10} className="as-popup">
            {t.signOut}
          </TooltipContent>
        </Tooltip>
      </div>
    </aside>
  )
}

function Section({
  label,
  children,
  grow,
  toggleSlot,
  first,
}: {
  label: string
  children: ReactNode
  grow?: boolean
  toggleSlot?: boolean
  first?: boolean
}) {
  return (
    <div className={cn("flex flex-col border-b border-(--as-line) px-3 pb-3", first ? "pt-3" : "pt-5", grow && "flex-1 border-b-0")}>
      <div
        className={cn(
          "grid grid-rows-[1fr] transition-[grid-template-rows,opacity] group-data-collapsed/sb:grid-rows-[0fr] group-data-collapsed/sb:opacity-0",
          MOVE
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <p className="px-2 pb-2 text-xs leading-4 font-normal whitespace-nowrap text-(--as-subtle)">{label}</p>
        </div>
      </div>
      {toggleSlot && (
        <div
          aria-hidden
          className={cn("grid grid-rows-[0fr] transition-[grid-template-rows] group-data-collapsed/sb:grid-rows-[1fr]", MOVE)}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="h-10" />
          </div>
        </div>
      )}
      <ul className="flex flex-col gap-1">{children}</ul>
    </div>
  )
}

function NavRow({
  label,
  icon,
  trailing,
  active,
  selected,
  collapsed,
  onClick,
}: {
  label: string
  icon: ReactNode
  trailing?: ReactNode
  active?: boolean
  selected?: boolean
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
                "flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left text-sm leading-none whitespace-nowrap outline-none",
                "transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
                "group-data-collapsed/sb:w-8 group-data-collapsed/sb:px-2",
                "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--as-accent-fg)",
                active
                  ? "bg-(--as-nav-active) font-medium text-(--as-ink) [&>svg]:text-(--as-accent-fg)"
                  : cn(
                      "font-normal text-(--as-muted) [&>svg]:text-(--as-subtle)",
                      "[@media(hover:hover)]:hover:bg-(--as-nav-hover) [@media(hover:hover)]:hover:text-(--as-ink)",
                      selected && "bg-(--as-nav-active) font-medium text-(--as-ink)"
                    )
              )}
            />
          }
        >
          {icon}
          <span className={cn("min-w-0 flex-1 truncate", FADE)}>{label}</span>
          {trailing}
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={10} className="as-popup">
          {label}
        </TooltipContent>
      </Tooltip>
    </li>
  )
}
