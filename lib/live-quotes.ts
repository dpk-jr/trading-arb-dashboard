"use client"

import { computeArbitrage, normalizeSymbol } from "./arbitrage"
import type { ArbitrageLeg, DashboardPayload, VenueId } from "./types"

export type LiveQuoteMap = Record<VenueId, Map<string, { markPrice: number; oraclePrice?: number; volume24h?: number }>>

function emptyQuoteMap(): LiveQuoteMap {
  return {
    "lighter-core": new Map(),
    "lighter-rh": new Map(),
    txflow: new Map(),
    arcus: new Map(),
  }
}

const num = (v: unknown, fb = 0): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN
  return Number.isFinite(n) ? n : fb
}

/**
 * Applies ultra-low-latency direct venue quotes onto the latest DashboardPayload snapshot:
 * - Updates arbitrage legs, spreads, signals, and Top Arb KPI immediately
 * - Updates open positions' mark prices, notional exposure, and mark-to-market uPnL
 */
export function applyLiveQuotesToPayload(prev: DashboardPayload, quotes: LiveQuoteMap): DashboardPayload {
  let anyArbChanged = false
  const allUpdatedLegs: ArbitrageLeg[] = []

  for (const row of prev.arbitrage) {
    for (const leg of row.venues) {
      const q = quotes[leg.venue]?.get(leg.symbol)
      if (q && q.markPrice > 0 && Math.abs(q.markPrice - leg.markPrice) > 1e-12) {
        anyArbChanged = true
        allUpdatedLegs.push({
          ...leg,
          markPrice: q.markPrice,
          oraclePrice: q.oraclePrice && q.oraclePrice > 0 ? q.oraclePrice : leg.oraclePrice,
          volume24h: q.volume24h !== undefined && q.volume24h > 0 ? q.volume24h : leg.volume24h,
        })
      } else {
        allUpdatedLegs.push(leg)
      }
    }
  }

  let anyPosChanged = false
  let deltaUpnlTotal = 0
  const nextPositions = prev.positions.map((pos) => {
    const q = quotes[pos.venue]?.get(pos.symbol)
    if (!q || q.markPrice <= 0 || Math.abs(q.markPrice - pos.markPrice) <= 1e-12) return pos
    anyPosChanged = true
    const newMark = q.markPrice
    const diff = pos.side === "LONG" ? (newMark - pos.markPrice) * pos.size : (pos.markPrice - newMark) * pos.size
    deltaUpnlTotal += diff
    const newUpnl = pos.unrealizedPnl + diff
    const newNotional = pos.size * newMark
    const scaleRatio = pos.notionalValue > 0 ? newNotional / pos.notionalValue : 1
    return {
      ...pos,
      markPrice: newMark,
      notionalValue: newNotional,
      unrealizedPnl: newUpnl,
      unrealizedPnlPct: scaleRatio > 0 && Math.abs(pos.unrealizedPnl) > 1e-6 ? pos.unrealizedPnlPct * (newUpnl / pos.unrealizedPnl) : pos.unrealizedPnlPct,
    }
  })

  if (!anyArbChanged && !anyPosChanged) return prev

  const nextArbitrage = anyArbChanged ? computeArbitrage(allUpdatedLegs) : prev.arbitrage
  const nextUnrealized = anyPosChanged ? prev.summary.totalUnrealizedPnl + deltaUpnlTotal : prev.summary.totalUnrealizedPnl
  const nextNetPnl = anyPosChanged ? prev.summary.totalRealizedPnl + nextUnrealized : prev.summary.netPnl
  const nextLongNtl = anyPosChanged
    ? nextPositions.filter((p) => p.side === "LONG").reduce((s, p) => s + p.notionalValue, 0)
    : prev.summary.longNotional
  const nextShortNtl = anyPosChanged
    ? nextPositions.filter((p) => p.side === "SHORT").reduce((s, p) => s + p.notionalValue, 0)
    : prev.summary.shortNotional

  let nextPnlSeries = prev.pnlSeries
  if (anyPosChanged && Math.abs(deltaUpnlTotal) > 1e-6) {
    const patchSeries = (pts: typeof prev.pnlSeries["24H"]) => {
      if (pts.length === 0) return pts
      const last = pts[pts.length - 1]
      const updatedLast = {
        ...last,
        pnl: nextNetPnl,
        dailyPnl: last.dailyPnl + (nextNetPnl - last.pnl),
      }
      return [...pts.slice(0, -1), updatedLast]
    }
    nextPnlSeries = {
      "24H": patchSeries(prev.pnlSeries["24H"]),
      "7D": patchSeries(prev.pnlSeries["7D"]),
      "30D": patchSeries(prev.pnlSeries["30D"]),
      "90D": patchSeries(prev.pnlSeries["90D"]),
    }
  }

  return {
    ...prev,
    generatedAt: Date.now(),
    arbitrage: nextArbitrage,
    positions: nextPositions,
    pnlSeries: nextPnlSeries,
    summary: {
      ...prev.summary,
      totalUnrealizedPnl: nextUnrealized,
      netPnl: nextNetPnl,
      longNotional: nextLongNtl,
      shortNotional: nextShortNtl,
      totalNotionalExposure: nextLongNtl + nextShortNtl,
      bestArbSpreadBps: nextArbitrage.reduce((m, a) => Math.max(m, a.priceSpreadBps), 0),
      bestArbApr: nextArbitrage.reduce((m, a) => Math.max(m, a.fundingSpreadApr), 0),
      actionableArbCount: nextArbitrage.filter((a) => a.signal === "ACTIONABLE").length,
    },
  }
}

