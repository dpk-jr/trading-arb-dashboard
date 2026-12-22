"use client"

import { MoreHorizontal } from "lucide-react"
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
import { useLocale, usePrivacy } from "./providers"
import { popupClass, menuItemClass } from "./primitives"
import type { NavSection } from "./sidebar"

const MASKED_USD = "$••••"

const fmtUsd = (n: number, signed = false, hidden = false) => {
  if (hidden) return MASKED_USD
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
  const { hideEquity } = usePrivacy()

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

  const cards: Array<{
    id: string
    title: string
    value: string
    deltaText: string
    deltaTone: "positive" | "negative" | "neutral"
    subtext: string
    targetSection: NavSection
    breakdown: Array<[string, string]>
  }> = [
    {
      id: "equity",
      title: t.kpiEquity,
      value: fmtUsd(equity, false, hideEquity),
      deltaText: fmtUsd(avail, false, hideEquity),
      deltaTone: "neutral",
      subtext: t.kpiEquitySub,
      targetSection: "accounts",
      breakdown: accounts.map((a) => [a.label, fmtUsd(a.equity, false, hideEquity)]),
    },
    {
      id: "pnl",
      title: t.kpiNetPnl,
      value: fmtUsd(netPnl, true, hideEquity),
      deltaText: fmtUsd(uPnl, true, hideEquity),
      deltaTone: hideEquity ? "neutral" : uPnl >= 0 ? "positive" : "negative",
      subtext: `· ${fmtUsd(rPnl, true, hideEquity)} ${t.kpiNetPnlSub}`,
      targetSection: "trades",
      breakdown: [
        ["Unrealized PnL", fmtUsd(uPnl, true, hideEquity)],
        ["Realized PnL", fmtUsd(rPnl, true, hideEquity)],
      ],
    },
    {
      id: "exposure",
      title: t.kpiExposure,
      value: fmtUsd(totalNtl, false, hideEquity),
      deltaText: `${positions.length} ${t.kpiExposureSub}`,
      deltaTone: "neutral",
      subtext: `L ${fmtUsd(longNtl, false, hideEquity)} / S ${fmtUsd(shortNtl, false, hideEquity)}`,
      targetSection: "positions",
      breakdown: [
        ["Long notional", fmtUsd(longNtl, false, hideEquity)],
        ["Short notional", fmtUsd(shortNtl, false, hideEquity)],
      ],
    },
    {
      id: "arb",
      title: t.kpiArbEdge,
      value: topArb ? `${topArb.priceSpreadBps.toFixed(1)} bps` : "0.0 bps",
      deltaText: topArb ? `${topArb.symbol}` : "—",
      deltaTone: actionableCount > 0 ? "positive" : "neutral",
      subtext: `${actionableCount} ${t.kpiArbEdgeSub}`,
      targetSection: "arbitrage",
      breakdown: arbs.slice(0, 4).map((a) => [a.symbol, `${a.priceSpreadBps.toFixed(1)} bps`]),
    },
  ]

  return (
    <section aria-labelledby="as-overview" className="flex flex-col gap-6 border-b border-(--as-line) bg-(--as-bg) px-6 py-6 max-md:px-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1 max-md:basis-full">
          <h1 id="as-overview" className="text-xl leading-7 font-medium text-(--as-ink)">
            {t.overviewTitle}
          </h1>
          <p className="text-sm leading-5 font-normal text-(--as-muted)">
            {t.overviewSubtitle}
          </p>
        </div>

        {/* Quiet Venue Health Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {data.venueHealth.map((vh) => {
            const active = selectedVenue === vh.venue
            return (
              <button
                key={vh.venue}
                type="button"
                onClick={() => onSelectVenue(active ? "all" : vh.venue)}
                className={cn(
                  "inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-xs font-medium transition-colors duration-150",
                  "shadow-(--as-shadow-control)",
                  active
                    ? "bg-(--as-primary-bg) text-(--as-primary-fg)"
                    : "bg-(--as-surface) text-(--as-muted) hover:bg-(--as-sunken) hover:text-(--as-ink)"
                )}
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    vh.status === "live" ? "bg-(--as-green)" : vh.status === "degraded" ? "bg-[#d97706]" : "bg-(--as-red)"
                  )}
                />
                <span>{vh.label}</span>
                <span className={cn("as-mono text-xs", active ? "opacity-80" : "text-(--as-subtle)")}>
                  {vh.latencyMs}ms
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Unslop Stat Cards: numbers, label, and reference change only — pure flat white/graphite */}
      <div
        className={cn(
          "grid grid-cols-2 gap-4 xl:grid-cols-4",
          "max-md:-mx-4 max-md:flex max-md:snap-x max-md:snap-mandatory max-md:scroll-px-4 max-md:overflow-x-auto max-md:overscroll-x-contain max-md:px-4 max-md:py-1",
          "max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden"
        )}
      >
        {cards.map((card) => (
          <article
            key={card.id}
            className="flex min-w-0 flex-col justify-between gap-4 rounded-xl bg-(--as-surface) p-5 shadow-(--as-shadow-card) max-md:w-[min(80%,280px)] max-md:shrink-0 max-md:snap-start"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="truncate text-sm leading-5 font-normal text-(--as-muted)">
                {card.title}
              </h2>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <button
                      type="button"
                      aria-label={`${card.title} options`}
                      className={cn(
                        "-m-1 flex size-7 cursor-pointer items-center justify-center rounded-lg text-(--as-subtle) outline-none",
                        "transition-colors duration-150 [@media(hover:hover)]:hover:bg-(--as-sunken) [@media(hover:hover)]:hover:text-(--as-ink)",
                        "focus-visible:outline-2 focus-visible:outline-(--as-accent-fg)"
                      )}
                    />
                  }
                >
                  <MoreHorizontal className="size-4" strokeWidth={1.5} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" sideOffset={6} className={cn(popupClass, "w-60")}>
                  <DropdownMenuGroup>
                    <DropdownMenuLabel className="px-2.5 py-1.5 text-xs font-normal text-(--as-subtle)">
                      {t.compareWith}
                    </DropdownMenuLabel>
                    {card.breakdown.map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between gap-2 px-2.5 py-1 text-xs">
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
            </div>

            <div className="flex flex-col gap-2">
              <p
                className={cn(
                  "as-geist tabular truncate text-[28px] leading-none font-medium tracking-[-0.02em]",
                  card.id === "pnl" && !hideEquity
                    ? netPnl >= 0
                      ? "text-(--as-green)"
                      : "text-(--as-red)"
                    : "text-(--as-ink)"
                )}
              >
                {card.value}
              </p>
              <p className="flex items-center gap-1.5 truncate text-xs leading-4">
                <span
                  className={cn(
                    "tabular font-medium",
                    card.deltaTone === "positive"
                      ? "text-(--as-green)"
                      : card.deltaTone === "negative"
                        ? "text-(--as-red)"
                        : "text-(--as-ink)"
                  )}
                >
                  {card.deltaText}
                </span>
                <span className="truncate text-(--as-subtle)">{card.subtext}</span>
              </p>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
