"use client"

import type { ReactNode } from "react"
import { ArrowLeftRight, DollarSign, Layers, MoreHorizontal, TrendingUp } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { DashboardPayload, VenueId } from "@/lib/types"
import { useLocale } from "./providers"
import { ColorChip, popupClass, menuItemClass } from "./primitives"
import type { NavSection } from "./sidebar"

const fmtUsd = (n: number, signed = false) => {
  const abs = Math.abs(n).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  if (!signed) return n < 0 ? `-${abs}` : abs
  return n > 0 ? `+${abs}` : n < 0 ? `-${abs}` : abs
}

export function Overview({
  data,
  selectedVenue,
  onSelectVenue,
  onJumpSection,
}: {
  data: DashboardPayload
  selectedVenue: VenueId | "all"
  onSelectVenue: (v: VenueId | "all") => void
  onJumpSection: (sec: NavSection) => void
}) {
  const { t } = useLocale()

  // Compute venue-filtered KPIs if a single venue is selected in the sidebar
  const accounts = selectedVenue === "all" ? data.accounts : data.accounts.filter((a) => a.venue === selectedVenue)
  const positions = selectedVenue === "all" ? data.positions : data.positions.filter((p) => p.venue === selectedVenue)
  const arbs =
    selectedVenue === "all"
      ? data.arbitrage
      : data.arbitrage.filter((a) => a.venues.some((v) => v.venue === selectedVenue))

  const equity = accounts.reduce((s, a) => s + a.equity, 0)
  const avail = accounts.reduce((s, a) => s + a.availableBalance, 0)
  const uPnl = positions.reduce((s, p) => s + p.unrealizedPnl, 0)
  const rPnl = accounts.reduce((s, a) => s + a.realizedPnl, 0)
  const netPnl = uPnl + rPnl
  const longNtl = positions.filter((p) => p.side === "LONG").reduce((s, p) => s + p.notionalValue, 0)
  const shortNtl = positions.filter((p) => p.side === "SHORT").reduce((s, p) => s + p.notionalValue, 0)
  const totalNtl = longNtl + shortNtl
  const topArb = arbs[0]
  const actionableCount = arbs.filter((a) => a.signal === "ACTIONABLE").length

  const fmtCompact = (n: number) =>
    "$" +
    Math.abs(n).toLocaleString("en-US", {
      minimumFractionDigits: Math.abs(n) < 10 ? 2 : 0,
      maximumFractionDigits: Math.abs(n) < 10 ? 2 : 0,
    })

  const cards: Array<{
    id: string
    title: string
    value: string
    deltaText: string
    deltaPositive: boolean | null
    subtext: string
    color: string
    icon: ReactNode
    targetSection: NavSection
    breakdown: Array<[string, string]>
  }> = [
    {
      id: "equity",
      title: t.kpiEquity,
      value: fmtUsd(equity),
      deltaText: fmtUsd(avail),
      deltaPositive: null,
      subtext: t.kpiEquitySub,
      color: "#0C8076",
      icon: <DollarSign className="size-4 text-[#C6FFFC]" strokeWidth={2.2} />,
      targetSection: "accounts",
      breakdown: accounts.map((a) => [a.label, fmtUsd(a.equity)]),
    },
    {
      id: "pnl",
      title: t.kpiNetPnl,
      value: fmtUsd(netPnl, true),
      deltaText: fmtUsd(uPnl, true),
      deltaPositive: uPnl >= 0,
      subtext: `rPnL ${fmtUsd(rPnl, true)}`,
      color: "#086057",
      icon: <TrendingUp className="size-4 text-[#C6FFFC]" strokeWidth={2.2} />,
      targetSection: "trades",
      breakdown: [
        ["Unrealized PnL", fmtUsd(uPnl, true)],
        ["Realized PnL", fmtUsd(rPnl, true)],
      ],
    },
    {
      id: "exposure",
      title: t.kpiExposure,
      value: fmtUsd(totalNtl),
      deltaText: `${positions.length} pos`,
      deltaPositive: positions.length > 0 ? true : null,
      subtext: `L ${fmtCompact(longNtl)} · S ${fmtCompact(shortNtl)}`,
      color: "#07433F",
      icon: <Layers className="size-4 text-[#C6FFFC]" strokeWidth={2.2} />,
      targetSection: "positions",
      breakdown: [
        ["Long Notional", fmtUsd(longNtl)],
        ["Short Notional", fmtUsd(shortNtl)],
      ],
    },
    {
      id: "arb",
      title: t.kpiArbEdge,
      value: topArb ? `${topArb.priceSpreadBps.toFixed(1)} bps` : "0.0 bps",
      deltaText: topArb ? `${topArb.fundingSpreadApr.toFixed(1)}% APR` : "0.0% APR",
      deltaPositive: actionableCount > 0,
      subtext: topArb ? `${topArb.symbol} · ${actionableCount} ${t.actionable}` : t.kpiArbEdgeSub,
      color: "#021513",
      icon: <ArrowLeftRight className="size-4 text-[#C6FFFC]" strokeWidth={2.2} />,
      targetSection: "arbitrage",
      breakdown: arbs.slice(0, 4).map((a) => [a.symbol, `${a.priceSpreadBps.toFixed(1)} bps (${a.fundingSpreadApr.toFixed(1)}% APR)`]),
    },
  ]

  const updatedTime = new Date(data.generatedAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })

  return (
    <section aria-labelledby="as-overview" className="flex flex-col gap-5 border-b border-(--as-line) bg-(--as-bg) px-4 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 max-md:basis-full">
          <h1 id="as-overview" className="text-base leading-[1.4] font-semibold tracking-[-0.32px] text-(--as-ink)">
            {t.overviewTitle}
          </h1>
          <p className="text-sm leading-snug font-medium tracking-[-0.28px] text-(--as-muted)">
            {t.overviewSubtitle}
          </p>
        </div>

        {/* Venue Health Badges */}
        <div className="flex flex-wrap items-center gap-1.5">
          {data.venueHealth.map((vh) => {
            const active = selectedVenue === vh.venue
            return (
              <button
                key={vh.venue}
                type="button"
                onClick={() => onSelectVenue(active ? "all" : vh.venue)}
                className={cn(
                  "inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors",
                  "shadow-(--as-shadow-control)",
                  active
                    ? "bg-(--as-blue) text-white"
                    : "bg-(--as-surface) text-(--as-muted) hover:bg-(--as-sunken) hover:text-(--as-ink)"
                )}
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    vh.status === "live" ? "bg-[#34d399]" : vh.status === "degraded" ? "bg-[#f59e0b]" : "bg-[#fb7185]"
                  )}
                />
                <span>{vh.label}</span>
                <span className={cn("as-mono text-[11px]", active ? "text-[#C6FFFC]" : "text-(--as-subtle)")}>
                  {vh.latencyMs}ms
                </span>
              </button>
            )
          })}
          <span className="as-mono ml-1 hidden text-xs text-(--as-subtle) sm:inline">
            {t.lastUpdated} {updatedTime}
          </span>
        </div>
      </div>

      <div
        className={cn(
          "grid grid-cols-2 gap-3 xl:grid-cols-4",
          "max-md:-mx-4 max-md:-my-1 max-md:flex max-md:snap-x max-md:snap-mandatory max-md:scroll-px-4 max-md:overflow-x-auto max-md:overscroll-x-contain max-md:px-4 max-md:py-1",
          "max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden"
        )}
      >
        {cards.map((card) => (
          <article
            key={card.id}
            className="flex min-w-0 flex-col overflow-hidden rounded-2xl bg-(--as-surface) shadow-(--as-shadow-card) max-md:w-[min(80%,290px)] max-md:shrink-0 max-md:snap-start"
          >
            <header className="flex items-center gap-3 border-b border-(--as-line) bg-(--as-sunken) p-4">
              <ColorChip color={card.color} className="size-[30px] rounded-lg">
                {card.icon}
              </ColorChip>
              <h2 className="min-w-0 flex-1 truncate text-sm leading-none font-semibold tracking-[-0.28px] text-(--as-ink)">
                {card.title}
              </h2>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <button
                      type="button"
                      aria-label={`${card.title} options`}
                      className={cn(
                        "-m-1.5 flex size-[26px] cursor-pointer max-md:-m-[13px] max-md:size-10 items-center justify-center rounded-md text-(--as-muted) outline-none",
                        "transition-[background-color] duration-[120ms] ease-out-strong",
                        "[@media(hover:hover)]:hover:bg-(--as-nav-hover) data-popup-open:bg-(--as-nav-hover)",
                        "focus-visible:outline-2 focus-visible:outline-[rgba(12,128,118,0.5)]"
                      )}
                    />
                  }
                >
                  <MoreHorizontal className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" sideOffset={6} className={cn(popupClass, "w-60")}>
                  <DropdownMenuGroup>
                    <DropdownMenuLabel className="px-2 py-1.5 text-xs text-(--as-subtle)">{t.compareWith}</DropdownMenuLabel>
                    {card.breakdown.map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between gap-2 px-2 py-1 text-xs">
                        <span className="truncate text-(--as-muted)">{k}</span>
                        <span className="as-mono shrink-0 font-medium text-(--as-ink)">{v}</span>
                      </div>
                    ))}
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator className="bg-(--as-line)" />
                  <DropdownMenuItem
                    className={menuItemClass}
                    onClick={() => {
                      navigator.clipboard?.writeText(card.value).catch(() => {})
                      toast.success(t.copied(card.value))
                    }}
                  >
                    {t.copyValue}
                  </DropdownMenuItem>
                  <DropdownMenuItem className={menuItemClass} onClick={() => onJumpSection(card.targetSection)}>
                    {t.viewSection}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </header>
            <div className="as-geist flex flex-col justify-center gap-2 overflow-hidden p-4 whitespace-nowrap">
              <p
                className={cn(
                  "truncate text-2xl leading-[1.24] font-semibold tracking-[-0.48px]",
                  card.id === "pnl" ? (netPnl >= 0 ? "text-(--as-green)" : "text-(--as-red)") : "text-(--as-ink)"
                )}
              >
                {card.value}
              </p>
              <p className="flex items-center gap-1.5 text-xs sm:text-sm leading-[1.24] tracking-[-0.24px]">
                <span
                  className={cn(
                    "font-semibold",
                    card.deltaPositive === true
                      ? "text-(--as-green)"
                      : card.deltaPositive === false
                        ? "text-(--as-red)"
                        : "text-(--as-accent-fg)"
                  )}
                >
                  {card.deltaText}
                </span>
                <span className="truncate font-normal text-(--as-muted)">{card.subtext}</span>
              </p>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
