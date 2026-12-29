"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { BREAKPOINTS, useMediaQuery } from "@/lib/use-media-query"
import { cn } from "@/lib/utils"
import type { AccountConfig, DashboardPayload, TradeRow, VenueId } from "@/lib/types"
import { applyLiveQuotesToPayload, startDirectVenueQuotes, syncCalendarToday, type LiveQuoteMap } from "@/lib/live-quotes"
import { MONITORED_ACCOUNTS } from "@/lib/venues"
import { useLocale } from "./providers"
import { Sidebar, type NavSection } from "./sidebar"
import { TopBar } from "./top-bar"
import { Overview } from "./overview"
import { PnlReport } from "./pnl-report"
import { DeskMonitor, type MonitorTab, type TradeWindow } from "./desk-monitor"
import { SettingsDialog } from "./settings-dialog"

const EMPTY_PAYLOAD: DashboardPayload = {
  generatedAt: Date.now(),
  summary: {
    totalEquity: 0,
    totalCollateral: 0,
    availableBalance: 0,
    totalUnrealizedPnl: 0,
    totalRealizedPnl: 0,
    netPnl: 0,
    totalNotionalExposure: 0,
    longNotional: 0,
    shortNotional: 0,
    activePositionsCount: 0,
    bestArbApr: 0,
    bestArbSpreadBps: 0,
    actionableArbCount: 0,
    totalTradesCount: 0,
  },
  venueHealth: [],
  accounts: [],
  positions: [],
  arbitrage: [],
  trades: [],
  pnlSeries: { "24H": [], "7D": [], "30D": [], "90D": [], ALL: [] },
  dailyCalendar: [],
  alerts: [],
}

