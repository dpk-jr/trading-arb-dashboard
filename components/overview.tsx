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
  onJumpSection,
}: {
  data: DashboardPayload
  selectedVenue: VenueId | "all"
  onJumpSection: (sec: NavSection) => void
}) {
  const { t } = useLocale()
  const { hideEquity } = usePrivacy()

  const accounts = selectedVenue === "all" ? data.accounts : data.accounts.filter((a) => a.venue === selectedVenue)
  const positions = selectedVenue === "all" ? data.positions : data.positions.filter((p) => p.venue === selectedVenue)
  const equity = accounts.reduce((s, a) => s + a.equity, 0)
  const avail = accounts.reduce((s, a) => s + a.availableBalance, 0)
  const uPnl = positions.reduce((s, p) => s + p.unrealizedPnl, 0)
  const rPnl = accounts.reduce((s, a) => s + a.realizedPnl, 0)
  const netPnl = uPnl + rPnl
  const longNtl = positions.filter((p) => p.side === "LONG").reduce((s, p) => s + p.notionalValue, 0)
  const shortNtl = positions.filter((p) => p.side === "SHORT").reduce((s, p) => s + p.notionalValue, 0)
  const totalNtl = longNtl + shortNtl

  const arbFundingLookup = new Map<string, number>()
  for (const row of data.arbitrage) {
    for (const leg of row.venues) {
      arbFundingLookup.set(`${leg.venue}:${row.symbol}`, leg.fundingRate8h)
    }
  }
  const posFunding = positions.map((p) => {
    const rate8h = p.fundingRate8h ?? arbFundingLookup.get(`${p.venue}:${p.symbol}`) ?? 0
    const dir = p.side === "LONG" ? -1 : 1
    return { pos: p, estDaily: dir * p.notionalValue * rate8h * 3 }
  })
  const dailyFundingEst = posFunding.reduce((s, x) => s + x.estDaily, 0)
  const accruedFunding = positions.reduce((s, p) => s + p.fundingPaid, 0)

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
      deltaText: fmtUsd(uPnl, true),
      deltaTone: uPnl >= 0 ? "positive" : "negative",
      subtext: `· ${fmtUsd(rPnl, true, hideEquity)} ${t.kpiNetPnlSub}`,
      targetSection: "trades",
      breakdown: [
        ["Unrealized PnL", fmtUsd(uPnl, true)],
        ["Realized PnL", fmtUsd(rPnl, true, hideEquity)],
      ],
    },
    {
      id: "exposure",
      title: t.kpiExposure,
      value: fmtUsd(totalNtl),
      deltaText: `${positions.length} ${t.kpiExposureSub}`,
      deltaTone: "neutral",
      subtext: `L ${fmtUsd(longNtl)} / S ${fmtUsd(shortNtl)} · Net ${fmtUsd(longNtl - shortNtl, true)}`,
      targetSection: "positions",
      breakdown: [
        ["Long notional", fmtUsd(longNtl)],
        ["Short notional", fmtUsd(shortNtl)],
        ["Net delta (L - S)", fmtUsd(longNtl - shortNtl, true)],
      ],
    },
    {
      id: "funding",
      title: t.kpiFunding,
      value: `${fmtUsd(dailyFundingEst, true)}/d`,
      deltaText: fmtUsd(accruedFunding, true),
      deltaTone: accruedFunding > 0 ? "positive" : accruedFunding < 0 ? "negative" : "neutral",
      subtext: t.kpiFundingSub,
      targetSection: "positions",
      breakdown:
        posFunding.length > 0
          ? Array.from(
              posFunding.reduce((m, { pos, estDaily }) => {
                const label = `${pos.symbol} (${pos.side === "LONG" ? "L" : "S"})`
                m.set(label, (m.get(label) ?? 0) + estDaily)
                return m
              }, new Map<string, number>())
            )
              .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
              .slice(0, 4)
              .map(([label, estDaily]) => [label, `${fmtUsd(estDaily, true)}/d`])
          : [["—", "$0.00/d"]],
    },
  ]

  return (
    <section aria-labelledby="as-overview" className="flex flex-col gap-6 border-b border-(--as-line) bg-(--as-bg) px-6 py-6 max-md:px-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 id="as-overview" className="text-xl leading-7 font-medium text-(--as-ink)">
          {t.overviewTitle}
        </h1>
        <p className="text-sm leading-5 font-normal text-(--as-muted)">
          {t.overviewSubtitle}
        </p>
      </div>

      {/* Unslop Stat Cards: symmetrical 2x2 grid on mobile, 2 cols tablet, 4 cols desktop */}
      <div className="grid grid-cols-2 gap-4 max-md:gap-2.5 xl:grid-cols-4">
        {cards.map((card) => (
          <article
            key={card.id}
            className="flex min-w-0 flex-col justify-between gap-4 rounded-xl bg-(--as-surface) p-5 shadow-(--as-shadow-card) max-md:gap-3 max-md:p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="truncate text-sm leading-5 font-normal text-(--as-muted) max-md:text-xs">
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
                    {card.breakdown.map(([k, v], idx) => (
                      <div key={`${k}-${idx}`} className="flex items-center justify-between gap-2 px-2.5 py-1 text-xs">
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

            <div className="flex flex-col gap-2 max-md:gap-1.5">
              <p
                className={cn(
                  "as-geist tabular truncate text-[28px] leading-none font-medium tracking-[-0.02em] max-md:text-xl",
                  card.id === "pnl" && !hideEquity
                    ? netPnl >= 0
                      ? "text-(--as-green)"
                      : "text-(--as-red)"
                    : card.id === "funding" && dailyFundingEst !== 0
                      ? dailyFundingEst > 0
                        ? "text-(--as-green)"
                        : "text-(--as-red)"
                      : "text-(--as-ink)"
                )}
              >
                {card.value}
              </p>
              <p className="flex items-center gap-1.5 truncate text-xs leading-4 max-md:text-[11px]">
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
