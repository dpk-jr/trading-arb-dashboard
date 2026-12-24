"use client"

import { useMemo, useState, type ReactNode } from "react"
import { ArrowDown, ArrowUp, ChevronDown, Copy, Filter, ListFilter, Loader2, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { AccountConfig, AccountSummary, ArbitrageRow, PositionRow, TradeRow, VenueId } from "@/lib/types"
import { VENUE_META } from "@/lib/venues"
import { useLocale, usePrivacy } from "./providers"
import { controlClass, menuItemClass, popupClass } from "./primitives"
import { BottomSheet, SheetClose } from "./sheet"
import { RemoveWalletModal, WalletFormModal } from "./wallet-dialog"

export type MonitorTab = "positions" | "arbitrage" | "trades" | "accounts"
export type TradeWindow = 7 | 30 | 90 | "all"

const fmtUsd = (n: number, signed = false, hidden = false) => {
  if (hidden) return "$••••"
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

const compactWalletBadge = (venue: VenueId, accountLabel: string, address: string) => {
  const clean = accountLabel.trim()
  if (clean) {
    // Turn "Core · 0x197A…942F" into "Core · 0x197A" for tight mobile badge fit
    return clean.replace(/(0x[a-fA-F0-9]{4})…[a-fA-F0-9]{4}/, "$1")
  }
  const shortHex = address.length >= 6 ? address.slice(0, 6) : address
  return `${VENUE_META[venue].shortLabel}${shortHex ? ` · ${shortHex}` : ""}`
}

export function DeskMonitor({
  generatedAt,
  activeTab,
  onTabChange,
  positions,
  arbitrage,
  trades,
  tradeWindow,
  onTradeWindowChange,
  lifetimeLoading,
  accounts,
  configuredWallets,
  isCustomWallets,
  onWalletsChanged,
  selectedVenue,
  onSelectVenue,
  hasQuery,
  onReset,
}: {
  generatedAt: number
  activeTab: MonitorTab
  onTabChange: (tab: MonitorTab) => void
  positions: PositionRow[]
  arbitrage: ArbitrageRow[]
  trades: TradeRow[]
  tradeWindow: TradeWindow
  onTradeWindowChange: (w: TradeWindow) => void
  lifetimeLoading: boolean
  accounts: AccountSummary[]
  configuredWallets: AccountConfig[]
  isCustomWallets: boolean
  onWalletsChanged: (wallets: AccountConfig[], isCustom: boolean) => void
  selectedVenue: VenueId | "all"
  onSelectVenue: (v: VenueId | "all") => void
  hasQuery: boolean
  onReset: () => void
}) {
  const { t } = useLocale()
  const [sideFilter, setSideFilter] = useState<"all" | "LONG" | "SHORT">("all")
  const [signalFilter, setSignalFilter] = useState<"all" | "ACTIONABLE" | "WATCH">("all")
  const [roleFilter, setRoleFilter] = useState<"all" | "MAKER" | "TAKER">("all")
  const [tradeTypeFilter, setTradeTypeFilter] = useState<"all" | "CLOSED" | "OPEN">("all")
  const [arbFeeMode, setArbFeeMode] = useState<"TAKER" | "MAKER">("TAKER")
  const [tradeLimit, setTradeLimit] = useState(50)
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc")
  const [sheetOpen, setSheetOpen] = useState(false)

  const walletLabelByKey = useMemo(() => {
    const map = new Map<string, string>()
    for (const w of configuredWallets) {
      map.set(`${w.venue}:${w.address.toLowerCase()}`, w.label)
    }
    return map
  }, [configuredWallets])

  const filteredPositions = useMemo(() => {
    const out = positions
      .filter((p) => (sideFilter === "all" ? true : p.side === sideFilter))
      .map((p) => {
        const custom = walletLabelByKey.get(`${p.venue}:${p.address.toLowerCase()}`)
        if (!custom) return p
        const sub = p.accountLabel.match(/ (#\d+)$/)
        return { ...p, accountLabel: sub ? `${custom}${sub[1]}` : custom }
      })
    return out.sort((a, b) => (sortDir === "desc" ? b.unrealizedPnl - a.unrealizedPnl : a.unrealizedPnl - b.unrealizedPnl))
  }, [positions, sideFilter, sortDir, walletLabelByKey])

  const filteredArb = useMemo(() => {
    const out = arbitrage.filter((a) => (signalFilter === "all" ? true : a.signal === signalFilter))
    return out.sort((a, b) =>
      sortDir === "desc" ? b.priceSpreadBps - a.priceSpreadBps : a.priceSpreadBps - b.priceSpreadBps
    )
  }, [arbitrage, signalFilter, sortDir])

  const filteredTrades = useMemo(() => {
    const cutoff = tradeWindow === "all" ? 0 : generatedAt - tradeWindow * 86400 * 1000
    const out = trades
      .filter((tr) => {
        if (cutoff > 0 && tr.timestamp < cutoff) return false
        if (sideFilter !== "all") {
          const wantSide = sideFilter === "LONG" ? "BUY" : "SELL"
          if (tr.side !== wantSide) return false
        }
        if (roleFilter !== "all" && tr.role !== roleFilter) return false
        if (tradeTypeFilter !== "all") {
          const isClosed = tr.closedPnl !== null && Math.abs(tr.closedPnl) > 0
          if (tradeTypeFilter === "CLOSED" && !isClosed) return false
          if (tradeTypeFilter === "OPEN" && isClosed) return false
        }
        return true
      })
      .map((tr) => {
        const custom = walletLabelByKey.get(`${tr.venue}:${tr.address.toLowerCase()}`)
        return custom ? { ...tr, accountLabel: custom } : tr
      })
    return out.sort((a, b) => (sortDir === "desc" ? b.timestamp - a.timestamp : a.timestamp - b.timestamp))
  }, [trades, generatedAt, tradeWindow, sideFilter, roleFilter, tradeTypeFilter, sortDir, walletLabelByKey])

  const filteredAccounts = useMemo(() => {
    return [...accounts].sort((a, b) => (sortDir === "desc" ? b.equity - a.equity : a.equity - b.equity))
  }, [accounts, sortDir])

  const activeCount =
    (selectedVenue !== "all" ? 1 : 0) +
    (activeTab === "arbitrage"
      ? signalFilter !== "all"
        ? 1
        : 0
      : activeTab === "trades"
        ? (sideFilter !== "all" ? 1 : 0) + (roleFilter !== "all" ? 1 : 0) + (tradeTypeFilter !== "all" ? 1 : 0)
        : activeTab === "positions"
          ? sideFilter !== "all"
            ? 1
            : 0
          : 0)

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
    { id: "tradexyz", label: VENUE_META.tradexyz.label },
  ]

  const filtered =
    selectedVenue !== "all" ||
    sideFilter !== "all" ||
    signalFilter !== "all" ||
    roleFilter !== "all" ||
    tradeTypeFilter !== "all" ||
    hasQuery

  const resetAll = () => {
    setSideFilter("all")
    setSignalFilter("all")
    setRoleFilter("all")
    setTradeTypeFilter("all")
    onTradeWindowChange(90)
    setTradeLimit(50)
    onReset()
  }

  return (
    <section
      id="desk-monitor"
      aria-labelledby="as-desk-monitor"
      className="flex flex-1 flex-col gap-5 bg-(--as-bg) px-6 py-6 max-md:px-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 md:gap-4">
        <div className="flex w-full min-w-0 flex-col gap-3 md:w-auto md:flex-row md:flex-wrap md:items-center md:gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 id="as-desk-monitor" className="text-base leading-6 font-medium text-(--as-ink)">
              {t.monitorTitle}
            </h2>
            <div className="flex items-center gap-1.5 md:hidden">
              <button
                type="button"
                aria-label={sortDir === "desc" ? "Sort high to low" : "Sort low to high"}
                onClick={() => setSortDir((d) => (d === "desc" ? "asc" : "desc"))}
                className={cn(controlClass, "size-9 justify-center px-0")}
              >
                {sortDir === "desc" ? (
                  <ArrowDown className="size-4" strokeWidth={1.5} />
                ) : (
                  <ArrowUp className="size-4" strokeWidth={1.5} />
                )}
              </button>
              <BottomSheet
                title={t.filtersBtn}
                open={sheetOpen}
                onOpenChange={setSheetOpen}
                trigger={
                  <button type="button" className={cn(controlClass, "h-9 px-3")}>
                    <ListFilter aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
                    <span>{t.filtersBtn}</span>
                    {activeCount > 0 && <span className="as-mono text-xs text-(--as-accent-fg)">{activeCount}</span>}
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
                    <SheetClose className="flex h-10 flex-1 cursor-pointer items-center justify-center rounded-lg bg-(--as-primary-bg) text-sm font-medium text-(--as-primary-fg)">
                      {t.showCount(currentRowCount)}
                    </SheetClose>
                  </>
                }
              >
                <div className="flex flex-col gap-5 px-2 py-2">
                  <div className="flex flex-col gap-2">
                    <p className="text-xs font-normal text-(--as-subtle)">{t.filterVenue}</p>
                    <div className="flex flex-wrap gap-2">
                      {venues.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => onSelectVenue(v.id)}
                          className={cn(
                            controlClass,
                            "h-10 px-3",
                            selectedVenue === v.id && "bg-(--as-nav-active) text-(--as-ink) ring-1 ring-(--as-accent-fg)"
                          )}
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {activeTab === "trades" && (
                    <>
                      <div className="flex flex-col gap-2">
                        <p className="text-xs font-normal text-(--as-subtle)">{t.filterWindow}</p>
                        <div className="flex flex-wrap gap-2">
                          {([7, 30, 90, "all"] as const).map((d) => (
                            <button
                              key={d}
                              type="button"
                              onClick={() => {
                                onTradeWindowChange(d)
                                setTradeLimit(50)
                              }}
                              className={cn(
                                controlClass,
                                "h-10 gap-1.5 px-3",
                                tradeWindow === d && "bg-(--as-nav-active) text-(--as-ink) ring-1 ring-(--as-accent-fg)"
                              )}
                            >
                              {d === "all" && lifetimeLoading && <Loader2 className="size-3.5 animate-spin" />}
                              <span>{d === "all" ? t.windowAll : `${d}D`}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex flex-col gap-2">
                        <p className="text-xs font-normal text-(--as-subtle)">{t.filterRole}</p>
                        <div className="flex flex-wrap gap-2">
                          {(
                            [
                              ["all", t.filterAll],
                              ["MAKER", t.roleMaker],
                              ["TAKER", t.roleTaker],
                            ] as const
                          ).map(([id, label]) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => {
                                setRoleFilter(id)
                                setTradeLimit(50)
                              }}
                              className={cn(
                                controlClass,
                                "h-10 px-3",
                                roleFilter === id && "bg-(--as-nav-active) text-(--as-ink) ring-1 ring-(--as-accent-fg)"
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex flex-col gap-2">
                        <p className="text-xs font-normal text-(--as-subtle)">{t.filterTradeType}</p>
                        <div className="flex flex-wrap gap-2">
                          {(
                            [
                              ["all", t.filterAll],
                              ["CLOSED", t.tradeTypeClosed],
                              ["OPEN", t.tradeTypeOpen],
                            ] as const
                          ).map(([id, label]) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => {
                                setTradeTypeFilter(id)
                                setTradeLimit(50)
                              }}
                              className={cn(
                                controlClass,
                                "h-10 px-3",
                                tradeTypeFilter === id && "bg-(--as-nav-active) text-(--as-ink) ring-1 ring-(--as-accent-fg)"
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                  {activeTab === "arbitrage" ? (
                    <>
                      <div className="flex flex-col gap-2">
                        <p className="text-xs font-normal text-(--as-subtle)">{t.filterSignal}</p>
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
                                signalFilter === id && "bg-(--as-nav-active) text-(--as-ink) ring-1 ring-(--as-accent-fg)"
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex flex-col gap-2">
                        <p className="text-xs font-normal text-(--as-subtle)">{t.feeModeLabel}</p>
                        <div className="flex flex-wrap gap-2">
                          {(
                            [
                              ["MAKER", t.roleMaker],
                              ["TAKER", t.roleTaker],
                            ] as const
                          ).map(([id, label]) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => setArbFeeMode(id)}
                              className={cn(
                                controlClass,
                                "h-10 px-3",
                                arbFeeMode === id && "bg-(--as-nav-active) text-(--as-ink) ring-1 ring-(--as-accent-fg)"
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  ) : (
                    activeTab !== "accounts" && (
                      <div className="flex flex-col gap-2">
                        <p className="text-xs font-normal text-(--as-subtle)">{t.filterSide}</p>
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
                                sideFilter === id && "bg-(--as-nav-active) text-(--as-ink) ring-1 ring-(--as-accent-fg)"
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
            </div>
          </div>

          <div
            role="tablist"
            aria-label={t.monitorTitle}
            className="flex flex-wrap items-center gap-1 rounded-lg bg-(--as-sunken) p-1 shadow-(--as-shadow-control) max-md:grid max-md:w-full max-md:grid-cols-2"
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
                    "inline-flex h-7 cursor-pointer items-center gap-2 rounded-md px-2.5 text-xs font-medium transition-colors max-md:h-8 max-md:justify-between",
                    active ? "bg-(--as-surface) text-(--as-ink) shadow-xs" : "text-(--as-muted) hover:text-(--as-ink)"
                  )}
                >
                  <span className="truncate">{tab.label}</span>
                  <span className="as-mono shrink-0 text-xs text-(--as-subtle)">{tab.count}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Desktop Filter Controls */}
        <div className="flex flex-wrap items-center gap-2 max-md:hidden">
          {activeTab === "trades" && (
            <div className="inline-flex h-8 items-center rounded-lg bg-(--as-sunken) p-0.5 shadow-(--as-shadow-control)">
              {([7, 30, 90, "all"] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => {
                    onTradeWindowChange(d)
                    setTradeLimit(50)
                  }}
                  className={cn(
                    "as-mono inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    tradeWindow === d ? "bg-(--as-surface) text-(--as-ink) shadow-xs" : "text-(--as-muted) hover:text-(--as-ink)"
                  )}
                >
                  {d === "all" && lifetimeLoading && <Loader2 className="size-3 animate-spin" />}
                  <span>{d === "all" ? t.windowAll : `${d}D`}</span>
                </button>
              ))}
            </div>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className={controlClass} />}>
              <Filter className="size-4 text-(--as-subtle)" strokeWidth={1.5} />
              <span className={cn(selectedVenue !== "all" && "text-(--as-ink)")}>
                {venues.find((v) => v.id === selectedVenue)?.label}
              </span>
              <ChevronDown className="size-4 text-(--as-subtle)" strokeWidth={1.5} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={6} className={cn(popupClass, "w-44")}>
              <DropdownMenuRadioGroup value={selectedVenue} onValueChange={(v) => onSelectVenue(v as VenueId | "all")}>
                {venues.map((v) => (
                  <DropdownMenuRadioItem key={v.id} value={v.id} closeOnClick className={menuItemClass}>
                    {v.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          {activeTab === "arbitrage" ? (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger render={<button type="button" className={controlClass} />}>
                  <span className={cn(signalFilter !== "all" && "text-(--as-ink)")}>
                    {signalFilter === "all" ? t.filterSignal : signalFilter === "ACTIONABLE" ? t.actionable : t.watch}
                  </span>
                  <ChevronDown className="size-4 text-(--as-subtle)" strokeWidth={1.5} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" sideOffset={6} className={cn(popupClass, "w-40")}>
                  <DropdownMenuRadioGroup value={signalFilter} onValueChange={(v) => setSignalFilter(v as typeof signalFilter)}>
                    <DropdownMenuRadioItem value="all" closeOnClick className={menuItemClass}>
                      {t.filterAll}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="ACTIONABLE" closeOnClick className={menuItemClass}>
                      {t.actionable}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="WATCH" closeOnClick className={menuItemClass}>
                      {t.watch}
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>

              <div
                role="group"
                aria-label={t.feeModeLabel}
                className="inline-flex h-8 items-center rounded-lg bg-(--as-sunken) p-0.5 shadow-(--as-shadow-control)"
              >
                {(
                  [
                    ["MAKER", t.roleMaker],
                    ["TAKER", t.roleTaker],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setArbFeeMode(id)}
                    className={cn(
                      "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                      arbFeeMode === id ? "bg-(--as-surface) text-(--as-ink) shadow-xs" : "text-(--as-muted) hover:text-(--as-ink)"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          ) : (
            activeTab !== "accounts" && (
              <DropdownMenu>
                <DropdownMenuTrigger render={<button type="button" className={controlClass} />}>
                  <span className={cn(sideFilter !== "all" && "text-(--as-ink)")}>
                    {sideFilter === "all" ? t.filterSide : sideFilter === "LONG" ? t.long : t.short}
                  </span>
                  <ChevronDown className="size-4 text-(--as-subtle)" strokeWidth={1.5} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" sideOffset={6} className={cn(popupClass, "w-36")}>
                  <DropdownMenuRadioGroup value={sideFilter} onValueChange={(v) => setSideFilter(v as typeof sideFilter)}>
                    <DropdownMenuRadioItem value="all" closeOnClick className={menuItemClass}>
                      {t.filterAll}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="LONG" closeOnClick className={menuItemClass}>
                      {t.long}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="SHORT" closeOnClick className={menuItemClass}>
                      {t.short}
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )
          )}

          {activeTab === "trades" && (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger render={<button type="button" className={controlClass} />}>
                  <span className={cn(tradeTypeFilter !== "all" && "text-(--as-ink)")}>
                    {tradeTypeFilter === "all"
                      ? t.filterTradeType
                      : tradeTypeFilter === "CLOSED"
                        ? t.tradeTypeClosed
                        : t.tradeTypeOpen}
                  </span>
                  <ChevronDown className="size-4 text-(--as-subtle)" strokeWidth={1.5} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" sideOffset={6} className={cn(popupClass, "w-40")}>
                  <DropdownMenuRadioGroup
                    value={tradeTypeFilter}
                    onValueChange={(v) => {
                      setTradeTypeFilter(v as typeof tradeTypeFilter)
                      setTradeLimit(50)
                    }}
                  >
                    <DropdownMenuRadioItem value="all" closeOnClick className={menuItemClass}>
                      {t.filterTradeType}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="CLOSED" closeOnClick className={menuItemClass}>
                      {t.tradeTypeClosed}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="OPEN" closeOnClick className={menuItemClass}>
                      {t.tradeTypeOpen}
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>

              <div
                role="group"
                aria-label={t.filterRole}
                className="inline-flex h-8 items-center rounded-lg bg-(--as-sunken) p-0.5 shadow-(--as-shadow-control)"
              >
                {(
                  [
                    ["all", t.filterAll],
                    ["MAKER", t.roleMaker],
                    ["TAKER", t.roleTaker],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setRoleFilter(id)
                      setTradeLimit(50)
                    }}
                    className={cn(
                      "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                      roleFilter === id ? "bg-(--as-surface) text-(--as-ink) shadow-xs" : "text-(--as-muted) hover:text-(--as-ink)"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}

          <button
            type="button"
            onClick={() => setSortDir((d) => (d === "desc" ? "asc" : "desc"))}
            className={controlClass}
            aria-label="Toggle sort order"
          >
            {sortDir === "desc" ? <ArrowDown className="size-4" strokeWidth={1.5} /> : <ArrowUp className="size-4" strokeWidth={1.5} />}
            <span>{sortDir === "desc" ? "High to low" : "Low to high"}</span>
          </button>
        </div>
      </div>

      {activeTab === "positions" && <PositionsView rows={filteredPositions} filtered={filtered} onReset={resetAll} />}
      {activeTab === "arbitrage" && (
        <ArbitrageView rows={filteredArb} feeMode={arbFeeMode} filtered={filtered} onReset={resetAll} />
      )}
      {activeTab === "trades" && (
        <TradesView
          rows={filteredTrades}
          limit={tradeLimit}
          tradeWindow={tradeWindow}
          lifetimeLoading={lifetimeLoading}
          onLoadMore={() => setTradeLimit((n) => n + 50)}
          onShowAll={() =>
            setTradeLimit((n) => (filteredTrades.length > 600 ? Math.min(filteredTrades.length, n + 250) : filteredTrades.length))
          }
          filtered={filtered}
          onReset={resetAll}
        />
      )}
      {activeTab === "accounts" && (
        <AccountsView
          rows={filteredAccounts}
          configuredWallets={configuredWallets}
          selectedVenue={selectedVenue}
          isCustomWallets={isCustomWallets}
          onWalletsChanged={onWalletsChanged}
          filtered={filtered}
          onReset={resetAll}
        />
      )}
    </section>
  )
}

/* ------------------------------------------------------------------ Positions */

function PositionsView({ rows, filtered, onReset }: { rows: PositionRow[]; filtered: boolean; onReset: () => void }) {
  const { t } = useLocale()
  const hedgedGroups = useMemo(() => {
    const bySym = new Map<string, { symbol: string; netSize: number; uPnl: number; legs: number }>()
    for (const p of rows) {
      const signed = p.side === "LONG" ? p.size : -p.size
      const prev = bySym.get(p.symbol) ?? { symbol: p.symbol, netSize: 0, uPnl: 0, legs: 0 }
      prev.netSize += signed
      prev.uPnl += p.unrealizedPnl
      prev.legs += 1
      bySym.set(p.symbol, prev)
    }
    return Array.from(bySym.values()).filter((g) => g.legs >= 2)
  }, [rows])

  if (rows.length === 0) return <EmptyState filtered={filtered} onReset={onReset} />

  const liqDistancePct = (p: PositionRow): number | null => {
    if (!p.liquidationPrice || p.markPrice <= 0) return null
    const raw =
      p.side === "LONG"
        ? ((p.markPrice - p.liquidationPrice) / p.markPrice) * 100
        : ((p.liquidationPrice - p.markPrice) / p.markPrice) * 100
    return Math.max(0, raw)
  }

  return (
    <div className="flex flex-col gap-4">
      {hedgedGroups.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-(--as-line) bg-(--as-sunken)/50 px-3 py-2">
          <span className="text-xs font-medium text-(--as-subtle)">{t.hedgedPairsTitle}:</span>
          {hedgedGroups.map((g) => (
            <span
              key={g.symbol}
              className="as-mono inline-flex items-center gap-1.5 rounded-md bg-(--as-surface) px-2 py-0.5 text-xs shadow-(--as-shadow-control)"
            >
              <strong className="font-medium text-(--as-ink)">{g.symbol}</strong>
              <span className="text-(--as-muted)">
                Net {g.netSize >= 0 ? "+" : ""}
                {g.netSize.toFixed(4)}
              </span>
              <span className={cn("font-medium", g.uPnl >= 0 ? "text-(--as-green)" : "text-(--as-red)")}>
                {fmtUsd(g.uPnl, true)}
              </span>
            </span>
          ))}
        </div>
      )}

      <ul className="-my-2 flex flex-col md:hidden">
        {rows.map((p) => {
          const dist = liqDistancePct(p)
          return (
            <li key={p.id} className="flex flex-col gap-2 border-b border-(--as-line) py-3 text-sm last:border-b-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <VenueDot venue={p.venue} label={compactWalletBadge(p.venue, p.accountLabel, p.address)} />
                  <span className="shrink-0 font-medium text-(--as-ink)">{p.symbol}</span>
                  <SideText side={p.side} />
                  {p.leverage && <span className="as-mono shrink-0 text-[11px] text-(--as-subtle)">{p.leverage}x</span>}
                </div>
                <span className={cn("as-mono shrink-0 font-medium", p.unrealizedPnl >= 0 ? "text-(--as-green)" : "text-(--as-red)")}>
                  {fmtUsd(p.unrealizedPnl, true)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-(--as-muted)">
                <span className="as-mono">
                  {p.size.toFixed(4)} ({fmtUsd(p.notionalValue)})
                </span>
                <span className="as-mono">
                  ${fmtPrice(p.entryPrice)} → ${fmtPrice(p.markPrice)}
                  {dist !== null ? ` · ${dist.toFixed(1)}% ${t.toLiq}` : ""}
                </span>
              </div>
            </li>
          )
        })}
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
            {rows.map((p) => {
              const dist = liqDistancePct(p)
              return (
                <TableRow key={p.id} className="border-b border-(--as-line) hover:bg-(--as-sunken)/60">
                  <Td>
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-(--as-ink)">{p.symbol}</span>
                        <VenueDot venue={p.venue} label={p.venueLabel} />
                      </div>
                      <span className="as-mono text-xs text-(--as-subtle)">{p.accountLabel}</span>
                    </div>
                  </Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <SideText side={p.side} />
                      {p.leverage && <span className="as-mono text-xs text-(--as-subtle)">{p.leverage}x</span>}
                    </div>
                  </Td>
                  <Td className="as-mono">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-medium text-(--as-ink)">{p.size.toFixed(4)} {p.symbol}</span>
                      <span className="text-xs text-(--as-muted)">{fmtUsd(p.notionalValue)}</span>
                    </div>
                  </Td>
                  <Td className="as-mono">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-(--as-ink)">${fmtPrice(p.entryPrice)}</span>
                      <span className="text-xs text-(--as-subtle)">${fmtPrice(p.markPrice)}</span>
                    </div>
                  </Td>
                  <Td className="as-mono">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-(--as-muted)">{p.liquidationPrice ? `$${fmtPrice(p.liquidationPrice)}` : "—"}</span>
                      <span
                        className={cn(
                          "text-xs",
                          dist !== null && dist < 5
                            ? "text-(--as-red)"
                            : dist !== null && dist < 10
                              ? "text-[#d97706]"
                              : "text-(--as-subtle)"
                        )}
                      >
                        {dist !== null ? `${dist.toFixed(1)}% ${t.toLiq} · ` : ""}
                        {p.marginMode}
                      </span>
                    </div>
                  </Td>
                  <Td className="as-mono text-right">
                    <div className="flex flex-col items-end gap-0.5">
                      <span className={cn("font-medium", p.unrealizedPnl >= 0 ? "text-(--as-green)" : "text-(--as-red)")}>
                        {fmtUsd(p.unrealizedPnl, true)}
                      </span>
                      <span className={cn("text-xs", p.unrealizedPnlPct >= 0 ? "text-(--as-green)" : "text-(--as-red)")}>
                        {p.unrealizedPnlPct >= 0 ? "+" : ""}
                        {p.unrealizedPnlPct.toFixed(2)}%
                      </span>
                    </div>
                  </Td>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ Arbitrage */

function ArbitrageView({
  rows,
  feeMode,
  filtered,
  onReset,
}: {
  rows: ArbitrageRow[]
  feeMode: "TAKER" | "MAKER"
  filtered: boolean
  onReset: () => void
}) {
  const { t } = useLocale()
  if (rows.length === 0) return <EmptyState filtered={filtered} onReset={onReset} />

  return (
    <>
      <ul className="-my-2 flex flex-col md:hidden">
        {rows.slice(0, 60).map((a) => {
          const edge = feeMode === "MAKER" ? (a.estMakerNetEdgeBps ?? a.estNetEdgeBps) : a.estNetEdgeBps
          const fLabel =
            a.fundingLongVenue && a.fundingShortVenue
              ? `L ${VENUE_META[a.fundingLongVenue.venue].shortLabel} / S ${VENUE_META[a.fundingShortVenue.venue].shortLabel}`
              : null
          return (
            <li key={a.id} className="flex flex-col gap-1.5 border-b border-(--as-line) py-3 text-sm last:border-b-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-(--as-ink)">{a.symbol}</span>
                  <SignalText signal={a.signal} />
                </div>
                <span className={cn("as-mono font-medium", edge > 0 ? "text-(--as-green)" : "text-(--as-muted)")}>
                  {edge > 0 ? "+" : ""}
                  {edge.toFixed(1)} bps ({feeMode === "MAKER" ? t.roleMaker : t.roleTaker})
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-(--as-muted)">
                <span className="as-mono">
                  {VENUE_META[a.longVenue.venue].shortLabel} ${fmtPrice(a.longVenue.markPrice)} →{" "}
                  {VENUE_META[a.shortVenue.venue].shortLabel} ${fmtPrice(a.shortVenue.markPrice)}
                </span>
                <span className="as-mono text-(--as-green)">
                  {a.fundingSpreadApr.toFixed(1)}% APR{fLabel ? ` (${fLabel})` : ""}
                </span>
              </div>
            </li>
          )
        })}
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
            {rows.map((a) => {
              const edge = feeMode === "MAKER" ? (a.estMakerNetEdgeBps ?? a.estNetEdgeBps) : a.estNetEdgeBps
              const fLabel =
                a.fundingLongVenue && a.fundingShortVenue
                  ? `L ${VENUE_META[a.fundingLongVenue.venue].shortLabel} / S ${VENUE_META[a.fundingShortVenue.venue].shortLabel}`
                  : `${a.fundingSpread8hPct.toFixed(4)}%/8h`
              return (
                <TableRow key={a.id} className="border-b border-(--as-line) hover:bg-(--as-sunken)/60">
                  <Td>
                    <div className="flex flex-col gap-0.5">
                      <span className="font-medium text-(--as-ink)">{a.symbol}</span>
                      <span className="as-mono text-xs text-(--as-subtle)">{a.venues.length} venues</span>
                    </div>
                  </Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <VenueDot venue={a.longVenue.venue} label={a.longVenue.venueLabel} />
                      <span className="as-mono text-(--as-ink)">${fmtPrice(a.longVenue.markPrice)}</span>
                    </div>
                  </Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <VenueDot venue={a.shortVenue.venue} label={a.shortVenue.venueLabel} />
                      <span className="as-mono text-(--as-ink)">${fmtPrice(a.shortVenue.markPrice)}</span>
                    </div>
                  </Td>
                  <Td className="as-mono text-right">
                    <div className="flex flex-col items-end gap-0.5">
                      <span className="font-medium text-(--as-ink)">{a.priceSpreadBps.toFixed(1)} bps</span>
                      <span className="text-xs text-(--as-subtle)">{a.priceSpreadPct.toFixed(3)}%</span>
                    </div>
                  </Td>
                  <Td className="as-mono text-right">
                    <div className="flex flex-col items-end gap-0.5">
                      <span className="font-medium text-(--as-green)">{a.fundingSpreadApr.toFixed(1)}%</span>
                      <span className="text-xs text-(--as-subtle)">{fLabel}</span>
                    </div>
                  </Td>
                  <Td className="as-mono text-right">
                    <div className="flex flex-col items-end gap-0.5">
                      <span className={cn("font-medium", edge > 0 ? "text-(--as-green)" : "text-(--as-muted)")}>
                        {edge > 0 ? "+" : ""}
                        {edge.toFixed(1)} bps
                      </span>
                      <span className="text-xs text-(--as-subtle)">{feeMode === "MAKER" ? t.roleMaker : t.roleTaker}</span>
                    </div>
                  </Td>
                  <Td className="text-right">
                    <SignalText signal={a.signal} />
                  </Td>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ Trades (90D) */

function TradesView({
  rows,
  limit,
  tradeWindow,
  lifetimeLoading,
  onLoadMore,
  onShowAll,
  filtered,
  onReset,
}: {
  rows: TradeRow[]
  limit: number
  tradeWindow: TradeWindow
  lifetimeLoading: boolean
  onLoadMore: () => void
  onShowAll: () => void
  filtered: boolean
  onReset: () => void
}) {
  const { t } = useLocale()
  if (rows.length === 0) {
    if (lifetimeLoading && tradeWindow === "all") {
      return (
        <div className="flex items-center justify-center gap-2 py-12 text-xs text-(--as-muted)">
          <Loader2 className="size-4 animate-spin" />
          <span>{t.loadingLifetime}</span>
        </div>
      )
    }
    return <EmptyState filtered={filtered} onReset={onReset} />
  }

  const visible = rows.slice(0, limit)
  const hasMore = visible.length < rows.length

  const fmtTime = (ms: number) => {
    const label = new Date(ms).toLocaleString("en-US", {
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "UTC",
    })
    return `${label} UTC`
  }

  const copyHash = (hash: string) => {
    navigator.clipboard?.writeText(hash).catch(() => {})
    toast.success(t.copiedTx)
  }

  return (
    <div className="flex flex-col gap-4">
      <ul className="-my-2 flex flex-col md:hidden">
        {visible.map((tr) => (
          <li key={tr.id} className="flex flex-col gap-1.5 border-b border-(--as-line) py-3 text-sm last:border-b-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <VenueDot venue={tr.venue} label={compactWalletBadge(tr.venue, tr.accountLabel, tr.address)} />
                <span className="shrink-0 font-medium text-(--as-ink)">{tr.symbol}</span>
                <SideText side={tr.side === "BUY" ? "LONG" : "SHORT"} label={tr.side} />
                <span className="as-mono shrink-0 text-[11px] text-(--as-subtle)">{tr.role}</span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {tr.closedPnl !== null && Math.abs(tr.closedPnl) > 0 ? (
                  <span className={cn("as-mono font-medium", tr.closedPnl >= 0 ? "text-(--as-green)" : "text-(--as-red)")}>
                    {fmtUsd(tr.closedPnl, true)}
                  </span>
                ) : (
                  <span className="as-mono text-xs text-(--as-muted)">
                    <span className="mr-1 text-(--as-subtle)">{t.tradeVolShort}</span>
                    <span className="font-medium text-(--as-ink)">{fmtUsd(tr.notional)}</span>
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-(--as-muted)">
              <div className="flex items-center gap-2">
                <span className="as-mono">{fmtTime(tr.timestamp)}</span>
                {tr.txHash && (
                  <button
                    type="button"
                    onClick={() => copyHash(tr.txHash!)}
                    aria-label={t.copyTx}
                    className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-[11px] text-(--as-subtle) hover:bg-(--as-sunken) hover:text-(--as-ink)"
                  >
                    <Copy className="size-3" strokeWidth={1.5} />
                    <span className="as-mono">{tr.txHash.slice(0, 6)}…</span>
                  </button>
                )}
              </div>
              <span className="as-mono">
                {tr.size.toFixed(4)} @ ${fmtPrice(tr.price)}
                {tr.fee > 0 ? ` · ${t.feeLabel} $${tr.fee.toFixed(2)}` : ""}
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
            {visible.map((tr) => (
              <TableRow key={tr.id} className="border-b border-(--as-line) hover:bg-(--as-sunken)/60">
                <Td>
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-(--as-ink)">{tr.symbol}</span>
                      <VenueDot venue={tr.venue} label={tr.venueLabel} />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="as-mono text-xs text-(--as-subtle)">{tr.accountLabel}</span>
                      {tr.txHash && (
                        <button
                          type="button"
                          onClick={() => copyHash(tr.txHash!)}
                          aria-label={t.copyTx}
                          title={tr.txHash}
                          className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-[11px] text-(--as-subtle) hover:bg-(--as-sunken) hover:text-(--as-ink)"
                        >
                          <Copy className="size-3" strokeWidth={1.5} />
                          <span className="as-mono">{tr.txHash.slice(0, 6)}…</span>
                        </button>
                      )}
                    </div>
                  </div>
                </Td>
                <Td className="as-mono text-xs text-(--as-muted)">{fmtTime(tr.timestamp)}</Td>
                <Td>
                  <SideText side={tr.side === "BUY" ? "LONG" : "SHORT"} label={tr.side} />
                </Td>
                <Td>
                  <span className="as-mono text-xs text-(--as-subtle)">{tr.role}</span>
                </Td>
                <Td className="as-mono text-right">
                  <div className="flex flex-col items-end gap-0.5">
                    <span className="font-medium text-(--as-ink)">${fmtPrice(tr.price)}</span>
                    <span className="text-xs text-(--as-subtle)">
                      {tr.size.toFixed(4)} ({fmtUsd(tr.notional)})
                    </span>
                  </div>
                </Td>
                <Td className="as-mono text-right">
                  <div className="flex flex-col items-end gap-0.5">
                    {tr.closedPnl !== null && Math.abs(tr.closedPnl) > 0 ? (
                      <span className={cn("font-medium", tr.closedPnl >= 0 ? "text-(--as-green)" : "text-(--as-red)")}>
                        {fmtUsd(tr.closedPnl, true)}
                      </span>
                    ) : (
                      <span className="text-(--as-subtle)">—</span>
                    )}
                    {tr.fee > 0 && (
                      <span className="text-xs text-(--as-subtle)">
                        {t.feeLabel} ${tr.fee.toFixed(2)}
                      </span>
                    )}
                  </div>
                </Td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Pagination Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-(--as-line) pt-4">
        <div className="flex items-center gap-2">
          <span className="as-mono text-xs text-(--as-subtle)">{t.showingOf(visible.length, rows.length, tradeWindow)}</span>
          {lifetimeLoading && tradeWindow === "all" && (
            <span className="inline-flex items-center gap-1.5 text-xs text-(--as-muted)">
              <Loader2 className="size-3.5 animate-spin" />
              <span>{t.loadingLifetime}</span>
            </span>
          )}
        </div>
        {hasMore && (
          <div className="flex items-center gap-2">
            <button type="button" onClick={onLoadMore} className={controlClass}>
              {t.showMore}
            </button>
            <button type="button" onClick={onShowAll} className={controlClass}>
              {rows.length > 600 ? t.showMoreBatch(Math.min(250, rows.length - visible.length)) : t.showAll}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ Accounts */

function AccountsView({
  rows,
  configuredWallets,
  selectedVenue,
  isCustomWallets,
  onWalletsChanged,
  filtered,
  onReset,
}: {
  rows: AccountSummary[]
  configuredWallets: AccountConfig[]
  selectedVenue: VenueId | "all"
  isCustomWallets: boolean
  onWalletsChanged: (wallets: AccountConfig[], isCustom: boolean) => void
  filtered: boolean
  onReset: () => void
}) {
  const { t } = useLocale()
  const { hideEquity } = usePrivacy()
  const [formOpen, setFormOpen] = useState(false)
  const [editingWallet, setEditingWallet] = useState<AccountConfig | null>(null)
  const [removingWallet, setRemovingWallet] = useState<AccountConfig | null>(null)
  const [resetting, setResetting] = useState(false)

  const configById = useMemo(() => {
    const map = new Map<string, AccountConfig>()
    for (const w of configuredWallets) map.set(w.id, w)
    return map
  }, [configuredWallets])

  const configByKey = useMemo(() => {
    const map = new Map<string, AccountConfig>()
    for (const w of configuredWallets) map.set(`${w.venue}:${w.address.toLowerCase()}`, w)
    return map
  }, [configuredWallets])

  const displayRows = useMemo(() => {
    const presentKeys = new Set(rows.map((r) => `${r.venue}:${r.address.toLowerCase()}`))
    const extras: AccountSummary[] = configuredWallets
      .filter((w) => (selectedVenue === "all" || w.venue === selectedVenue) && !presentKeys.has(`${w.venue}:${w.address.toLowerCase()}`))
      .map((w) => ({
        id: w.id,
        configId: w.id,
        venue: w.venue,
        venueLabel: w.venueLabel,
        address: w.address,
        shortAddress: w.shortAddress,
        label: w.label,
        equity: 0,
        collateral: 0,
        availableBalance: 0,
        marginUsed: 0,
        unrealizedPnl: 0,
        realizedPnl: 0,
        netDeposits: null,
        openPositionsCount: 0,
        openOrdersCount: 0,
        color: w.color,
      }))
    return [...rows, ...extras]
  }, [rows, configuredWallets, selectedVenue])

  const resolveConfig = (a: AccountSummary): AccountConfig =>
    (a.configId ? configById.get(a.configId) : undefined) ??
    configByKey.get(`${a.venue}:${a.address.toLowerCase()}`) ?? {
      id: a.configId ?? a.id,
      venue: a.venue,
      venueLabel: a.venueLabel,
      address: a.address,
      shortAddress: a.shortAddress,
      label: a.label,
      color: a.color,
    }

  const handleResetDefaults = async () => {
    setResetting(true)
    try {
      const res = await fetch("/api/wallets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset" }),
      })
      const json = (await res.json()) as { wallets?: AccountConfig[]; error?: string }
      if (!res.ok || !json.wallets) {
        toast.error(json.error || "Failed to reset wallets")
        return
      }
      toast.success(t.walletsResetDone)
      onWalletsChanged(json.wallets, false)
    } catch {
      toast.error("Network error while resetting wallets")
    } finally {
      setResetting(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="as-mono text-xs text-(--as-subtle)">
          {configuredWallets.length} {t.tabAccounts.toLowerCase()}
        </span>
        <div className="flex items-center gap-2">
          {isCustomWallets && (
            <button
              type="button"
              disabled={resetting}
              onClick={() => void handleResetDefaults()}
              className={cn(controlClass, "h-8 gap-1.5 px-2.5 text-xs disabled:opacity-50")}
            >
              <RotateCcw className="size-3.5" strokeWidth={1.5} />
              <span>{t.resetWallets}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setEditingWallet(null)
              setFormOpen(true)
            }}
            className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-(--as-primary-bg) px-3 text-xs font-medium text-(--as-primary-fg) transition-colors hover:bg-(--as-primary-bg-hover)"
          >
            <Plus className="size-3.5" strokeWidth={1.75} />
            <span>{t.addWallet}</span>
          </button>
        </div>
      </div>

      {displayRows.length === 0 ? (
        <EmptyState filtered={filtered} onReset={onReset} />
      ) : (
        <>
          <ul className="-my-2 flex flex-col md:hidden">
            {displayRows.map((a) => {
              const cfg = resolveConfig(a)
              return (
                <li key={a.id} className="flex flex-col gap-1.5 border-b border-(--as-line) py-3 text-sm last:border-b-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <VenueDot venue={a.venue} label={a.venueLabel} />
                      <span className="truncate font-medium text-(--as-ink)">
                        {a.label.match(/ (#\d+)$/) ? `${cfg.label}${a.label.match(/ (#\d+)$/)![1]}` : cfg.label}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="as-mono mr-1 font-medium text-(--as-ink)">
                        {fmtUsd(a.equity, false, hideEquity)}
                      </span>
                      <button
                        type="button"
                        aria-label={`${t.editWallet} ${cfg.label}`}
                        onClick={() => {
                          setEditingWallet(cfg)
                          setFormOpen(true)
                        }}
                        className="flex size-7 cursor-pointer items-center justify-center rounded-md text-(--as-subtle) hover:bg-(--as-sunken) hover:text-(--as-ink)"
                      >
                        <Pencil className="size-3.5" strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        aria-label={`${t.removeWallet} ${cfg.label}`}
                        onClick={() => setRemovingWallet(cfg)}
                        className="flex size-7 cursor-pointer items-center justify-center rounded-md text-(--as-subtle) hover:bg-(--as-sunken) hover:text-(--as-red)"
                      >
                        <Trash2 className="size-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-(--as-muted)">
                    <span className="as-mono">
                      {t.colAvail} {fmtUsd(a.availableBalance, false, hideEquity)} · {a.openPositionsCount} pos
                    </span>
                    <span className="as-mono">
                      <span className={cn(a.unrealizedPnl >= 0 ? "text-(--as-green)" : "text-(--as-red)")}>
                        uPnL {fmtUsd(a.unrealizedPnl, true)}
                      </span>{" "}
                      <span className="text-(--as-subtle)">· rPnL {fmtUsd(a.realizedPnl, true, hideEquity)}</span>
                    </span>
                  </div>
                </li>
              )
            })}
          </ul>

          <div className="max-md:hidden overflow-x-auto">
            <Table className="min-w-[820px] border-collapse text-sm">
              <TableHeader>
                <TableRow className="border-b border-(--as-line) hover:bg-transparent">
                  <Th>{t.colWallet}</Th>
                  <Th className="text-right">{t.colEquity}</Th>
                  <Th className="text-right">{t.colAvail}</Th>
                  <Th className="text-right">{t.colMarginUsed}</Th>
                  <Th className="text-right">{t.colAccPnl}</Th>
                  <Th className="text-right">{t.colPosOrders}</Th>
                  <Th className="text-right">{t.colActions}</Th>
                </TableRow>
              </TableHeader>
              <TableBody>
                {displayRows.map((a) => {
                  const cfg = resolveConfig(a)
                  return (
                    <TableRow key={a.id} className="border-b border-(--as-line) hover:bg-(--as-sunken)/60">
                      <Td>
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-(--as-ink)">
                              {a.label.match(/ (#\d+)$/) ? `${cfg.label}${a.label.match(/ (#\d+)$/)![1]}` : cfg.label}
                            </span>
                            <VenueDot venue={a.venue} label={a.venueLabel} />
                          </div>
                          <span className="as-mono text-xs text-(--as-subtle)">{a.address}</span>
                        </div>
                      </Td>
                      <Td className="as-mono text-right font-medium text-(--as-ink)">{fmtUsd(a.equity, false, hideEquity)}</Td>
                      <Td className="as-mono text-right text-(--as-muted)">{fmtUsd(a.availableBalance, false, hideEquity)}</Td>
                      <Td className="as-mono text-right text-(--as-muted)">{fmtUsd(a.marginUsed, false, hideEquity)}</Td>
                      <Td className="as-mono text-right">
                        <div className="flex flex-col items-end gap-0.5">
                          <span className={cn("font-medium", a.unrealizedPnl >= 0 ? "text-(--as-green)" : "text-(--as-red)")}>
                            {fmtUsd(a.unrealizedPnl, true)}
                          </span>
                          <span className="text-xs text-(--as-subtle)">rPnL {fmtUsd(a.realizedPnl, true, hideEquity)}</span>
                        </div>
                      </Td>
                      <Td className="as-mono text-right text-(--as-muted)">
                        {a.openPositionsCount} pos · {a.openOrdersCount} ord
                      </Td>
                      <Td className="text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            aria-label={`${t.editWallet} ${cfg.label}`}
                            title={t.editWallet}
                            onClick={() => {
                              setEditingWallet(cfg)
                              setFormOpen(true)
                            }}
                            className="flex size-7 cursor-pointer items-center justify-center rounded-md text-(--as-subtle) hover:bg-(--as-sunken) hover:text-(--as-ink)"
                          >
                            <Pencil className="size-3.5" strokeWidth={1.5} />
                          </button>
                          <button
                            type="button"
                            aria-label={`${t.removeWallet} ${cfg.label}`}
                            title={t.removeWallet}
                            onClick={() => setRemovingWallet(cfg)}
                            className="flex size-7 cursor-pointer items-center justify-center rounded-md text-(--as-subtle) hover:bg-(--as-sunken) hover:text-(--as-red)"
                          >
                            <Trash2 className="size-3.5" strokeWidth={1.5} />
                          </button>
                        </div>
                      </Td>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <WalletFormModal
        key={editingWallet ? `edit-${editingWallet.id}-${formOpen}` : `add-${formOpen}`}
        open={formOpen}
        onOpenChange={setFormOpen}
        initial={editingWallet}
        onSaved={(wallets) => onWalletsChanged(wallets, true)}
      />

      <RemoveWalletModal
        wallet={removingWallet}
        onOpenChange={(open) => {
          if (!open) setRemovingWallet(null)
        }}
        onRemoved={(wallets) => onWalletsChanged(wallets, true)}
      />
    </div>
  )
}

/* ------------------------------------------------------------------ Shared UI */

function Th({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <TableHead className={cn("h-10 px-2 text-left align-middle text-xs font-normal text-(--as-subtle)", className)}>
      {children}
    </TableHead>
  )
}

function Td({ children, className }: { children: ReactNode; className?: string }) {
  return <TableCell className={cn("px-2 py-3.5 align-middle", className)}>{children}</TableCell>
}

function VenueDot({ venue, label }: { venue: VenueId; label: string }) {
  const color = VENUE_META[venue].color
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 rounded-md bg-(--as-sunken) px-2 py-0.5 text-xs font-normal text-(--as-muted) whitespace-nowrap">
      <span className="size-1.5 shrink-0 rounded-full" style={{ background: color }} />
      <span className="truncate">{label}</span>
    </span>
  )
}

function SideText({ side, label }: { side: "LONG" | "SHORT"; label?: string }) {
  const isLong = side === "LONG"
  return (
    <span
      className={cn(
        "as-mono inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium",
        isLong ? "bg-(--as-green)/10 text-(--as-green)" : "bg-(--as-red)/10 text-(--as-red)"
      )}
    >
      {label ?? side}
    </span>
  )
}

function SignalText({ signal }: { signal: ArbitrageRow["signal"] }) {
  const { t } = useLocale()
  const label = signal === "ACTIONABLE" ? t.actionable : signal === "WATCH" ? t.watch : t.neutral
  return (
    <span
      className={cn(
        "inline-flex items-center rounded px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        signal === "ACTIONABLE"
          ? "bg-(--as-green)/10 text-(--as-green)"
          : signal === "WATCH"
            ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
            : "bg-(--as-sunken) text-(--as-muted)"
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
