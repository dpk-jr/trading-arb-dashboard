"use client"

import { computeArbitrage, normalizeSymbol } from "./arbitrage"
import type { ArbitrageLeg, DashboardPayload, PnlPoint, VenueId } from "./types"

export type LiveQuote = {
  markPrice: number
  oraclePrice?: number
  volume24h?: number
  updatedAt: number
}

export type LiveQuoteMap = Record<VenueId, Map<string, LiveQuote>>

function emptyQuoteMap(): LiveQuoteMap {
  return {
    "lighter-core": new Map(),
    "lighter-rh": new Map(),
    txflow: new Map(),
    arcus: new Map(),
    tradexyz: new Map(),
  }
}

const num = (v: unknown, fb = 0): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN
  return Number.isFinite(n) ? n : fb
}

function patchSeriesTail(
  series: Record<"24H" | "7D" | "30D" | "90D" | "ALL", PnlPoint[]>,
  deltaPnl: number,
  ts = Date.now()
): Record<"24H" | "7D" | "30D" | "90D" | "ALL", PnlPoint[]> {
  if (Math.abs(deltaPnl) <= 1e-6) return series
  const todayUtc = new Date(ts).toISOString().slice(0, 10)
  const utcMidnightMs = new Date(todayUtc + "T00:00:00Z").getTime()
  const pad2 = (n: number) => String(n).padStart(2, "0")
  const d = new Date(ts)
  const curHourLabel = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`
  const curDayLabel = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })

  const patchDailyOrHourly = (pts: PnlPoint[], is24h: boolean, isDaily: boolean) => {
    if (pts.length === 0) return pts
    const last = pts[pts.length - 1]
    if ((is24h || isDaily) && last.fullDate < todayUtc) {
      const nextPnl = last.pnl + deltaPnl
      const nextEq = Math.max(0, last.equity + deltaPnl)
      if (is24h) {
        return [
          {
            timestamp: utcMidnightMs,
            label: "00:00",
            fullDate: todayUtc,
            equity: Math.max(0, last.equity),
            pnl: last.pnl,
            dailyPnl: 0,
            prevPnl: last.pnl,
            volume: 0,
          },
          {
            timestamp: Math.max(utcMidnightMs + 60_000, ts),
            label: curHourLabel,
            fullDate: todayUtc,
            equity: nextEq,
            pnl: nextPnl,
            dailyPnl: deltaPnl,
            prevPnl: last.pnl,
            volume: 0,
          },
        ]
      }
      return [
        ...pts,
        {
          timestamp: utcMidnightMs,
          label: curDayLabel,
          fullDate: todayUtc,
          equity: nextEq,
          pnl: nextPnl,
          dailyPnl: deltaPnl,
          prevPnl: last.pnl,
          volume: 0,
        },
      ]
    }
    const updatedLast: PnlPoint = {
      ...last,
      equity: Math.max(0, last.equity + deltaPnl),
      pnl: last.pnl + deltaPnl,
      dailyPnl: last.dailyPnl + deltaPnl,
    }
    return [...pts.slice(0, -1), updatedLast]
  }
  return {
    "24H": patchDailyOrHourly(series["24H"], true, false),
    "7D": patchDailyOrHourly(series["7D"], false, false),
    "30D": patchDailyOrHourly(series["30D"], false, true),
    "90D": patchDailyOrHourly(series["90D"], false, true),
    ALL: patchDailyOrHourly(series.ALL, false, true),
  }
}

export function syncCalendarToday(
  calendar: DashboardPayload["dailyCalendar"],
  ts: number,
  liveNetPnl: number,
  liveEquity: number
): DashboardPayload["dailyCalendar"] {
  if (calendar.length === 0) return calendar
  const todayUtc = new Date(ts).toISOString().slice(0, 10)
  const utcMidnightMs = new Date(todayUtc + "T00:00:00Z").getTime()
  const last = calendar[calendar.length - 1]
  if (last.date < todayUtc) {
    return [
      ...calendar,
      {
        date: todayUtc,
        timestamp: utcMidnightMs,
        dailyPnl: liveNetPnl - last.cumulativePnl,
        cumulativePnl: liveNetPnl,
        equity: Math.max(0, liveEquity),
        volume: 0,
      },
    ]
  }
  const prevCum = calendar.length >= 2 ? calendar[calendar.length - 2].cumulativePnl : last.cumulativePnl - last.dailyPnl
  const updatedLast = {
    ...last,
    dailyPnl: liveNetPnl - prevCum,
    cumulativePnl: liveNetPnl,
    equity: Math.max(0, liveEquity),
  }
  return [...calendar.slice(0, -1), updatedLast]
}

/**
 * Applies ultra-low-latency direct venue quotes onto the latest DashboardPayload snapshot:
 * - Updates arbitrage legs, spreads, signals, and Top Arb KPI immediately
 * - Updates open positions' mark prices, notional exposure, and mark-to-market uPnL
 * - Synchronizes account equity/uPnL, KPI totals, and PnL/Equity chart & calendar tails consistently
 */
export function applyLiveQuotesToPayload(
  prev: DashboardPayload,
  quotes: LiveQuoteMap,
  minQuoteTs = 0
): DashboardPayload {
  let anyArbChanged = false
  const allUpdatedLegs: ArbitrageLeg[] = []

  for (const row of prev.arbitrage) {
    for (const leg of row.venues) {
      const q = quotes[leg.venue]?.get(leg.symbol)
      if (q && q.updatedAt >= minQuoteTs && q.markPrice > 0 && Math.abs(q.markPrice - leg.markPrice) > 1e-12) {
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
  const deltaByAccount = new Map<string, number>()
  const deltaByAccountFallback = new Map<string, number>()
  const deltaByVenue = new Map<VenueId, number>()

  const nextPositions = prev.positions.map((pos) => {
    const q = quotes[pos.venue]?.get(pos.symbol)
    if (!q || q.updatedAt < minQuoteTs || q.markPrice <= 0 || Math.abs(q.markPrice - pos.markPrice) <= 1e-12) {
      return pos
    }
    anyPosChanged = true
    const newMark = q.markPrice
    const diff = pos.side === "LONG" ? (newMark - pos.markPrice) * pos.size : (pos.markPrice - newMark) * pos.size
    deltaUpnlTotal += diff

    const exactKey = `${pos.venue}:${pos.address.toLowerCase()}:${pos.accountLabel}`
    const fbKey = `${pos.venue}:${pos.address.toLowerCase()}`
    deltaByAccount.set(exactKey, (deltaByAccount.get(exactKey) ?? 0) + diff)
    deltaByAccountFallback.set(fbKey, (deltaByAccountFallback.get(fbKey) ?? 0) + diff)
    deltaByVenue.set(pos.venue, (deltaByVenue.get(pos.venue) ?? 0) + diff)

    const newUpnl = pos.unrealizedPnl + diff
    const newNotional = pos.size * newMark
    const marginBasis = pos.leverage && pos.leverage > 0 ? newNotional / pos.leverage : newNotional
    const nextPct = marginBasis > 0 ? (newUpnl / marginBasis) * 100 : pos.unrealizedPnlPct

    return {
      ...pos,
      markPrice: newMark,
      notionalValue: newNotional,
      unrealizedPnl: newUpnl,
      unrealizedPnlPct: nextPct,
    }
  })

  if (!anyArbChanged && !anyPosChanged) return prev

  const nextArbitrage = anyArbChanged ? computeArbitrage(allUpdatedLegs) : prev.arbitrage

  const accountCounts = new Map<string, number>()
  for (const a of prev.accounts) {
    const k = `${a.venue}:${a.address.toLowerCase()}`
    accountCounts.set(k, (accountCounts.get(k) ?? 0) + 1)
  }

  const nextAccounts = anyPosChanged
    ? prev.accounts.map((a) => {
        const exactKey = `${a.venue}:${a.address.toLowerCase()}:${a.label}`
        const fbKey = `${a.venue}:${a.address.toLowerCase()}`
        const delta =
          deltaByAccount.get(exactKey) ??
          ((accountCounts.get(fbKey) ?? 0) === 1 ? deltaByAccountFallback.get(fbKey) : undefined) ??
          0
        if (Math.abs(delta) <= 1e-12) return a
        return {
          ...a,
          equity: Math.max(0, a.equity + delta),
          unrealizedPnl: a.unrealizedPnl + delta,
        }
      })
    : prev.accounts

  const nowTs = Date.now()
  const nextEquity = anyPosChanged ? Math.max(0, prev.summary.totalEquity + deltaUpnlTotal) : prev.summary.totalEquity
  const nextUnrealized = anyPosChanged ? prev.summary.totalUnrealizedPnl + deltaUpnlTotal : prev.summary.totalUnrealizedPnl
  const nextNetPnl = anyPosChanged ? prev.summary.netPnl + deltaUpnlTotal : prev.summary.netPnl
  const nextLongNtl = anyPosChanged
    ? nextPositions.filter((p) => p.side === "LONG").reduce((s, p) => s + p.notionalValue, 0)
    : prev.summary.longNotional
  const nextShortNtl = anyPosChanged
    ? nextPositions.filter((p) => p.side === "SHORT").reduce((s, p) => s + p.notionalValue, 0)
    : prev.summary.shortNotional

  const nextPnlSeries = anyPosChanged ? patchSeriesTail(prev.pnlSeries, deltaUpnlTotal, nowTs) : prev.pnlSeries
  const nextCalendar = anyPosChanged ? syncCalendarToday(prev.dailyCalendar, nowTs, nextNetPnl, nextEquity) : prev.dailyCalendar
  let nextVenuePnlSeries = prev.venuePnlSeries
  if (anyPosChanged && prev.venuePnlSeries) {
    const updatedVenueSeries = { ...prev.venuePnlSeries }
    for (const [venue, vDelta] of deltaByVenue.entries()) {
      const existing = updatedVenueSeries[venue]
      if (existing && Math.abs(vDelta) > 1e-6) {
        updatedVenueSeries[venue] = patchSeriesTail(existing, vDelta, nowTs)
      }
    }
    nextVenuePnlSeries = updatedVenueSeries
  }

  return {
    ...prev,
    generatedAt: nowTs,
    arbitrage: nextArbitrage,
    positions: nextPositions,
    accounts: nextAccounts,
    pnlSeries: nextPnlSeries,
    venuePnlSeries: nextVenuePnlSeries,
    dailyCalendar: nextCalendar,
    summary: {
      ...prev.summary,
      totalEquity: nextEquity,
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
  onQuotes,
}: {
  getTxFlowUniverse?: () => Array<{ symbol: string; index: number }>
  onQuotes: (quotes: LiveQuoteMap) => void
}): () => void {
  let stopped = false
  const quotes = emptyQuoteMap()
  let coreWs: WebSocket | null = null
  let coreWsTimer: ReturnType<typeof setTimeout> | null = null
  let txWs: WebSocket | null = null
  let txWsTimer: ReturnType<typeof setTimeout> | null = null
  let xyzWs: WebSocket | null = null
  let xyzWsTimer: ReturnType<typeof setTimeout> | null = null
  let pollTimer: ReturnType<typeof setTimeout> | null = null
  let flushRaf: number | null = null
  let lastCoreWsAt = 0
  let lastXyzWsAt = Date.now()
  let lastXyzRestAt = Date.now()
  let xyzBackoffUntil = 0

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
      coreWs = new WebSocket("wss://mainnet.zklighter.elliot.ai/stream")
    } catch {
      return
    }
    coreWs.onopen = () => {
      try {
        coreWs?.send(JSON.stringify({ type: "subscribe", channel: "market_stats/all" }))
      } catch {}
    }
    coreWs.onmessage = (ev) => {
      if (stopped) return
      try {
        const msg = JSON.parse(String(ev.data)) as {
          market_stats?: Record<
            string,
            { symbol?: string; mark_price?: string | number; index_price?: string | number; daily_quote_token_volume?: number }
          >
        }
        if (!msg.market_stats) return
        const now = Date.now()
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
          quotes["lighter-core"].set(sym, { markPrice: mark, oraclePrice: oracle, volume24h: vol, updatedAt: now })
        }
        lastCoreWsAt = now
        if (changed) scheduleFlush()
      } catch {}
    }
    coreWs.onclose = () => {
      coreWs = null
      if (!stopped && document.visibilityState === "visible") {
        coreWsTimer = setTimeout(connectCoreWs, 2000)
      }
    }
    coreWs.onerror = () => {
      try {
        coreWs?.close()
      } catch {}
    }
  }

  const connectTxFlowWs = () => {
    if (stopped || document.visibilityState === "hidden") return
    try {
      txWs = new WebSocket("wss://rpc.txflow.com/ws")
    } catch {
      return
    }
    txWs.onopen = () => {
      try {
        txWs?.send(JSON.stringify({ method: "subscribe", subscription: { type: "allMids" } }))
      } catch {}
    }
    txWs.onmessage = (ev) => {
      if (stopped) return
      try {
        const msg = JSON.parse(String(ev.data)) as {
          channel?: string
          data?: { mids?: Record<string, string | number> }
        }
        const mids = msg.data?.mids
        if (!mids) return
        const now = Date.now()
        let changed = false
        for (const [rawSym, rawPx] of Object.entries(mids)) {
          const sym = normalizeSymbol(rawSym)
          const mark = num(rawPx)
          if (!sym || mark <= 0) continue
          const prev = quotes.txflow.get(sym)
          if (!prev || Math.abs(prev.markPrice - mark) > 1e-12) {
            changed = true
          }
          quotes.txflow.set(sym, { markPrice: mark, updatedAt: now })
        }
        if (changed) scheduleFlush()
      } catch {}
    }
    txWs.onclose = () => {
      txWs = null
      if (!stopped && document.visibilityState === "visible") {
        txWsTimer = setTimeout(connectTxFlowWs, 2000)
      }
    }
    txWs.onerror = () => {
      try {
        txWs?.close()
      } catch {}
    }
  }

  const connectXyzWs = () => {
    if (stopped || document.visibilityState === "hidden") return
    try {
      xyzWs = new WebSocket("wss://api.hyperliquid.xyz/ws")
    } catch {
      return
    }
    xyzWs.onopen = () => {
      try {
        xyzWs?.send(JSON.stringify({ method: "subscribe", subscription: { type: "allMids", dex: "xyz" } }))
      } catch {}
    }
    xyzWs.onmessage = (ev) => {
      if (stopped) return
      try {
        const msg = JSON.parse(String(ev.data)) as {
          channel?: string
          data?: { mids?: Record<string, string | number> }
        }
        const mids = msg.data?.mids
        if (!mids) return
        const now = Date.now()
        let changed = false
        for (const [rawSym, rawPx] of Object.entries(mids)) {
          if (!rawSym.toLowerCase().startsWith("xyz:")) continue
          const sym = normalizeSymbol(rawSym)
          const mark = num(rawPx)
          if (!sym || mark <= 0) continue
          const prev = quotes.tradexyz.get(sym)
          if (!prev || Math.abs(prev.markPrice - mark) > 1e-12) {
            changed = true
          }
          quotes.tradexyz.set(sym, {
            markPrice: mark,
            oraclePrice: prev?.oraclePrice,
            volume24h: prev?.volume24h,
            updatedAt: now,
          })
        }
        lastXyzWsAt = now
        if (changed) scheduleFlush()
      } catch {}
    }
    xyzWs.onclose = () => {
      xyzWs = null
      if (!stopped && document.visibilityState === "visible") {
        xyzWsTimer = setTimeout(connectXyzWs, 2000)
      }
    }
    xyzWs.onerror = () => {
      try {
        xyzWs?.close()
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
    const now = Date.now()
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
      quotes[venue].set(sym, { markPrice: mark, oraclePrice: oracle, volume24h: vol, updatedAt: now })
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
    const now = Date.now()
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
      quotes.arcus.set(sym, { markPrice: mark, oraclePrice: oracle, volume24h: vol, updatedAt: now })
    }
    return changed
  }

  const fetchTradeXyzBooks = async () => {
    lastXyzRestAt = Date.now()
    const res = await fetch("https://api.hyperliquid.xyz/info", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "metaAndAssetCtxs", dex: "xyz" }),
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    })
    if (res.status === 429) {
      xyzBackoffUntil = Date.now() + 30_000
      return false
    }
    if (!res.ok) return false
    const json = (await res.json()) as [
      { universe?: Array<{ name?: string; isDelisted?: boolean }> },
      Array<{ markPx?: string; oraclePx?: string; midPx?: string; dayNtlVlm?: string }>,
    ]
    const universe = Array.isArray(json?.[0]?.universe) ? json[0].universe : []
    const ctxs = Array.isArray(json?.[1]) ? json[1] : []
    const now = Date.now()
    let changed = false
    for (let i = 0; i < universe.length; i++) {
      const u = universe[i]
      const c = ctxs[i]
      if (!u?.name || u.isDelisted || !c) continue
      if (!u.name.toLowerCase().startsWith("xyz:")) continue
      const sym = normalizeSymbol(u.name)
      const mark = num(c.markPx, num(c.midPx))
      if (!sym || mark <= 0) continue
      const oracle = num(c.oraclePx, mark)
      const vol = num(c.dayNtlVlm)
      const prev = quotes.tradexyz.get(sym)
      if (!prev || Math.abs(prev.markPrice - mark) > 1e-12) changed = true
      quotes.tradexyz.set(sym, { markPrice: mark, oraclePrice: oracle, volume24h: vol, updatedAt: now })
    }
    return changed
  }

  const runDirectPoll = async () => {
    if (stopped || document.visibilityState === "hidden") return
    const now = Date.now()
    const needCoreRest = now - lastCoreWsAt > 1800
    const needXyzRest =
      now >= xyzBackoffUntil &&
      (now - lastXyzRestAt > 45_000 || (now - lastXyzWsAt > 15_000 && now - lastXyzRestAt > 15_000))
    const tasks: Array<Promise<boolean>> = [
      fetchLighterBooks("lighter-rh", "https://api.rh.lighter.xyz/api/v1/orderBookDetails").catch(() => false),
      fetchArcusBooks().catch(() => false),
    ]
    if (needCoreRest) {
      tasks.push(fetchLighterBooks("lighter-core", "https://mainnet.zklighter.elliot.ai/api/v1/orderBookDetails").catch(() => false))
    }
    if (needXyzRest) {
      tasks.push(fetchTradeXyzBooks().catch(() => false))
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
      if (coreWsTimer) {
        clearTimeout(coreWsTimer)
        coreWsTimer = null
      }
      if (txWsTimer) {
        clearTimeout(txWsTimer)
        txWsTimer = null
      }
      if (xyzWsTimer) {
        clearTimeout(xyzWsTimer)
        xyzWsTimer = null
      }
      try {
        coreWs?.close()
      } catch {}
      coreWs = null
      try {
        txWs?.close()
      } catch {}
      txWs = null
      try {
        xyzWs?.close()
      } catch {}
      xyzWs = null
    } else if (!stopped) {
      if (!coreWs) connectCoreWs()
      if (!txWs) connectTxFlowWs()
      if (!xyzWs) connectXyzWs()
      if (!pollTimer) void runDirectPoll()
    }
  }

  connectCoreWs()
  connectTxFlowWs()
  connectXyzWs()
  void runDirectPoll()
  document.addEventListener("visibilitychange", onVisibility)

  return () => {
    stopped = true
    document.removeEventListener("visibilitychange", onVisibility)
    if (pollTimer) clearTimeout(pollTimer)
    if (coreWsTimer) clearTimeout(coreWsTimer)
    if (txWsTimer) clearTimeout(txWsTimer)
    if (xyzWsTimer) clearTimeout(xyzWsTimer)
    if (flushRaf !== null) window.cancelAnimationFrame(flushRaf)
    try {
      coreWs?.close()
    } catch {}
    try {
      txWs?.close()
    } catch {}
    try {
      xyzWs?.close()
    } catch {}
  }
}
