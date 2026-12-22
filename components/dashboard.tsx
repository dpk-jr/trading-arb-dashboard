"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { BREAKPOINTS, useMediaQuery } from "@/lib/use-media-query"
import { cn } from "@/lib/utils"
import type { DashboardPayload, VenueId } from "@/lib/types"
import { useLocale } from "./providers"
import { Sidebar, type NavSection } from "./sidebar"
import { TopBar } from "./top-bar"
import { Overview } from "./overview"
import { PnlReport } from "./pnl-report"
import { DeskMonitor, type MonitorTab } from "./desk-monitor"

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
  pnlSeries: { "24H": [], "7D": [], "30D": [], "90D": [] },
  dailyCalendar: [],
  alerts: [],
}

export function TradingArbDashboard({ initialData }: { initialData?: DashboardPayload }) {
  const router = useRouter()
  const { t } = useLocale()
  const isDesktop = useMediaQuery(BREAKPOINTS.lg, true)
  const [collapsed, setCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [instant, setInstant] = useState(false)
  const mobileOpen = drawerOpen && !isDesktop

  const [data, setData] = useState<DashboardPayload>(initialData ?? EMPTY_PAYLOAD)
  const [loading, setLoading] = useState(!initialData)
  const [refreshing, setRefreshing] = useState(false)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [streamConnected, setStreamConnected] = useState(false)

  const [activeNav, setActiveNav] = useState<NavSection>("overview")
  const [activeTab, setActiveTab] = useState<MonitorTab>("positions")
  const [selectedVenue, setSelectedVenue] = useState<VenueId | "all">("all")
  const [query, setQuery] = useState("")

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

  const fetchLive = useCallback(
    async (notify = false) => {
      setRefreshing(true)
      try {
        const res = await fetch("/api/dashboard", { cache: "no-store" })
        if (res.status === 401) {
          router.replace("/login")
          router.refresh()
          return
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = (await res.json()) as DashboardPayload
        setData(json)
        if (notify) toast.success(t.synced)
      } catch (err) {
        if (notify) {
          toast.error(err instanceof Error ? err.message : "Sync failed")
        }
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [t.synced, router]
  )

  const handleSignOut = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" })
    } finally {
      router.replace("/login")
      router.refresh()
    }
  }, [router])

  useEffect(() => {
    if (initialData) return
    let active = true
    fetch("/api/dashboard", { cache: "no-store" })
      .then((res) => {
        if (res.status === 401) {
          router.replace("/login")
          router.refresh()
          return Promise.reject(new Error("Unauthorized"))
        }
        return res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))
      })
      .then((json: DashboardPayload) => {
        if (active) setData(json)
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [initialData, router])

  // Real-time SSE live tracker (~1.5s ticks, pauses automatically when tab is hidden)
  useEffect(() => {
    if (!autoRefresh) return

    let es: EventSource | null = null
    let closed = false

    const connect = () => {
      if (closed || document.visibilityState === "hidden") return
      es?.close()
      const source = new EventSource("/api/stream")
      es = source
      source.onopen = () => {
        if (!closed) setStreamConnected(true)
      }
      source.addEventListener("full", (ev) => {
        if (closed) return
        try {
          const json = JSON.parse((ev as MessageEvent).data) as DashboardPayload
          setData(json)
          setLoading(false)
          setStreamConnected(true)
        } catch {}
      })
      source.addEventListener("patch", (ev) => {
        if (closed) return
        try {
          const patch = JSON.parse((ev as MessageEvent).data) as DashboardPayload
          setData((prev) => {
            const seen = new Set<string>()
            const mergedTrades = [...patch.trades, ...prev.trades].filter((tr) => {
              if (seen.has(tr.id)) return false
              seen.add(tr.id)
              return true
            })
            mergedTrades.sort((a, b) => b.timestamp - a.timestamp)
            return {
              ...patch,
              trades: mergedTrades,
              dailyCalendar: prev.dailyCalendar.length > 0 ? prev.dailyCalendar : patch.dailyCalendar,
              venuePnlSeries: patch.venuePnlSeries ?? prev.venuePnlSeries,
            }
          })
          setLoading(false)
          setStreamConnected(true)
        } catch {}
      })
      source.onerror = () => {
        if (!closed) setStreamConnected(false)
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        es?.close()
        es = null
        setStreamConnected(false)
      } else {
        connect()
      }
    }

    connect()
    document.addEventListener("visibilitychange", onVisibility)

    return () => {
      closed = true
      setStreamConnected(false)
      es?.close()
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [autoRefresh])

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

  const handleNavigate = (nav: NavSection) => {
    setActiveNav(nav)
    if (nav === "positions" || nav === "arbitrage" || nav === "trades" || nav === "accounts") {
      setActiveTab(nav)
      document.getElementById("desk-monitor")?.scrollIntoView({ behavior: "smooth", block: "start" })
    } else {
      document.getElementById("as-overview")?.scrollIntoView({ behavior: "smooth", block: "start" })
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

  const filteredTrades = useMemo(() => {
    return data.trades.filter((tr) => {
      if (selectedVenue !== "all" && tr.venue !== selectedVenue) return false
      if (!q) return true
      return [tr.symbol, tr.venueLabel, tr.address, tr.accountLabel, tr.side, tr.role].join(" ").toLowerCase().includes(q)
    })
  }, [data.trades, selectedVenue, q])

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
      header = ["Timestamp", "Venue", "Account", "Symbol", "Side", "Role", "Size", "Price", "Notional", "Closed PnL"]
      lines = filteredTrades.map((tr) => [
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

  return (
    <div className="assetora flex h-dvh w-full overflow-hidden">
      <Sidebar
        collapsed={collapsed && isDesktop}
        instant={instant}
        isDesktop={isDesktop}
        mobileOpen={mobileOpen}
        onToggle={() => toggleSidebar()}
        onCloseMobile={() => closeDrawer()}
        activeNav={activeNav}
        onNavigate={handleNavigate}
        selectedVenue={selectedVenue}
        onSelectVenue={setSelectedVenue}
        query={query}
        onQuery={setQuery}
        venueHealth={data.venueHealth}
        accounts={data.accounts}
        totalEquity={data.summary.totalEquity}
        onSignOut={handleSignOut}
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

      <div inert={mobileOpen} className="flex h-full min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto">
        <div className="sticky top-0 z-10">
          <TopBar
            data={data}
            query={query}
            onQuery={setQuery}
            onExport={onExport}
            onOpenMenu={() => toggleSidebar()}
            onRefresh={() => fetchLive(true)}
            refreshing={refreshing || loading}
            autoRefresh={autoRefresh}
            streamConnected={streamConnected}
            onToggleAutoRefresh={() => setAutoRefresh((v) => !v)}
            alerts={data.alerts}
            onSignOut={handleSignOut}
          />
        </div>
        <main className="flex flex-1 flex-col">
          <Overview
            data={data}
            selectedVenue={selectedVenue}
            onSelectVenue={setSelectedVenue}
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
            accounts={filteredAccounts}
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
  )
}
