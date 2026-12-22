"use client"

import { useMemo, useState, type ReactNode } from "react"
import { ArrowDown, ArrowUp, ChevronDown, Filter, ListFilter } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { AccountSummary, ArbitrageRow, PositionRow, TradeRow, VenueId } from "@/lib/types"
import { VENUE_META } from "@/lib/venues"
import { useLocale } from "./providers"
import { controlClass, menuItemClass, popupClass } from "./primitives"
import { BottomSheet, SheetClose } from "./sheet"

export type MonitorTab = "positions" | "arbitrage" | "trades" | "accounts"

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

const fmtPrice = (n: number) =>
  n >= 1000
    ? n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : n >= 1
      ? n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })
      : n.toLocaleString("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 6 })

export function DeskMonitor({
  activeTab,
  onTabChange,
  positions,
  arbitrage,
  trades,
  accounts,
  selectedVenue,
  onSelectVenue,
  hasQuery,
  onReset,
}: {
  activeTab: MonitorTab
  onTabChange: (tab: MonitorTab) => void
  positions: PositionRow[]
  arbitrage: ArbitrageRow[]
  trades: TradeRow[]
  accounts: AccountSummary[]
  selectedVenue: VenueId | "all"
  onSelectVenue: (v: VenueId | "all") => void
  hasQuery: boolean
  onReset: () => void
}) {
  const { t } = useLocale()
  const [sideFilter, setSideFilter] = useState<"all" | "LONG" | "SHORT">("all")
  const [signalFilter, setSignalFilter] = useState<"all" | "ACTIONABLE" | "WATCH">("all")
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc")
  const [sheetOpen, setSheetOpen] = useState(false)

  const filteredPositions = useMemo(() => {
    const out = positions.filter((p) => (sideFilter === "all" ? true : p.side === sideFilter))
    return out.sort((a, b) => (sortDir === "desc" ? b.unrealizedPnl - a.unrealizedPnl : a.unrealizedPnl - b.unrealizedPnl))
  }, [positions, sideFilter, sortDir])

  const filteredArb = useMemo(() => {
    const out = arbitrage.filter((a) => (signalFilter === "all" ? true : a.signal === signalFilter))
    return out.sort((a, b) =>
      sortDir === "desc" ? b.priceSpreadBps - a.priceSpreadBps : a.priceSpreadBps - b.priceSpreadBps
    )
  }, [arbitrage, signalFilter, sortDir])

  const filteredTrades = useMemo(() => {
    const out = trades.filter((tr) =>
      sideFilter === "all" ? true : sideFilter === "LONG" ? tr.side === "BUY" : tr.side === "SELL"
    )
    return out.sort((a, b) => (sortDir === "desc" ? b.timestamp - a.timestamp : a.timestamp - b.timestamp))
  }, [trades, sideFilter, sortDir])

  const filteredAccounts = useMemo(() => {
    return [...accounts].sort((a, b) => (sortDir === "desc" ? b.equity - a.equity : a.equity - b.equity))
  }, [accounts, sortDir])

  const activeCount =
    (selectedVenue !== "all" ? 1 : 0) +
    (activeTab === "arbitrage" ? (signalFilter !== "all" ? 1 : 0) : sideFilter !== "all" ? 1 : 0)

  const currentRowCount =
    activeTab === "positions"
      ? filteredPositions.length
      : activeTab === "arbitrage"
        ? filteredArb.length
        : activeTab === "trades"
          ? filteredTrades.length
          : filteredAccounts.length

  const tabs: { id: MonitorTab; label: string; count: number }[] = [
    { id: "positions", label: t.tabPositions, count: positions.length },
    { id: "arbitrage", label: t.tabArbitrage, count: arbitrage.length },
    { id: "trades", label: t.tabTrades, count: trades.length },
    { id: "accounts", label: t.tabAccounts, count: accounts.length },
  ]

  const venues: { id: VenueId | "all"; label: string }[] = [
    { id: "all", label: t.allVenues },
    { id: "lighter-core", label: VENUE_META["lighter-core"].label },
    { id: "lighter-rh", label: VENUE_META["lighter-rh"].label },
    { id: "txflow", label: VENUE_META.txflow.label },
    { id: "arcus", label: VENUE_META.arcus.label },
  ]

  const filtered = selectedVenue !== "all" || sideFilter !== "all" || signalFilter !== "all" || hasQuery

  const resetAll = () => {
    setSideFilter("all")
    setSignalFilter("all")
    onReset()
  }

  return (
    <section
      id="desk-monitor"
      aria-labelledby="as-desk-monitor"
      className="flex flex-1 flex-col gap-5 bg-(--as-bg) px-4 py-5"
    >
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
          <h2 id="as-desk-monitor" className="text-base leading-[1.4] font-semibold tracking-[-0.32px] text-(--as-ink)">
            {t.monitorTitle}
          </h2>
          <div
            role="tablist"
            aria-label={t.monitorTitle}
            className="flex flex-wrap items-center gap-1 rounded-xl bg-(--as-sunken) p-1 shadow-(--as-shadow-control)"
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onTabChange(tab.id)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors",
                    active
                      ? "bg-(--as-blue) text-white shadow-xs"
                      : "text-(--as-muted) hover:text-(--as-ink)"
                  )}
                >
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      "as-mono rounded-full px-1.5 py-0.5 text-[10px] leading-none",
                      active ? "bg-white/20 text-[#C6FFFC]" : "bg-(--as-surface) text-(--as-subtle)"
                    )}
                  >
                    {tab.count}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Mobile Filter Sheet */}
        <BottomSheet
          title={t.filtersBtn}
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          trigger={
            <button type="button" className={cn(controlClass, "md:hidden")}>
              <ListFilter aria-hidden className="size-3.5 shrink-0" strokeWidth={1.85} />
              <span>{t.filtersBtn}</span>
              {activeCount > 0 && (
                <span className="flex size-5 items-center justify-center rounded-full bg-(--as-blue) text-xs font-semibold text-white">
                  {activeCount}
                </span>
              )}
            </button>
          }
          footer={
            <>
              <button
                type="button"
                disabled={!filtered}
                onClick={resetAll}
                className={cn(controlClass, "flex-1 justify-center disabled:opacity-50")}
              >
                {t.clearAll}
              </button>
              <SheetClose className="flex h-10 flex-1 cursor-pointer items-center justify-center rounded-lg bg-(--as-blue) text-sm font-medium text-white shadow-(--as-shadow-chip)">
                {t.showCount(currentRowCount)}
              </SheetClose>
            </>
          }
        >
          <div className="flex flex-col gap-5 px-2 py-2">
            <div className="flex flex-col gap-2">
              <p className="text-xs font-medium text-(--as-subtle)">{t.filterVenue}</p>
              <div className="flex flex-wrap gap-2">
                {venues.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => onSelectVenue(v.id)}
                    className={cn(
                      controlClass,
                      "h-10 px-3",
                      selectedVenue === v.id && "bg-(--as-nav-active) text-(--as-accent-fg) ring-1 ring-(--as-blue)"
                    )}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
            </div>
            {activeTab === "arbitrage" ? (
              <div className="flex flex-col gap-2">
                <p className="text-xs font-medium text-(--as-subtle)">{t.filterSignal}</p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["all", t.filterAll],
                      ["ACTIONABLE", t.actionable],
                      ["WATCH", t.watch],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSignalFilter(id)}
                      className={cn(
                        controlClass,
                        "h-10 px-3",
                        signalFilter === id && "bg-(--as-nav-active) text-(--as-accent-fg) ring-1 ring-(--as-blue)"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              activeTab !== "accounts" && (
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-medium text-(--as-subtle)">{t.filterSide}</p>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        ["all", t.filterAll],
                        ["LONG", t.long],
                        ["SHORT", t.short],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setSideFilter(id)}
                        className={cn(
                          controlClass,
                          "h-10 px-3",
                          sideFilter === id && "bg-(--as-nav-active) text-(--as-accent-fg) ring-1 ring-(--as-blue)"
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )
            )}
          </div>
        </BottomSheet>

        {/* Desktop Filter Dropdowns */}
        <div className="flex items-center gap-2 max-md:hidden">
          <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className={controlClass} />}>
              <Filter className="size-3.5 text-(--as-subtle)" />
              <span className={cn(selectedVenue !== "all" && "text-(--as-ink)")}>
                {venues.find((v) => v.id === selectedVenue)?.label}
              </span>
              <ChevronDown className="size-3.5 text-(--as-subtle)" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={6} className={cn(popupClass, "w-44")}>
              <DropdownMenuRadioGroup value={selectedVenue} onValueChange={(v) => onSelectVenue(v as VenueId | "all")}>
                {venues.map((v) => (
                  <DropdownMenuRadioItem key={v.id} value={v.id} className={menuItemClass}>
                    {v.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          {activeTab === "arbitrage" ? (
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className={controlClass} />}>
                <span className={cn(signalFilter !== "all" && "text-(--as-ink)")}>
                  {signalFilter === "all" ? t.filterSignal : signalFilter === "ACTIONABLE" ? t.actionable : t.watch}
                </span>
                <ChevronDown className="size-3.5 text-(--as-subtle)" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={6} className={cn(popupClass, "w-40")}>
                <DropdownMenuRadioGroup value={signalFilter} onValueChange={(v) => setSignalFilter(v as typeof signalFilter)}>
                  <DropdownMenuRadioItem value="all" className={menuItemClass}>
                    {t.filterAll}
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="ACTIONABLE" className={menuItemClass}>
                    {t.actionable}
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="WATCH" className={menuItemClass}>
                    {t.watch}
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            activeTab !== "accounts" && (
              <DropdownMenu>
                <DropdownMenuTrigger render={<button type="button" className={controlClass} />}>
                  <span className={cn(sideFilter !== "all" && "text-(--as-ink)")}>
                    {sideFilter === "all" ? t.filterSide : sideFilter}
                  </span>
                  <ChevronDown className="size-3.5 text-(--as-subtle)" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" sideOffset={6} className={cn(popupClass, "w-36")}>
                  <DropdownMenuRadioGroup value={sideFilter} onValueChange={(v) => setSideFilter(v as typeof sideFilter)}>
                    <DropdownMenuRadioItem value="all" className={menuItemClass}>
                      {t.filterAll}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="LONG" className={menuItemClass}>
                      {t.long}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="SHORT" className={menuItemClass}>
                      {t.short}
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )
          )}

          <button
            type="button"
            onClick={() => setSortDir((d) => (d === "desc" ? "asc" : "desc"))}
            className={controlClass}
            aria-label="Toggle sort order"
          >
            {sortDir === "desc" ? <ArrowDown className="size-3.5" /> : <ArrowUp className="size-3.5" />}
            <span>{sortDir === "desc" ? "High → Low" : "Low → High"}</span>
          </button>
        </div>
      </div>

      {/* Content Area */}
      {activeTab === "positions" && (
        <PositionsView rows={filteredPositions} filtered={filtered} onReset={resetAll} />
      )}
      {activeTab === "arbitrage" && (
        <ArbitrageView rows={filteredArb} filtered={filtered} onReset={resetAll} />
      )}
      {activeTab === "trades" && (
        <TradesView rows={filteredTrades} filtered={filtered} onReset={resetAll} />
      )}
      {activeTab === "accounts" && (
        <AccountsView rows={filteredAccounts} filtered={filtered} onReset={resetAll} />
      )}
    </section>
  )
}

/* ------------------------------------------------------------------ Positions */

function PositionsView({ rows, filtered, onReset }: { rows: PositionRow[]; filtered: boolean; onReset: () => void }) {
  const { t } = useLocale()
  if (rows.length === 0) return <EmptyState filtered={filtered} onReset={onReset} />

  return (
    <>
      <ul className="-my-2 flex flex-col md:hidden">
        {rows.map((p) => (
          <li key={p.id} className="flex flex-col gap-2.5 border-b border-(--as-line) py-3.5 text-sm last:border-b-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <VenueBadge venue={p.venue} label={p.venueLabel} />
                <span className="font-semibold text-(--as-ink)">{p.symbol}</span>
                <SidePill side={p.side} />
              </div>
              <span className={cn("as-mono font-semibold", p.unrealizedPnl >= 0 ? "text-(--as-green)" : "text-(--as-red)")}>
                {fmtUsd(p.unrealizedPnl, true)}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-(--as-muted)">
              <span className="as-mono">
                {p.size.toFixed(4)} ({fmtUsd(p.notionalValue)})
              </span>
              <span className="as-mono">
                {fmtPrice(p.entryPrice)} → {fmtPrice(p.markPrice)}
              </span>
            </div>
          </li>
        ))}
      </ul>

      <div className="max-md:hidden overflow-x-auto">
        <Table className="min-w-[820px] border-collapse text-sm">
          <TableHeader>
            <TableRow className="border-b border-(--as-line) hover:bg-transparent">
              <Th>{t.colAsset}</Th>
              <Th>{t.colSide}</Th>
              <Th>{t.colSize}</Th>
              <Th>{t.colEntryMark}</Th>
              <Th>{t.colLiq}</Th>
              <Th className="text-right">{t.colUpnl}</Th>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((p) => (
              <TableRow key={p.id} className="border-b border-(--as-line) hover:bg-(--as-sunken)/50">
                <Td>
                  <div className="flex items-center gap-2.5">
                    <VenueBadge venue={p.venue} label={p.venueLabel} />
                    <div className="flex flex-col">
                      <span className="font-semibold text-(--as-ink)">{p.symbol}</span>
                      <span className="text-xs text-(--as-subtle)">{p.accountLabel}</span>
                    </div>
                  </div>
                </Td>
                <Td>
                  <div className="flex items-center gap-1.5">
                    <SidePill side={p.side} />
                    {p.leverage && (
                      <span className="as-mono rounded bg-(--as-sunken) px-1.5 py-0.5 text-[11px] font-medium text-(--as-muted)">
                        {p.leverage}x
                      </span>
                    )}
                  </div>
                </Td>
                <Td className="as-mono">
                  <div className="flex flex-col">
                    <span className="font-semibold text-(--as-ink)">{p.size.toFixed(4)} {p.symbol}</span>
                    <span className="text-xs text-(--as-muted)">{fmtUsd(p.notionalValue)}</span>
                  </div>
                </Td>
                <Td className="as-mono">
                  <div className="flex flex-col">
                    <span className="text-(--as-ink)">${fmtPrice(p.entryPrice)}</span>
                    <span className="text-xs text-(--as-muted)">Mark ${fmtPrice(p.markPrice)}</span>
                  </div>
                </Td>
                <Td className="as-mono">
                  <div className="flex flex-col">
                    <span className="text-(--as-muted)">{p.liquidationPrice ? `$${fmtPrice(p.liquidationPrice)}` : "—"}</span>
                    <span className="text-xs text-(--as-subtle)">{p.marginMode}</span>
                  </div>
                </Td>
                <Td className="as-mono text-right">
                  <div className="flex flex-col items-end">
                    <span className={cn("font-semibold", p.unrealizedPnl >= 0 ? "text-(--as-green)" : "text-(--as-red)")}>
                      {fmtUsd(p.unrealizedPnl, true)}
                    </span>
                    <span className={cn("text-xs", p.unrealizedPnlPct >= 0 ? "text-(--as-green)" : "text-(--as-red)")}>
                      {p.unrealizedPnlPct >= 0 ? "+" : ""}
                      {p.unrealizedPnlPct.toFixed(2)}%
                    </span>
                  </div>
                </Td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ Arbitrage */

function ArbitrageView({ rows, filtered, onReset }: { rows: ArbitrageRow[]; filtered: boolean; onReset: () => void }) {
  const { t } = useLocale()
  if (rows.length === 0) return <EmptyState filtered={filtered} onReset={onReset} />

  return (
    <>
      <ul className="-my-2 flex flex-col md:hidden">
        {rows.map((a) => (
          <li key={a.id} className="flex flex-col gap-2.5 border-b border-(--as-line) py-3.5 text-sm last:border-b-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-(--as-ink)">{a.symbol}-PERP</span>
                <SignalPill signal={a.signal} />
              </div>
              <span className="as-mono font-semibold text-(--as-accent-fg)">{a.priceSpreadBps.toFixed(1)} bps</span>
            </div>
            <div className="flex items-center justify-between text-xs text-(--as-muted)">
              <span>
                {a.longVenue.venueLabel} (${fmtPrice(a.longVenue.markPrice)}) → {a.shortVenue.venueLabel} ($
                {fmtPrice(a.shortVenue.markPrice)})
              </span>
              <span className="as-mono text-(--as-green)">{a.fundingSpreadApr.toFixed(1)}% APR</span>
            </div>
          </li>
        ))}
      </ul>

      <div className="max-md:hidden overflow-x-auto">
        <Table className="min-w-[880px] border-collapse text-sm">
          <TableHeader>
            <TableRow className="border-b border-(--as-line) hover:bg-transparent">
              <Th>{t.colArbPair}</Th>
              <Th>{t.colBuyLeg}</Th>
              <Th>{t.colSellLeg}</Th>
              <Th className="text-right">{t.colPriceSpread}</Th>
              <Th className="text-right">{t.colFundingApr}</Th>
              <Th className="text-right">{t.colNetEdge}</Th>
              <Th className="text-right">{t.colSignal}</Th>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((a) => (
              <TableRow key={a.id} className="border-b border-(--as-line) hover:bg-(--as-sunken)/50">
                <Td>
                  <div className="flex flex-col">
                    <span className="font-semibold text-(--as-ink)">{a.symbol}</span>
                    <span className="text-xs text-(--as-subtle)">{a.venues.length} venues</span>
                  </div>
                </Td>
                <Td>
                  <div className="flex items-center gap-2">
                    <VenueBadge venue={a.longVenue.venue} label={a.longVenue.venueLabel} />
                    <span className="as-mono text-(--as-ink)">${fmtPrice(a.longVenue.markPrice)}</span>
                  </div>
                </Td>
                <Td>
                  <div className="flex items-center gap-2">
                    <VenueBadge venue={a.shortVenue.venue} label={a.shortVenue.venueLabel} />
                    <span className="as-mono text-(--as-ink)">${fmtPrice(a.shortVenue.markPrice)}</span>
                  </div>
                </Td>
                <Td className="as-mono text-right">
                  <div className="flex flex-col items-end">
                    <span className="font-semibold text-(--as-ink)">{a.priceSpreadBps.toFixed(1)} bps</span>
                    <span className="text-xs text-(--as-muted)">{a.priceSpreadPct.toFixed(3)}%</span>
                  </div>
                </Td>
                <Td className="as-mono text-right">
                  <div className="flex flex-col items-end">
                    <span className="font-semibold text-(--as-green)">{a.fundingSpreadApr.toFixed(1)}%</span>
                    <span className="text-xs text-(--as-muted)">{a.fundingSpread8hPct.toFixed(4)}%/8h</span>
                  </div>
                </Td>
                <Td className="as-mono text-right">
                  <span className={cn("font-semibold", a.estNetEdgeBps > 0 ? "text-(--as-green)" : "text-(--as-muted)")}>
                    {a.estNetEdgeBps > 0 ? "+" : ""}
                    {a.estNetEdgeBps.toFixed(1)} bps
                  </span>
                </Td>
                <Td className="text-right">
                  <SignalPill signal={a.signal} />
                </Td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ Trades */

function TradesView({ rows, filtered, onReset }: { rows: TradeRow[]; filtered: boolean; onReset: () => void }) {
  const { t } = useLocale()
  if (rows.length === 0) return <EmptyState filtered={filtered} onReset={onReset} />

  const fmtTime = (ms: number) =>
    new Date(ms).toLocaleString("en-US", {
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })

  return (
    <>
      <ul className="-my-2 flex flex-col md:hidden">
        {rows.slice(0, 40).map((tr) => (
          <li key={tr.id} className="flex flex-col gap-2 border-b border-(--as-line) py-3.5 text-sm last:border-b-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <VenueBadge venue={tr.venue} label={tr.venueLabel} />
                <span className="font-semibold text-(--as-ink)">{tr.symbol}</span>
                <SidePill side={tr.side === "BUY" ? "LONG" : "SHORT"} label={tr.side} />
              </div>
              <span className="as-mono font-semibold text-(--as-ink)">{fmtUsd(tr.notional)}</span>
            </div>
            <div className="flex items-center justify-between text-xs text-(--as-muted)">
              <span className="as-mono">{fmtTime(tr.timestamp)}</span>
              <span className="as-mono">
                {tr.size.toFixed(4)} @ ${fmtPrice(tr.price)}
              </span>
            </div>
          </li>
        ))}
      </ul>

      <div className="max-md:hidden overflow-x-auto">
        <Table className="min-w-[860px] border-collapse text-sm">
          <TableHeader>
            <TableRow className="border-b border-(--as-line) hover:bg-transparent">
              <Th>{t.colTradeAsset}</Th>
              <Th>{t.colTime}</Th>
              <Th>{t.colSide}</Th>
              <Th>{t.colRole}</Th>
              <Th className="text-right">{t.colPriceSize}</Th>
              <Th className="text-right">{t.colClosedPnl}</Th>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.slice(0, 60).map((tr) => (
              <TableRow key={tr.id} className="border-b border-(--as-line) hover:bg-(--as-sunken)/50">
                <Td>
                  <div className="flex items-center gap-2.5">
                    <VenueBadge venue={tr.venue} label={tr.venueLabel} />
                    <div className="flex flex-col">
                      <span className="font-semibold text-(--as-ink)">{tr.symbol}</span>
                      <span className="text-xs text-(--as-subtle)">{tr.accountLabel}</span>
                    </div>
                  </div>
                </Td>
                <Td className="as-mono text-xs text-(--as-muted)">{fmtTime(tr.timestamp)}</Td>
                <Td>
                  <SidePill side={tr.side === "BUY" ? "LONG" : "SHORT"} label={tr.side} />
                </Td>
                <Td>
                  <span className="rounded-md bg-(--as-sunken) px-2 py-1 text-xs font-medium text-(--as-muted)">
                    {tr.role}
                  </span>
                </Td>
                <Td className="as-mono text-right">
                  <div className="flex flex-col items-end">
                    <span className="font-semibold text-(--as-ink)">${fmtPrice(tr.price)}</span>
                    <span className="text-xs text-(--as-muted)">
                      {tr.size.toFixed(4)} ({fmtUsd(tr.notional)})
                    </span>
                  </div>
                </Td>
                <Td className="as-mono text-right">
                  {tr.closedPnl !== null ? (
                    <span className={cn("font-semibold", tr.closedPnl >= 0 ? "text-(--as-green)" : "text-(--as-red)")}>
                      {fmtUsd(tr.closedPnl, true)}
                    </span>
                  ) : (
                    <span className="text-(--as-subtle)">—</span>
                  )}
                </Td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ Accounts */

function AccountsView({ rows, filtered, onReset }: { rows: AccountSummary[]; filtered: boolean; onReset: () => void }) {
  const { t } = useLocale()
  if (rows.length === 0) return <EmptyState filtered={filtered} onReset={onReset} />

  return (
    <div className="overflow-x-auto">
      <Table className="min-w-[780px] border-collapse text-sm">
        <TableHeader>
          <TableRow className="border-b border-(--as-line) hover:bg-transparent">
            <Th>{t.colWallet}</Th>
            <Th className="text-right">{t.colEquity}</Th>
            <Th className="text-right">{t.colAvail}</Th>
            <Th className="text-right">{t.colMarginUsed}</Th>
            <Th className="text-right">{t.colAccPnl}</Th>
            <Th className="text-right">{t.colPosOrders}</Th>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((a) => (
            <TableRow key={a.id} className="border-b border-(--as-line) hover:bg-(--as-sunken)/50">
              <Td>
                <div className="flex items-center gap-2.5">
                  <VenueBadge venue={a.venue} label={a.venueLabel} />
                  <div className="flex flex-col">
                    <span className="font-semibold text-(--as-ink)">{a.label}</span>
                    <span className="as-mono text-xs text-(--as-subtle)">{a.address}</span>
                  </div>
                </div>
              </Td>
              <Td className="as-mono text-right font-semibold text-(--as-ink)">{fmtUsd(a.equity)}</Td>
              <Td className="as-mono text-right text-(--as-muted)">{fmtUsd(a.availableBalance)}</Td>
              <Td className="as-mono text-right text-(--as-muted)">{fmtUsd(a.marginUsed)}</Td>
              <Td className="as-mono text-right">
                <div className="flex flex-col items-end">
                  <span className={cn("font-semibold", a.unrealizedPnl >= 0 ? "text-(--as-green)" : "text-(--as-red)")}>
                    {fmtUsd(a.unrealizedPnl, true)}
                  </span>
                  <span className="text-xs text-(--as-muted)">rPnL {fmtUsd(a.realizedPnl, true)}</span>
                </div>
              </Td>
              <Td className="as-mono text-right text-(--as-muted)">
                {a.openPositionsCount} pos · {a.openOrdersCount} ord
              </Td>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

/* ------------------------------------------------------------------ Shared UI */

function Th({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <TableHead className={cn("h-auto px-2 py-2.5 text-left align-middle text-xs font-medium text-(--as-subtle)", className)}>
      {children}
    </TableHead>
  )
}

function Td({ children, className }: { children: ReactNode; className?: string }) {
  return <TableCell className={cn("px-2 py-3.5 align-middle", className)}>{children}</TableCell>
}

function VenueBadge({ venue, label }: { venue: VenueId; label: string }) {
  const color = VENUE_META[venue].color
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold whitespace-nowrap"
      style={{ background: `${color}22`, color: "var(--as-ink)", border: `1px solid ${color}55` }}
    >
      <span className="size-1.5 rounded-full" style={{ background: color }} />
      {label}
    </span>
  )
}

function SidePill({ side, label }: { side: "LONG" | "SHORT"; label?: string }) {
  const isLong = side === "LONG"
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold",
        isLong
          ? "border-[rgba(12,128,118,0.35)] bg-[rgba(12,128,118,0.14)] text-(--as-green)"
          : "border-[rgba(229,72,77,0.35)] bg-[rgba(229,72,77,0.12)] text-(--as-red)"
      )}
    >
      {label ?? side}
    </span>
  )
}

function SignalPill({ signal }: { signal: ArbitrageRow["signal"] }) {
  const { t } = useLocale()
  const label = signal === "ACTIONABLE" ? t.actionable : signal === "WATCH" ? t.watch : t.neutral
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap",
        signal === "ACTIONABLE"
          ? "border-[rgba(12,128,118,0.4)] bg-[rgba(12,128,118,0.16)] text-(--as-green)"
          : signal === "WATCH"
            ? "border-[rgba(217,119,6,0.35)] bg-[rgba(245,158,11,0.12)] text-(--as-orange)"
            : "border-(--as-line) bg-(--as-sunken) text-(--as-muted)"
      )}
    >
      {label}
    </span>
  )
}

function EmptyState({ filtered, onReset }: { filtered: boolean; onReset: () => void }) {
  const { t } = useLocale()
  return (
    <div className="py-12 text-center">
      <p className="font-medium text-(--as-ink)">{t.emptyTitle}</p>
      <p className="mt-1.5 text-sm text-(--as-muted)">{t.emptySubtitle}</p>
      {filtered && (
        <button type="button" onClick={onReset} className={cn(controlClass, "mt-4 px-3")}>
          {t.clearFilters}
        </button>
      )}
    </div>
  )
}