export function startDirectVenueQuotes({
  getTxFlowUniverse,
  onQuotes,
}: {
  getTxFlowUniverse: () => Array<{ symbol: string; index: number }>
  onQuotes: (quotes: LiveQuoteMap) => void
}): () => void {
  let stopped = false
  const quotes = emptyQuoteMap()
  let ws: WebSocket | null = null
  let wsTimer: ReturnType<typeof setTimeout> | null = null
  let pollTimer: ReturnType<typeof setTimeout> | null = null
  let flushRaf: number | null = null
  let lastCoreWsAt = 0

  const scheduleFlush = () => {
    if (stopped || flushRaf !== null) return
    flushRaf = window.requestAnimationFrame(() => {
      flushRaf = null
      if (!stopped) onQuotes(quotes)
    })
  }

  const connectCoreWs = () => {
    if (stopped || document.visibilityState === "hidden") return
    try {
      ws = new WebSocket("wss://mainnet.zklighter.elliot.ai/stream")
    } catch {
      return
    }
    ws.onopen = () => {
      try {
        ws?.send(JSON.stringify({ type: "subscribe", channel: "market_stats/all" }))
      } catch {}
    }
    ws.onmessage = (ev) => {
      if (stopped) return
      try {
        const msg = JSON.parse(String(ev.data)) as {
          market_stats?: Record<
            string,
            { symbol?: string; mark_price?: string | number; index_price?: string | number; daily_quote_token_volume?: number }
          >
        }
        if (!msg.market_stats) return
        let changed = false
        for (const item of Object.values(msg.market_stats)) {
          const sym = item.symbol ? normalizeSymbol(item.symbol) : ""
          const mark = num(item.mark_price)
          if (!sym || mark <= 0) continue
          const oracle = num(item.index_price, mark)
          const vol = num(item.daily_quote_token_volume)
          const prev = quotes["lighter-core"].get(sym)
          if (!prev || Math.abs(prev.markPrice - mark) > 1e-12) {
            changed = true
          }
          quotes["lighter-core"].set(sym, { markPrice: mark, oraclePrice: oracle, volume24h: vol })
        }
        lastCoreWsAt = Date.now()
        if (changed) scheduleFlush()
      } catch {}
    }
    ws.onclose = () => {
      ws = null
      if (!stopped && document.visibilityState === "visible") {
        wsTimer = setTimeout(connectCoreWs, 2000)
      }
    }
    ws.onerror = () => {
      try {
        ws?.close()
      } catch {}
    }
  }

  const fetchLighterBooks = async (venue: "lighter-core" | "lighter-rh", url: string) => {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(2000) })
    if (!res.ok) return false
    const json = (await res.json()) as {
      order_book_details?: Array<{
        symbol: string
        market_type: string
        mark_price?: string | number
        index_price?: string | number
        last_trade_price?: string | number
        daily_quote_token_volume?: number
      }>
    }
    let changed = false
    for (const m of json.order_book_details ?? []) {
      if (m.market_type !== "perp") continue
      const sym = normalizeSymbol(m.symbol)
      const mark = num(m.mark_price, num(m.last_trade_price))
      if (!sym || mark <= 0) continue
      const oracle = num(m.index_price, mark)
      const vol = num(m.daily_quote_token_volume)
      const prev = quotes[venue].get(sym)
      if (!prev || Math.abs(prev.markPrice - mark) > 1e-12) changed = true
      quotes[venue].set(sym, { markPrice: mark, oraclePrice: oracle, volume24h: vol })
    }
    return changed
  }

  const fetchArcusBooks = async () => {
    const res = await fetch("https://api.arcus.xyz/v1/markets", { cache: "no-store", signal: AbortSignal.timeout(2000) })
    if (!res.ok) return false
    const json = (await res.json()) as {
      markets?: Array<{
        marketDisplayName: string
        baseAsset: string
        status: string
        markPrice?: string
        oraclePrice?: string
        lastTradePrice?: string
        volume24hNotional?: string
      }>
    }
    let changed = false
    for (const m of json.markets ?? []) {
      if (m.status !== "ONLINE") continue
      const sym = normalizeSymbol(m.baseAsset || m.marketDisplayName)
      const mark = num(m.markPrice, num(m.lastTradePrice))
      if (!sym || mark <= 0) continue
      const oracle = num(m.oraclePrice, mark)
      const vol = num(m.volume24hNotional)
      const prev = quotes.arcus.get(sym)
      if (!prev || Math.abs(prev.markPrice - mark) > 1e-12) changed = true
      quotes.arcus.set(sym, { markPrice: mark, oraclePrice: oracle, volume24h: vol })
    }
    return changed
  }

  const fetchTxFlowBooks = async () => {
    const uni = getTxFlowUniverse()
    if (uni.length === 0) return false
    let changed = false
    const resList = await Promise.allSettled(
      uni.slice(0, 12).map(async (u) => {
        const res = await fetch("https://rpc.txflow.com/info", {
          method: "POST",
          cache: "no-store",
          signal: AbortSignal.timeout(2000),
          headers: { "Content-Type": "application/json", "x-api-version": "2026-08-16" },
          body: JSON.stringify({ type: "activeAssetCtx", coin: String(u.index) }),
        })
        if (!res.ok) return null
        const json = (await res.json()) as {
          data?: { markPx?: string; oraclePx?: string; dayNtlVlm?: string; nodeCtx?: { markPx?: string; oraclePx?: string } }
        }
        const d = json.data
        const mark = num(d?.nodeCtx?.markPx ?? d?.markPx)
        if (mark <= 0) return null
        return {
          symbol: u.symbol,
          markPrice: mark,
          oraclePrice: num(d?.nodeCtx?.oraclePx ?? d?.oraclePx, mark),
          volume24h: num(d?.dayNtlVlm),
        }
      })
    )
    for (const r of resList) {
      if (r.status !== "fulfilled" || !r.value) continue
      const prev = quotes.txflow.get(r.value.symbol)
      if (!prev || Math.abs(prev.markPrice - r.value.markPrice) > 1e-12) changed = true
      quotes.txflow.set(r.value.symbol, {
        markPrice: r.value.markPrice,
        oraclePrice: r.value.oraclePrice,
        volume24h: r.value.volume24h,
      })
    }
    return changed
  }

  const runDirectPoll = async () => {
    if (stopped || document.visibilityState === "hidden") return
    const needCoreRest = Date.now() - lastCoreWsAt > 1800
    const tasks: Array<Promise<boolean>> = [
      fetchLighterBooks("lighter-rh", "https://api.rh.lighter.xyz/api/v1/orderBookDetails").catch(() => false),
      fetchArcusBooks().catch(() => false),
      fetchTxFlowBooks().catch(() => false),
    ]
    if (needCoreRest) {
      tasks.push(fetchLighterBooks("lighter-core", "https://mainnet.zklighter.elliot.ai/api/v1/orderBookDetails").catch(() => false))
    }
    const results = await Promise.all(tasks)
    if (!stopped && results.some(Boolean)) {
      scheduleFlush()
    }
    if (!stopped && document.visibilityState === "visible") {
      pollTimer = setTimeout(() => {
        void runDirectPoll()
      }, 350)
    }
  }

  const onVisibility = () => {
    if (document.visibilityState === "hidden") {
      if (pollTimer) {
        clearTimeout(pollTimer)
        pollTimer = null
      }
      if (wsTimer) {
        clearTimeout(wsTimer)
        wsTimer = null
      }
      try {
        ws?.close()
      } catch {}
      ws = null
    } else if (!stopped) {
      if (!ws) connectCoreWs()
      if (!pollTimer) void runDirectPoll()
    }
  }

  connectCoreWs()
  void runDirectPoll()
  document.addEventListener("visibilitychange", onVisibility)

  return () => {
    stopped = true
    document.removeEventListener("visibilitychange", onVisibility)
    if (pollTimer) clearTimeout(pollTimer)
    if (wsTimer) clearTimeout(wsTimer)
    if (flushRaf !== null) window.cancelAnimationFrame(flushRaf)
    try {
      ws?.close()
    } catch {}
  }
}