export function TradingArbDashboard({ initialData }: { initialData?: DashboardPayload }) {
  const router = useRouter()
  const { t } = useLocale()
  const isDesktop = useMediaQuery(BREAKPOINTS.lg, true)
  const [collapsed, setCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [instant, setInstant] = useState(false)
  const mobileOpen = drawerOpen && !isDesktop

  const [data, setData] = useState<DashboardPayload>(initialData ?? EMPTY_PAYLOAD)
  const hasPositionsRef = useRef((initialData?.positions.length ?? 0) > 0)
  const triggerFullSyncRef = useRef<(() => void) | null>(null)
  const syncEpochRef = useRef(0)
  const latestQuotesRef = useRef<LiveQuoteMap | null>(null)
  const txflowUniverseRef = useRef<Array<{ symbol: string; index: number }>>(initialData?.txflowUniverse ?? [])
  const serverGeneratedAtRef = useRef<number>(initialData?.generatedAt ?? 0)

  const [activeNav, setActiveNav] = useState<NavSection>("overview")
  const [activeTab, setActiveTab] = useState<MonitorTab>("positions")
  const [selectedVenue, setSelectedVenue] = useState<VenueId | "all">("all")
  const [query, setQuery] = useState("")
  const [tradeWindow, setTradeWindow] = useState<TradeWindow>("all")
  const [lifetimeTrades, setLifetimeTrades] = useState<TradeRow[] | null>(null)
  const [lifetimeLoading, setLifetimeLoading] = useState(false)
  const lifetimeEpochRef = useRef(0)
  const lifetimeStartedRef = useRef(false)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)

  const loadLifetimeTrades = useCallback(async () => {
    const reqEpoch = ++lifetimeEpochRef.current
    const walletEpoch = syncEpochRef.current
    lifetimeStartedRef.current = true
    setLifetimeLoading(true)
    try {
      const res = await fetch("/api/trades", { cache: "no-store" })
      if (res.status === 401) {
        router.replace("/login")
        router.refresh()
        return
      }
      if (!res.ok) {
        toast.error("Failed to load lifetime trade history")
        return
      }
      const json = (await res.json()) as { trades?: TradeRow[] }
      if (reqEpoch === lifetimeEpochRef.current && walletEpoch === syncEpochRef.current && Array.isArray(json.trades)) {
        setLifetimeTrades(json.trades)
      }
    } catch {
      toast.error("Network error while loading lifetime trades")
    } finally {
      if (reqEpoch === lifetimeEpochRef.current) {
        setLifetimeLoading(false)
      }
    }
  }, [router])

  const handleTradeWindowChange = useCallback(
    (next: TradeWindow) => {
      setTradeWindow(next)
      if (next === "all" && lifetimeTrades === null && !lifetimeLoading) {
        void loadLifetimeTrades()
      }
    },
    [lifetimeTrades, lifetimeLoading, loadLifetimeTrades]
  )

  const toggleSidebar = useCallback(
    (fromKeyboard = false) => {
      setInstant(fromKeyboard)
      if (isDesktop) setCollapsed((c) => !c)
      else setDrawerOpen((o) => !o)
    },
    [isDesktop]
  )

  const closeDrawer = useCallback((fromKeyboard = false) => {
    setInstant(fromKeyboard)
    setDrawerOpen(false)
  }, [])

  const handleSignOut = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" })
    } finally {
      router.replace("/login")
      router.refresh()
    }
  }, [router])

  // Layer 1: Direct browser WebSocket (Lighter Core) + 350ms CORS quote loop across all 4 venues
  useEffect(() => {
    const stop = startDirectVenueQuotes({
      getTxFlowUniverse: () => txflowUniverseRef.current,
      onQuotes: (quotes) => {
        latestQuotesRef.current = quotes
        setData((prev) => applyLiveQuotesToPayload(prev, quotes, Math.max(0, serverGeneratedAtRef.current - 500)))
      },
    })
    return stop
  }, [])

  // Layer 2: Tight adaptive account & fill sync (1.0s when open positions exist, 3.0s when flat)
  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let tickCount = 0

    const clearTimer = () => {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
    }

    const scheduleNext = () => {
      clearTimer()
      if (cancelled || document.visibilityState === "hidden") return
      const delayMs = hasPositionsRef.current ? 1000 : 3000
      timer = setTimeout(() => {
        void runTick(false)
      }, delayMs)
    }

    const runTick = async (forceFull: boolean) => {
      if (cancelled) return
      const myEpoch = syncEpochRef.current
      const isFull = forceFull || tickCount === 0 || tickCount % 40 === 0
      tickCount++
      try {
        const res = await fetch(isFull ? "/api/dashboard" : "/api/dashboard?mode=live", {
          cache: "no-store",
        })
        if (res.status === 401) {
          router.replace("/login")
          router.refresh()
          return
        }
        if (res.ok && !cancelled && myEpoch === syncEpochRef.current) {
          const incoming = (await res.json()) as DashboardPayload
          hasPositionsRef.current = incoming.positions.length > 0
          serverGeneratedAtRef.current = incoming.generatedAt
          if (incoming.txflowUniverse && incoming.txflowUniverse.length > 0) {
            txflowUniverseRef.current = incoming.txflowUniverse
          }
          const applyQuotes = (snap: DashboardPayload) =>
            latestQuotesRef.current ? applyLiveQuotesToPayload(snap, latestQuotesRef.current, incoming.generatedAt - 500) : snap

          if (isFull) {
            setData(applyQuotes(incoming))
          } else {
            setData((prev) => {
              const seen = new Set<string>()
              const mergedTrades = [...incoming.trades, ...prev.trades].filter((tr) => {
                if (seen.has(tr.id)) return false
                seen.add(tr.id)
                return true
              })
              mergedTrades.sort((a, b) => b.timestamp - a.timestamp)
              return applyQuotes({
                ...incoming,
                trades: mergedTrades,
                dailyCalendar:
                  prev.dailyCalendar.length > 0
                    ? syncCalendarToday(
                        prev.dailyCalendar,
                        incoming.generatedAt,
                        incoming.summary.netPnl,
                        incoming.summary.totalEquity
                      )
                    : incoming.dailyCalendar,
                venuePnlSeries: incoming.venuePnlSeries ?? prev.venuePnlSeries,
                txflowUniverse: incoming.txflowUniverse ?? prev.txflowUniverse,
              })
            })
          }
          if (!lifetimeStartedRef.current) {
            void loadLifetimeTrades()
          }
        }
      } catch {
        // Keep last valid snapshot and retry on next scheduled tick
      } finally {
        if (!cancelled) {
          scheduleNext()
        }
      }
    }

    triggerFullSyncRef.current = () => {
      clearTimer()
      void runTick(true)
    }

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        clearTimer()
      } else {
        void runTick(false)
      }
    }

    void runTick(!initialData)
    document.addEventListener("visibilitychange", onVisibility)

    return () => {
      cancelled = true
      triggerFullSyncRef.current = null
      clearTimer()
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [initialData, router, loadLifetimeTrades])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault()
        toggleSidebar(true)
      }
      if (e.key === "Escape" && mobileOpen) closeDrawer(true)
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [toggleSidebar, closeDrawer, mobileOpen])

  useEffect(() => {
    if (window.scrollY !== 0 || window.scrollX !== 0) {
      window.scrollTo(0, 0)
    }
  }, [])

  const handleNavigate = (nav: NavSection) => {
    setActiveNav(nav)
    const scroller = scrollContainerRef.current
    if (nav === "positions" || nav === "arbitrage" || nav === "trades" || nav === "accounts") {
      setActiveTab(nav)
      const target = document.getElementById("desk-monitor")
      if (scroller && target) {
        scroller.scrollTo({ top: target.offsetTop, behavior: "smooth" })
      } else {
        target?.scrollIntoView({ behavior: "smooth", block: "start" })
      }
    } else if (scroller) {
      scroller.scrollTo({ top: 0, behavior: "smooth" })
    }
  }

  const q = query.trim().toLowerCase()

  const filteredPositions = useMemo(() => {
    return data.positions.filter((p) => {
      if (selectedVenue !== "all" && p.venue !== selectedVenue) return false
      if (!q) return true
      return [p.symbol, p.venueLabel, p.address, p.accountLabel, p.side].join(" ").toLowerCase().includes(q)
    })
  }, [data.positions, selectedVenue, q])

  const filteredArbitrage = useMemo(() => {
    return data.arbitrage.filter((a) => {
      if (selectedVenue !== "all" && !a.venues.some((v) => v.venue === selectedVenue)) return false
      if (!q) return true
      return [a.symbol, a.longVenue.venueLabel, a.shortVenue.venueLabel, a.signal].join(" ").toLowerCase().includes(q)
    })
  }, [data.arbitrage, selectedVenue, q])

  const allTrades = useMemo(() => {
    if (!lifetimeTrades) return data.trades
    const seen = new Set<string>()
    const merged: TradeRow[] = []
    for (const tr of [...data.trades, ...lifetimeTrades]) {
      if (seen.has(tr.id)) continue
      seen.add(tr.id)
      merged.push(tr)
    }
    return merged.sort((a, b) => b.timestamp - a.timestamp)
  }, [data.trades, lifetimeTrades])

  const filteredTrades = useMemo(() => {
    return allTrades.filter((tr) => {
      if (selectedVenue !== "all" && tr.venue !== selectedVenue) return false
      if (!q) return true
      return [tr.symbol, tr.venueLabel, tr.address, tr.accountLabel, tr.side, tr.role].join(" ").toLowerCase().includes(q)
    })
  }, [allTrades, selectedVenue, q])

  const filteredAccounts = useMemo(() => {
    return data.accounts.filter((a) => {
      if (selectedVenue !== "all" && a.venue !== selectedVenue) return false
      if (!q) return true
      return [a.label, a.venueLabel, a.address].join(" ").toLowerCase().includes(q)
    })
  }, [data.accounts, selectedVenue, q])

  const onExport = () => {
    let header: string[] = []
    let lines: string[][] = []
    const filename = `trading-arb-${activeTab}.csv`

    if (activeTab === "positions") {
      header = ["Venue", "Account", "Symbol", "Side", "Size", "Entry", "Mark", "Notional", "uPnL", "uPnL %"]
      lines = filteredPositions.map((p) => [
        p.venueLabel,
        p.address,
        p.symbol,
        p.side,
        String(p.size),
        String(p.entryPrice),
        String(p.markPrice),
        String(p.notionalValue),
        String(p.unrealizedPnl),
        p.unrealizedPnlPct.toFixed(2),
      ])
    } else if (activeTab === "arbitrage") {
      header = ["Symbol", "Long Venue", "Long Price", "Short Venue", "Short Price", "Spread bps", "Funding APR %", "Net Edge bps", "Signal"]
      lines = filteredArbitrage.map((a) => [
        a.symbol,
        a.longVenue.venueLabel,
        String(a.longVenue.markPrice),
        a.shortVenue.venueLabel,
        String(a.shortVenue.markPrice),
        a.priceSpreadBps.toFixed(2),
        a.fundingSpreadApr.toFixed(2),
        a.estNetEdgeBps.toFixed(2),
        a.signal,
      ])
    } else if (activeTab === "trades") {
      const exportTrades =
        tradeWindow === "all"
          ? filteredTrades
          : filteredTrades.filter((tr) => tr.timestamp >= data.generatedAt - tradeWindow * 86400 * 1000)
      header = ["Timestamp", "Venue", "Account", "Symbol", "Side", "Role", "Size", "Price", "Notional", "Closed PnL"]
      lines = exportTrades.map((tr) => [
        new Date(tr.timestamp).toISOString(),
        tr.venueLabel,
        tr.address,
        tr.symbol,
        tr.side,
        tr.role,
        String(tr.size),
        String(tr.price),
        String(tr.notional),
        tr.closedPnl !== null ? String(tr.closedPnl) : "",
      ])
    } else {
      header = ["Venue", "Label", "Address", "Equity", "Available", "Margin Used", "Unrealized PnL", "Realized PnL"]
      lines = filteredAccounts.map((a) => [
        a.venueLabel,
        a.label,
        a.address,
        String(a.equity),
        String(a.availableBalance),
        String(a.marginUsed),
        String(a.unrealizedPnl),
        String(a.realizedPnl),
      ])
    }

    const safeCsvCell = (raw: string) => {
      const isFormula = /^[=+\-@\t\r]/.test(raw) && !/^-\d+(\.\d+)?$/.test(raw)
      const val = isFormula ? `'${raw}` : raw
      return `"${val.replaceAll('"', '""')}"`
    }

    const csv = [header.map(safeCsvCell).join(","), ...lines.map((row) => row.map(safeCsvCell).join(","))].join("\n")
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = filename
    link.click()
    URL.revokeObjectURL(url)
    toast.success(t.exportedRows(lines.length), { description: filename })
  }

  const handleWalletsChanged = useCallback(
    (wallets: AccountConfig[], isCustom: boolean) => {
      syncEpochRef.current++
      lifetimeEpochRef.current++
      lifetimeStartedRef.current = false
      setLifetimeTrades(null)
      const byId = new Map(wallets.map((w) => [w.id, w]))
      const byKey = new Map(wallets.map((w) => [`${w.venue}:${w.address.toLowerCase()}`, w]))
      setData((prev) => ({
        ...prev,
        configuredWallets: wallets,
        isCustomWallets: isCustom,
        accounts: prev.accounts
          .map((a) => {
            const match = (a.configId ? byId.get(a.configId) : undefined) ?? byKey.get(`${a.venue}:${a.address.toLowerCase()}`)
            if (!match) return null
            const subMatch = a.label.match(/ (#\d+)$/)
            return {
              ...a,
              configId: match.id,
              venueLabel: match.venueLabel,
              label: subMatch ? `${match.label}${subMatch[1]}` : match.label,
              color: match.color,
            }
          })
          .filter((a): a is NonNullable<typeof a> => a !== null),
      }))
      triggerFullSyncRef.current?.()
      if (tradeWindow === "all") {
        void loadLifetimeTrades()
      }
    },
    [tradeWindow, loadLifetimeTrades]
  )

  return (
    <div className="assetora fixed inset-0 flex w-full overflow-clip">
      <Sidebar
        collapsed={collapsed && isDesktop}
        instant={instant}
        isDesktop={isDesktop}
        mobileOpen={mobileOpen}
        onToggle={() => toggleSidebar()}
        onCloseMobile={() => closeDrawer()}
        activeNav={activeNav}
        onNavigate={handleNavigate}
        totalEquity={data.summary.totalEquity}
      />

      <div
        aria-hidden
        onClick={() => closeDrawer()}
        className={cn(
          "fixed inset-0 z-40 bg-(--bg-overlay) transition-opacity duration-300 ease-drawer lg:hidden",
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0",
          instant && "transition-none"
        )}
      />

      <div inert={mobileOpen} className="flex h-full min-w-0 flex-1 flex-col overflow-clip">
        <div className="relative z-10 shrink-0">
          <TopBar
            data={data}
            query={query}
            onQuery={setQuery}
            onExport={onExport}
            onOpenMenu={() => toggleSidebar()}
            onOpenSettings={() => setSettingsOpen(true)}
            onSignOut={handleSignOut}
          />
        </div>
        <div ref={scrollContainerRef} className="relative min-h-0 flex-1 overflow-x-clip overflow-y-auto overscroll-y-contain">
          <main className="flex min-h-full flex-col">
            <Overview
              data={data}
              selectedVenue={selectedVenue}
              onJumpSection={handleNavigate}
            />
            <PnlReport data={data} selectedVenue={selectedVenue} />
            <DeskMonitor
              generatedAt={data.generatedAt}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              positions={filteredPositions}
              arbitrage={filteredArbitrage}
              trades={filteredTrades}
              tradeWindow={tradeWindow}
              onTradeWindowChange={handleTradeWindowChange}
              lifetimeLoading={lifetimeLoading}
              accounts={filteredAccounts}
              configuredWallets={data.configuredWallets ?? MONITORED_ACCOUNTS}
              isCustomWallets={Boolean(data.isCustomWallets)}
              onWalletsChanged={handleWalletsChanged}
              selectedVenue={selectedVenue}
              onSelectVenue={setSelectedVenue}
              hasQuery={!!query}
              onReset={() => {
                setSelectedVenue("all")
                setQuery("")
              }}
            />
          </main>
        </div>
      </div>

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        onOpenWallets={() => handleNavigate("accounts")}
      />
    </div>
  )
}
