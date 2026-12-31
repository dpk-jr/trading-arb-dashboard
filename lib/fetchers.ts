import type {
  AccountConfig,
  AccountSummary,
  ArbitrageLeg,
  CalendarDayPoint,
  DashboardAlert,
  DashboardPayload,
  PnlPoint,
  PositionRow,
  TradeRow,
  VenueHealth,
  VenueId,
} from "./types"
import { computeArbitrage, normalizeSymbol } from "./arbitrage"
import { MONITORED_ACCOUNTS, VENUE_META } from "./venues"

const TIMEOUT_MS = 6000

type CachedMapEntry = { ts: number; rawTs: number; pnl: number; equity: number; volume?: number; seedPnl?: number }
const lighterPnlCache = new Map<
  string,
  {
    daily: Array<Map<string, CachedMapEntry & { volume: number }>>
    hourly: Array<Map<string, CachedMapEntry & { volume: number }>>
  }
>()
const lighterTradesCache = new Map<string, TradeRow[]>()
const lastLighterTradesFetchAt = new Map<string, number>()
const lighterRealizedCache = new Map<string, number>()
const lighterFundingCache = new Map<VenueId, { at: number; map: Map<string, number> }>()
const lighterMarketsCache = new Map<
  VenueId,
  {
    at: number
    markMap: Map<string, LighterOrderBookDetail>
    marketLegs: ArbitrageLeg[]
  }
>()
const lighterAccountFallback = new Map<
  string,
  {
    at: number
    accounts: AccountSummary[]
    positions: PositionRow[]
    subaccountTasks: Array<{ cfg: AccountConfig; raw: LighterAccountRaw; hiddenEmpty?: boolean }>
  }
>()

const arcusPnlCache = new Map<
  string,
  {
    daily: Array<Map<string, CachedMapEntry>>
    hourly: Array<Map<string, CachedMapEntry>>
  }
>()
const arcusTradesCache = new Map<string, TradeRow[]>()

let txflowMetaCache: {
  at: number
  universe: Array<{ name: string; index: number; haltTrading?: boolean }>
} | null = null
let txflowCtxCache: {
  at: number
  legs: ArbitrageLeg[]
} | null = null
const txflowLedgerCache = new Map<string, { at: number; netDeposits: number; firstLedgerTs: number | null }>()
let tradexyzCtxCache: {
  at: number
  legs: ArbitrageLeg[]
} | null = null
const lifetimeTradesCache = new Map<string, { at: number; trades: TradeRow[] }>()
const inflightLifetimeMap = new Map<string, Promise<TradeRow[]>>()

function mergeTradesById(recent: TradeRow[], historical: TradeRow[]): TradeRow[] {
  const seen = new Set<string>()
  const merged: TradeRow[] = []
  for (const t of recent) {
    if (!seen.has(t.id)) {
      seen.add(t.id)
      merged.push(t)
    }
  }
  for (const t of historical) {
    if (!seen.has(t.id)) {
      seen.add(t.id)
      merged.push(t)
    }
  }
  return merged
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<{ data: T; latencyMs: number }> {
  const started = Date.now()
  let lastErr: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (res.ok) {
        const data = (await res.json()) as T
        return { data, latencyMs: Date.now() - started }
      }
      const err = new Error(`HTTP ${res.status}`)
      if (attempt === 0 && (res.status === 429 || res.status >= 500)) {
        const retryAfter = Number(res.headers.get("retry-after") ?? 0)
        const waitMs = retryAfter > 0 ? Math.min(retryAfter * 1000, 1000) : 240 + Math.floor(Math.random() * 180)
        await new Promise((r) => setTimeout(r, waitMs))
        lastErr = err
        continue
      }
      throw err
    } catch (e) {
      lastErr = e
      if (attempt === 0 && !(e instanceof Error && e.message.startsWith("HTTP 40"))) {
        await new Promise((r) => setTimeout(r, 220))
        continue
      }
      throw e
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Fetch failed")
}

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN
  return Number.isFinite(n) ? n : fallback
}

const formatDayLabel = (ms: number) => {
  const d = new Date(ms)
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
}

const formatHourLabel = (ms: number) => {
  const d = new Date(ms)
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" })
}

const timeAgo = (ms: number): string => {
  const diff = Math.max(0, Date.now() - ms)
  const mins = Math.floor(diff / 60000)
  if (mins < 60) return `${Math.max(1, mins)}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  return `${days}d ago`
}

/* ------------------------------------------------------------------ Lighter (Core & RH) */

type LighterPositionRaw = {
  market_id: number
  symbol: string
  initial_margin_fraction?: string
  sign: number
  position: string
  avg_entry_price: string
  position_value: string
  unrealized_pnl: string
  realized_pnl: string
  liquidation_price?: string
  total_funding_paid_out?: string
  margin_mode?: number
}

type LighterAccountRaw = {
  index: number
  l1_address: string
  available_balance: string
  collateral: string
  total_asset_value?: string
  pending_order_count?: number
  positions?: LighterPositionRaw[]
}

type LighterPnlRaw = {
  timestamp: number
  trade_pnl?: number
  trade_spot_pnl?: number
  pool_pnl?: number
  inflow?: number
  outflow?: number
  volume?: number
}

type LighterTradeRaw = {
  trade_id_str?: string
  trade_id: number
  tx_hash?: string
  market_symbol: string
  market_kind?: string
  size: string
  price: string
  usd_amount?: string
  ask_account_id: number
  bid_account_id: number
  is_maker_ask?: boolean
  timestamp: number
  ask_account_pnl?: string
  bid_account_pnl?: string
}

type LighterOrderBookDetail = {
  symbol: string
  market_id: number
  market_type: string
  mark_price?: string | number
  index_price?: string | number
  last_trade_price?: string | number
  daily_quote_token_volume?: number
}

type LighterFundingRate = {
  market_id: number
  exchange: string
  symbol: string
  rate: number
}

async function fetchLighterVenue(
  venue: "lighter-core" | "lighter-rh",
  baseUrl: string,
  configs: AccountConfig[],
  fast = false
) {
  const venueLabel = VENUE_META[venue].label
  const venueCacheKey = `${venue}:${configs.map((c) => c.address.toLowerCase()).sort().join(",")}`
  const started = Date.now()

  const accounts: AccountSummary[] = []
  const positions: PositionRow[] = []
  let trades: TradeRow[] = []
  let perAccountDailyMaps: Array<Map<string, { ts: number; rawTs: number; pnl: number; equity: number; volume: number }>> = []
  let perAccountHourlyMaps: Array<Map<string, { ts: number; rawTs: number; pnl: number; equity: number; volume: number }>> = []
  const marketLegs: ArbitrageLeg[] = []

  const errors: string[] = []
  const nowStart = Date.now()
  const cachedMarkets = lighterMarketsCache.get(venue)
  const cachedFunding = lighterFundingCache.get(venue)
  const reuseMarkets = fast && cachedMarkets && nowStart - cachedMarkets.at < 250
  const reuseFunding = Boolean(cachedFunding && nowStart - cachedFunding.at < 30_000)

  const [obRes, frRes, ...acctResults] = await Promise.all([
    reuseMarkets
      ? Promise.resolve({ status: "cached" as const })
      : fetchJson<{ order_book_details?: LighterOrderBookDetail[] }>(`${baseUrl}/api/v1/orderBookDetails`).then(
          (value) => ({ status: "fulfilled" as const, value }),
          (reason) => ({ status: "rejected" as const, reason })
        ),
    reuseFunding
      ? Promise.resolve({ status: "cached" as const })
      : fetchJson<{ funding_rates?: LighterFundingRate[] }>(`${baseUrl}/api/v1/funding-rates`).then(
          (value) => ({ status: "fulfilled" as const, value }),
          (reason) => ({ status: "rejected" as const, reason })
        ),
    ...configs.map((cfg) =>
      fetchJson<{ accounts?: LighterAccountRaw[] }>(
        `${baseUrl}/api/v1/account?by=l1_address&value=${cfg.address}&active_only=true`
      ).then(
        (value) => ({ status: "fulfilled" as const, value }),
        (reason) => ({ status: "rejected" as const, reason })
      )
    ),
  ])

  let markMap = new Map<string, LighterOrderBookDetail>()
  let fundingMap = cachedFunding ? new Map(cachedFunding.map) : new Map<string, number>()

  if (reuseMarkets && cachedMarkets) {
    markMap = cachedMarkets.markMap
    marketLegs.push(...cachedMarkets.marketLegs)
  } else {
    if (obRes.status === "fulfilled") {
      for (const m of obRes.value.data.order_book_details ?? []) {
        markMap.set(normalizeSymbol(m.symbol), m)
      }
    } else if (cachedMarkets && nowStart - cachedMarkets.at < 120_000) {
      markMap = cachedMarkets.markMap
    } else {
      errors.push(`Markets: ${obRes.status === "rejected" ? obRes.reason?.message ?? "error" : "error"}`)
    }

    if (frRes.status === "fulfilled") {
      fundingMap = new Map<string, number>()
      for (const f of frRes.value.data.funding_rates ?? []) {
        if (f.exchange === "lighter") {
          fundingMap.set(normalizeSymbol(f.symbol), num(f.rate))
        }
      }
      lighterFundingCache.set(venue, { at: Date.now(), map: fundingMap })
    }

    if (obRes.status === "fulfilled") {
      for (const [sym, m] of markMap.entries()) {
        if (m.market_type !== "perp") continue
        const mark = num(m.mark_price, num(m.last_trade_price))
        if (mark <= 0) continue
        marketLegs.push({
          venue,
          venueLabel,
          symbol: sym,
          markPrice: mark,
          oraclePrice: num(m.index_price, mark),
          fundingRate8h: fundingMap.get(sym) ?? 0,
          volume24h: num(m.daily_quote_token_volume),
        })
      }
      lighterMarketsCache.set(venue, { at: Date.now(), markMap, marketLegs: [...marketLegs] })
    } else if (cachedMarkets && nowStart - cachedMarkets.at < 120_000) {
      marketLegs.push(...cachedMarkets.marketLegs)
    }
  }

  const subaccountTasks: Array<{ cfg: AccountConfig; raw: LighterAccountRaw; hiddenEmpty?: boolean }> = []

  acctResults.forEach((res, idx) => {
    const cfg = configs[idx]
    const fbKey = `${venue}:${cfg.address.toLowerCase()}`
    if (res.status !== "fulfilled") {
      const fb = lighterAccountFallback.get(fbKey)
      if (fb && nowStart - fb.at < 180_000) {
        accounts.push(
          ...fb.accounts.map((a) => ({
            ...a,
            configId: cfg.id,
            label: a.id.includes("-") && a.label.includes("#") ? `${cfg.label} #${a.label.split("#").pop()}` : cfg.label,
          }))
        )
        positions.push(...fb.positions.map((p) => ({ ...p, accountLabel: cfg.label })))
        subaccountTasks.push(...fb.subaccountTasks.map((s) => ({ ...s, cfg })))
        if (nowStart - fb.at > 20_000) {
          errors.push(`${cfg.shortAddress}: ${res.reason?.message ?? "stale"}`)
        }
      } else {
        errors.push(`${cfg.shortAddress}: ${res.reason?.message ?? "error"}`)
      }
      return
    }
    const list = res.value.data.accounts ?? []
    const cfgAccounts: AccountSummary[] = []
    const cfgPositions: PositionRow[] = []
    const cfgSubTasks: Array<{ cfg: AccountConfig; raw: LighterAccountRaw; hiddenEmpty?: boolean }> = []

    list.forEach((raw, subIdx) => {
      const col = num(raw.collateral)
      const activePos = (raw.positions ?? []).filter((p) => Math.abs(num(p.position)) > 0)
      const isHiddenEmpty = subIdx > 0 && col < 0.01 && activePos.length === 0
      cfgSubTasks.push({ cfg, raw, hiddenEmpty: isHiddenEmpty })
      if (isHiddenEmpty) return

      const unrealized = activePos.reduce((acc, p) => acc + num(p.unrealized_pnl), 0)
      const realized = activePos.reduce((acc, p) => acc + num(p.realized_pnl), 0)
      const equity = num(raw.total_asset_value, col + unrealized)
      const avail = num(raw.available_balance)
      const labelSuffix = subIdx > 0 ? ` #${subIdx + 1}` : ""

      cfgAccounts.push({
        id: `${cfg.id}-${raw.index}`,
        configId: cfg.id,
        venue,
        venueLabel,
        address: cfg.address,
        shortAddress: cfg.shortAddress,
        label: `${cfg.label}${labelSuffix}`,
        accountIndex: raw.index,
        equity,
        collateral: col,
        availableBalance: avail,
        marginUsed: Math.max(0, equity - avail),
        unrealizedPnl: unrealized,
        realizedPnl: realized,
        netDeposits: null,
        openPositionsCount: activePos.length,
        openOrdersCount: raw.pending_order_count ?? 0,
        color: cfg.color,
      })

      for (const p of activePos) {
        const size = Math.abs(num(p.position))
        const entry = num(p.avg_entry_price)
        const notional = Math.abs(num(p.position_value))
        const sym = normalizeSymbol(p.symbol)
        const ob = markMap.get(sym)
        const mark = ob ? num(ob.mark_price, size > 0 ? notional / size : entry) : size > 0 ? notional / size : entry
        const imf = num(p.initial_margin_fraction)
        const uPnl = num(p.unrealized_pnl)
        const marginBasis = imf > 0 ? notional * (imf / 100) : notional
        cfgPositions.push({
          id: `${venue}-${raw.index}-${p.market_id}`,
          venue,
          venueLabel,
          address: cfg.address,
          accountLabel: `${cfg.label}${labelSuffix}`,
          symbol: sym,
          side: p.sign >= 0 ? "LONG" : "SHORT",
          size,
          entryPrice: entry,
          markPrice: mark,
          notionalValue: notional,
          unrealizedPnl: uPnl,
          unrealizedPnlPct: marginBasis > 0 ? (uPnl / marginBasis) * 100 : 0,
          realizedPnl: num(p.realized_pnl),
          liquidationPrice: num(p.liquidation_price) > 0 ? num(p.liquidation_price) : null,
          fundingPaid: num(p.total_funding_paid_out),
          fundingRate8h: fundingMap.get(sym) ?? 0,
          leverage: imf > 0 ? Math.round((100 / imf) * 10) / 10 : null,
          marginMode: p.margin_mode === 1 ? "ISOLATED" : "CROSS",
        })
      }
    })

    if (cfgAccounts.length > 0) {
      lighterAccountFallback.set(fbKey, {
        at: Date.now(),
        accounts: cfgAccounts.map((a) => ({ ...a })),
        positions: cfgPositions.map((p) => ({ ...p })),
        subaccountTasks: cfgSubTasks,
      })
    }
    accounts.push(...cfgAccounts)
    positions.push(...cfgPositions)
    subaccountTasks.push(...cfgSubTasks)
  })

  const now = Date.now()
  const since90d = now - 90 * 86400 * 1000
  const hour7dAgo = now - 172 * 3600 * 1000
  const useFastCache = fast && lighterPnlCache.has(venueCacheKey)

  async function fetchLighterTrades(cfg: AccountConfig, accountIndex: number, maxPages: number, limit: number) {
    let cursor = ""
    let pages = 0
    while (pages < maxPages) {
      const qs = new URLSearchParams({
        account_index: String(accountIndex),
        sort_by: "timestamp",
        sort_dir: "desc",
        limit: String(limit),
      })
      if (cursor) qs.set("cursor", cursor)
      const { data } = await fetchJson<{ trades?: LighterTradeRaw[]; next_cursor?: string }>(
        `${baseUrl}/api/v1/trades?${qs.toString()}`
      )
      const rows = data.trades ?? []
      pages++
      let oldestInPage = now
      for (const t of rows) {
        const tsMs = t.timestamp > 1e12 ? t.timestamp : t.timestamp * 1000
        if (tsMs < oldestInPage) oldestInPage = tsMs
        if (tsMs < since90d) continue
        const isBid = t.bid_account_id === accountIndex
        const side: "BUY" | "SELL" = isBid ? "BUY" : "SELL"
        const isMaker = (isBid && !t.is_maker_ask) || (!isBid && !!t.is_maker_ask)
        const closedRaw = isBid ? t.bid_account_pnl : t.ask_account_pnl
        const price = num(t.price)
        const size = num(t.size)
        trades.push({
          id: `${venue}-${accountIndex}-${t.trade_id_str ?? t.trade_id}`,
          venue,
          venueLabel,
          address: cfg.address,
          accountLabel: cfg.label,
          symbol: normalizeSymbol(t.market_symbol),
          marketKind: t.market_kind ?? "perps",
          side,
          size,
          price,
          notional: num(t.usd_amount, size * price),
          fee: 0,
          closedPnl: closedRaw !== undefined ? num(closedRaw) : null,
          role: isMaker ? "MAKER" : "TAKER",
          timestamp: tsMs,
          txHash: t.tx_hash,
        })
      }
      if (!data.next_cursor || rows.length < limit || oldestInPage < since90d) break
      cursor = data.next_cursor
    }
  }

  if (useFastCache) {
    const needRecentTrades =
      !lighterTradesCache.has(venueCacheKey) ||
      now - (lastLighterTradesFetchAt.get(venueCacheKey) ?? 0) >= 4_000
    for (const { cfg, raw, hiddenEmpty } of subaccountTasks) {
      if (hiddenEmpty) continue
      const acct = accounts.find((a) => a.configId === cfg.id && a.accountIndex === raw.index)
      const cachedRealized = lighterRealizedCache.get(`${venue}-${cfg.address}-${raw.index}`)
      if (acct && cachedRealized !== undefined) {
        acct.realizedPnl = cachedRealized
      }
    }
    const activeTasks = subaccountTasks.filter((s) => !s.hiddenEmpty)
    if (needRecentTrades && activeTasks.length > 0) {
      await Promise.allSettled(
        activeTasks.map(({ cfg, raw }) => fetchLighterTrades(cfg, raw.index, 1, 25))
      )
      lastLighterTradesFetchAt.set(venueCacheKey, Date.now())
    }
    const cachedPnl = lighterPnlCache.get(venueCacheKey)
    if (cachedPnl) {
      perAccountDailyMaps = cachedPnl.daily
      perAccountHourlyMaps = cachedPnl.hourly
    }
    const prevTrades = lighterTradesCache.get(venueCacheKey)
    if (prevTrades) {
      trades = mergeTradesById(trades, prevTrades)
    }
    if (needRecentTrades && trades.length > 0) {
      lighterTradesCache.set(venueCacheKey, trades)
    }
  } else {
    const latestPnlBySub = new Map<string, number>()

    await Promise.allSettled(
      subaccountTasks.flatMap(({ cfg, raw, hiddenEmpty }) => {
        const acctDailyMap = new Map<string, { ts: number; rawTs: number; pnl: number; equity: number; volume: number }>()
        const acctHourlyMap = new Map<string, { ts: number; rawTs: number; pnl: number; equity: number; volume: number }>()
        perAccountDailyMaps.push(acctDailyMap)
        perAccountHourlyMaps.push(acctHourlyMap)

        const tasks: Array<Promise<unknown>> = [
          fetchJson<{ pnl?: LighterPnlRaw[] }>(
            `${baseUrl}/api/v1/pnl?by=index&value=${raw.index}&resolution=1d&start_timestamp=0&end_timestamp=${now}&count_back=2000`
          ).then(({ data }) => {
            for (const pt of data.pnl ?? []) {
              const tsMs = pt.timestamp > 1e12 ? pt.timestamp : pt.timestamp * 1000
              const effectiveTs = tsMs % 86_400_000 === 0 ? tsMs - 1 : tsMs
              const dayKey = new Date(effectiveTs).toISOString().slice(0, 10)
              const pnlVal = num(pt.trade_pnl) + num(pt.trade_spot_pnl) + num(pt.pool_pnl)
              const eqVal = Math.max(0, num(pt.inflow) - num(pt.outflow) + num(pt.trade_pnl) + num(pt.pool_pnl))
              const prev = acctDailyMap.get(dayKey)
              if (!prev || tsMs >= prev.rawTs) {
                acctDailyMap.set(dayKey, {
                  ts: new Date(dayKey + "T00:00:00Z").getTime(),
                  rawTs: tsMs,
                  pnl: pnlVal,
                  equity: eqVal,
                  volume: num(pt.volume),
                })
              }
            }
            const latest = Array.from(acctDailyMap.values()).sort((a, b) => a.ts - b.ts).at(-1)
            if (latest) {
              latestPnlBySub.set(`${cfg.id}:${raw.index}`, latest.pnl)
            }
          }),
          fetchJson<{ pnl?: LighterPnlRaw[] }>(
            `${baseUrl}/api/v1/pnl?by=index&value=${raw.index}&resolution=1h&start_timestamp=${hour7dAgo}&end_timestamp=${now}&count_back=172`
          ).then(({ data }) => {
            for (const pt of data.pnl ?? []) {
              const tsMs = pt.timestamp > 1e12 ? pt.timestamp : pt.timestamp * 1000
              const hourKey = new Date(tsMs).toISOString().slice(0, 13)
              const pnlVal = num(pt.trade_pnl) + num(pt.trade_spot_pnl) + num(pt.pool_pnl)
              const eqVal = Math.max(0, num(pt.inflow) - num(pt.outflow) + num(pt.trade_pnl) + num(pt.pool_pnl))
              const prev = acctHourlyMap.get(hourKey)
              if (!prev || tsMs >= prev.rawTs) {
                acctHourlyMap.set(hourKey, {
                  ts: new Date(hourKey + ":00:00Z").getTime(),
                  rawTs: tsMs,
                  pnl: pnlVal,
                  equity: eqVal,
                  volume: num(pt.volume),
                })
              }
            }
          }),
        ]
        if (!hiddenEmpty) {
          tasks.push(fetchLighterTrades(cfg, raw.index, 12, 100))
        }
        return tasks
      })
    )

    // Lighter /api/v1/pnl trade_pnl includes open unrealizedPnl; subtract acct.unrealizedPnl so Net PnL never double-counts uPnL
    for (const { cfg, raw, hiddenEmpty } of subaccountTasks) {
      if (hiddenEmpty) continue
      const subPnl = latestPnlBySub.get(`${cfg.id}:${raw.index}`)
      if (subPnl === undefined) continue
      const acct = accounts.find((a) => a.configId === cfg.id && a.accountIndex === raw.index)
      if (acct) acct.realizedPnl = subPnl - acct.unrealizedPnl
    }
    // Second pass: fold any closed/emptied subaccount realized PnL (0 open positions/uPnL) into the wallet's primary account
    for (const { cfg, raw, hiddenEmpty } of subaccountTasks) {
      if (!hiddenEmpty) continue
      const subPnl = latestPnlBySub.get(`${cfg.id}:${raw.index}`)
      if (subPnl === undefined) continue
      const primaryAcct = accounts.find((a) => a.configId === cfg.id)
      if (primaryAcct) primaryAcct.realizedPnl += subPnl
    }
    for (const acct of accounts) {
      if (acct.accountIndex !== undefined) {
        lighterRealizedCache.set(`${venue}-${acct.address}-${acct.accountIndex}`, acct.realizedPnl)
      }
    }

    if (perAccountDailyMaps.length > 0 || perAccountHourlyMaps.length > 0) {
      lighterPnlCache.set(venueCacheKey, { daily: perAccountDailyMaps, hourly: perAccountHourlyMaps })
    }
    if (trades.length > 0) {
      lighterTradesCache.set(venueCacheKey, trades)
      lastLighterTradesFetchAt.set(venueCacheKey, Date.now())
    }
  }

  const health: VenueHealth = {
    venue,
    label: venueLabel,
    status: errors.length === 0 ? "live" : accounts.length > 0 ? "degraded" : "error",
    latencyMs: Date.now() - started,
    accountCount: accounts.length,
    error: errors.length ? errors.join("; ") : undefined,
  }

  return { health, accounts, positions, trades, perAccountDailyMaps, perAccountHourlyMaps, marketLegs }
}

/* ------------------------------------------------------------------ TxFlow */

type TxFlowClearinghouse = {
  data?: {
    assetPositions?: Array<{
      position?: {
        coin?: string
        szi?: string
        entryPx?: string
        positionValue?: string
        unrealizedPnl?: string
        liquidationPx?: string | null
        marginUsed?: string
        leverage?: { value?: number } | number
      }
      coin?: string
      szi?: string
      entryPx?: string
      positionValue?: string
      unrealizedPnl?: string
      liquidationPx?: string | null
      leverage?: { value?: number } | number
    }>
    crossMarginSummary?: {
      accountValue?: string
      totalMarginUsed?: string
      totalNtlPos?: string
    }
    withdrawable?: string
  }
}

type TxFlowFill = {
  coin: string
  symbol?: string
  px: string
  sz: string
  side: string
  time: number
  dir?: string
  closedPnl?: string
  hash?: string
  fee?: string
  tid?: number
  tradeSide?: string
}

type TxFlowMeta = {
  data?: {
    universe?: Array<{
      name: string
      index: number
      haltTrading?: boolean
    }>
  }
}

type TxFlowAssetCtx = {
  data?: {
    coin?: string
    instrumentId?: number
    dayNtlVlm?: string
    oraclePx?: string
    markPx?: string
    nodeCtx?: {
      funding?: string
      oraclePx?: string
      markPx?: string
    }
  }
}

async function txflowPost<T>(body: Record<string, unknown>) {
  return fetchJson<T>("https://rpc.txflow.com/info", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-version": "2026-08-16",
    },
    body: JSON.stringify(body),
  })
}

async function fetchTxFlowVenue(configs: AccountConfig[], targetSymbols: Set<string>, fast = false) {
  const venue: VenueId = "txflow"
  const venueLabel = VENUE_META[venue].label
  const started = Date.now()

  const accounts: AccountSummary[] = []
  const positions: PositionRow[] = []
  const trades: TradeRow[] = []
  const perAccountDailyMaps: Array<Map<string, CachedMapEntry>> = []
  const perAccountHourlyMaps: Array<Map<string, CachedMapEntry>> = []
  const marketLegs: ArbitrageLeg[] = []
  const errors: string[] = []

  const now = Date.now()
  const fetchAssetCtxLegs = async (universe: Array<{ name: string; index: number; haltTrading?: boolean }>) => {
    const active = universe.filter((u) => !u.haltTrading)
    const prioritized = active
      .filter((u) => targetSymbols.has(normalizeSymbol(u.name)) || ["BTC-USDC", "ETH-USDC", "SOL-USDC", "ARB-USDC"].includes(u.name))
      .slice(0, 14)

    const ctxResults = await Promise.allSettled(
      prioritized.map((u) =>
        txflowPost<TxFlowAssetCtx>({ type: "activeAssetCtx", coin: String(u.index) }).then((r) => ({
          symbol: normalizeSymbol(u.name),
          ctx: r.data.data,
        }))
      )
    )
    const out: ArbitrageLeg[] = []
    for (const cr of ctxResults) {
      if (cr.status !== "fulfilled") continue
      const d = cr.value.ctx
      const mark = num(d?.nodeCtx?.markPx ?? d?.markPx)
      const oracle = num(d?.nodeCtx?.oraclePx ?? d?.oraclePx, mark)
      if (mark <= 0) continue
      const rawFunding = num(d?.nodeCtx?.funding)
      out.push({
        venue,
        venueLabel,
        symbol: cr.value.symbol,
        markPrice: mark,
        oraclePrice: oracle,
        fundingRate8h: rawFunding,
        volume24h: num(d?.dayNtlVlm),
      })
    }
    if (out.length > 0) {
      txflowCtxCache = { at: Date.now(), legs: out }
      return out
    }
    return txflowCtxCache?.legs ?? []
  }

  const hasFreshCtx = fast && txflowCtxCache && now - txflowCtxCache.at < 10_000
  const hasFreshMeta = fast && txflowMetaCache && now - txflowMetaCache.at < 300_000
  const metaCtxPromise: Promise<ArbitrageLeg[]> =
    hasFreshCtx && txflowCtxCache
      ? Promise.resolve(txflowCtxCache.legs)
      : hasFreshMeta && txflowMetaCache
        ? fetchAssetCtxLegs(txflowMetaCache.universe)
        : txflowPost<TxFlowMeta>({ type: "perpMeta" })
            .then((r) => {
              const uni = r.data.data?.universe ?? []
              txflowMetaCache = { at: Date.now(), universe: uni }
              return fetchAssetCtxLegs(uni)
            })
            .catch(() => txflowCtxCache?.legs ?? [])

  const [ctxLegs, ...acctBundles] = await Promise.all([
    metaCtxPromise,
    ...configs.map(async (cfg) => {
      const addrKey = cfg.address.toLowerCase()
      const cachedLedger = txflowLedgerCache.get(addrKey)
      const reuseLedger = fast && cachedLedger && now - cachedLedger.at < 60_000
      const [chRes, fillsRes, ledgerRes] = await Promise.allSettled([
        txflowPost<TxFlowClearinghouse>({ type: "clearinghouseState", user: cfg.address }),
        txflowPost<{ data?: { data?: TxFlowFill[] } | TxFlowFill[] }>({
          type: "userFills",
          user: cfg.address,
          limit: 500,
        }),
        reuseLedger && cachedLedger
          ? Promise.resolve({ cached: cachedLedger })
          : txflowPost<{
              data?:
                | { data?: Array<{ time?: number; delta?: { type?: string; usdc?: string; amount?: string } }> }
                | Array<{ time?: number; delta?: { type?: string; usdc?: string; amount?: string } }>
            }>({ type: "userNonFundingLedgerUpdates", user: cfg.address, startTime: 0 }),
      ])
      return { cfg, chRes, fillsRes, ledgerRes }
    }),
  ])

  const txFundingMap = new Map(ctxLegs.map((l) => [l.symbol, l.fundingRate8h]))
  const since90d = Date.now() - 90 * 86400 * 1000

  for (const { cfg, chRes, fillsRes, ledgerRes } of acctBundles) {
    let fillsList: TxFlowFill[] = []
    if (fillsRes.status === "fulfilled") {
      const raw = fillsRes.value.data.data
      fillsList = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : []
      for (const f of fillsList) {
        if (f.time < since90d) continue
        const price = num(f.px)
        const size = num(f.sz)
        trades.push({
          id: `txflow-${f.tid ?? `${f.time}-${f.coin}`}`,
          venue,
          venueLabel,
          address: cfg.address,
          accountLabel: cfg.label,
          symbol: normalizeSymbol(f.symbol ?? f.coin),
          marketKind: "perps",
          side: f.side === "B" || f.dir?.toLowerCase() === "buy" ? "BUY" : "SELL",
          size,
          price,
          notional: size * price,
          fee: num(f.fee),
          closedPnl: f.closedPnl !== undefined ? num(f.closedPnl) : null,
          role: f.tradeSide?.toUpperCase() === "MAKER" ? "MAKER" : "TAKER",
          timestamp: f.time,
          txHash: f.hash,
        })
      }
    }

    const addrKey = cfg.address.toLowerCase()
    const prevCachedLedger = txflowLedgerCache.get(addrKey)
    let netDep: number | null = prevCachedLedger?.netDeposits ?? null
    let firstLedgerTs: number | null = prevCachedLedger?.firstLedgerTs ?? null
    if (ledgerRes.status === "fulfilled") {
      const val = ledgerRes.value
      if ("cached" in val) {
        netDep = val.cached.netDeposits
        firstLedgerTs = val.cached.firstLedgerTs
      } else {
        const rawLedger = val.data?.data
        const updates = Array.isArray(rawLedger) ? rawLedger : Array.isArray(rawLedger?.data) ? rawLedger.data : []
        if (updates.length > 0) {
          let depSum = 0
          let minTs = Infinity
          for (const u of updates) {
            const typ = u.delta?.type
            const amt = num(u.delta?.usdc ?? u.delta?.amount)
            if (typ === "deposit") depSum += amt
            else if (typ === "withdraw") depSum -= amt
            if (typeof u.time === "number" && u.time > 0 && u.time < minTs) {
              minTs = u.time
            }
          }
          netDep = depSum
          firstLedgerTs = Number.isFinite(minTs) ? minTs : null
          txflowLedgerCache.set(addrKey, { at: Date.now(), netDeposits: depSum, firstLedgerTs })
        }
      }
    }

    const fillsRealized = fillsList.reduce((acc, f) => acc + num(f.closedPnl) - num(f.fee), 0)

    if (chRes.status === "fulfilled") {
      const d = chRes.value.data.data
      const equity = num(d?.crossMarginSummary?.accountValue)
      const marginUsed = num(d?.crossMarginSummary?.totalMarginUsed)
      const avail = num(d?.withdrawable, Math.max(0, equity - marginUsed))
      const rawPositions = d?.assetPositions ?? []

      let uPnlSum = 0
      const parsedPos: PositionRow[] = []
      for (const item of rawPositions) {
        const p = item.position ?? item
        const szi = num(p.szi)
        if (Math.abs(szi) === 0) continue
        const sym = normalizeSymbol(p.coin ?? "")
        const entry = num(p.entryPx)
        const notional = Math.abs(num(p.positionValue))
        const uPnl = num(p.unrealizedPnl)
        uPnlSum += uPnl
        const lev = typeof p.leverage === "number" ? p.leverage : p.leverage?.value ?? null
        const mark = Math.abs(szi) > 0 && notional > 0 ? notional / Math.abs(szi) : entry
        parsedPos.push({
          id: `txflow-${cfg.id}-${sym}`,
          venue,
          venueLabel,
          address: cfg.address,
          accountLabel: cfg.label,
          symbol: sym,
          side: szi >= 0 ? "LONG" : "SHORT",
          size: Math.abs(szi),
          entryPrice: entry,
          markPrice: mark,
          notionalValue: notional,
          unrealizedPnl: uPnl,
          unrealizedPnlPct: lev && notional > 0 ? (uPnl / (notional / lev)) * 100 : 0,
          realizedPnl: 0,
          liquidationPrice: p.liquidationPx ? num(p.liquidationPx) : null,
          fundingPaid: 0,
          fundingRate8h: txFundingMap.get(sym),
          leverage: lev,
          marginMode: "CROSS",
        })
      }
      positions.push(...parsedPos)

      const realizedSum = netDep !== null ? equity - netDep - uPnlSum : fillsRealized

      accounts.push({
        id: cfg.id,
        configId: cfg.id,
        venue,
        venueLabel,
        address: cfg.address,
        shortAddress: cfg.shortAddress,
        label: cfg.label,
        equity,
        collateral: equity,
        availableBalance: avail,
        marginUsed,
        unrealizedPnl: uPnlSum,
        realizedPnl: realizedSum,
        netDeposits: netDep,
        openPositionsCount: parsedPos.length,
        openOrdersCount: 0,
        color: cfg.color,
      })

      const dMap = new Map<string, CachedMapEntry>()
      const hMap = new Map<string, CachedMapEntry>()
      const sortedFills = [...fillsList].sort((a, b) => a.time - b.time)
      const fillsTotalPnl = sortedFills.reduce((acc, f) => acc + num(f.closedPnl) - num(f.fee), 0)
      const netPnlAcc = realizedSum + uPnlSum
      const hasTruncatedFills = sortedFills.length >= 500
      const realizedResidual = hasTruncatedFills ? 0 : realizedSum - fillsTotalPnl
      const residualPerFill = !hasTruncatedFills && sortedFills.length > 0 ? realizedResidual / sortedFills.length : 0
      const priorPnl = hasTruncatedFills ? realizedSum - fillsTotalPnl : 0
      const eqBase = equity - netPnlAcc
      let cumPnl = priorPnl

      if (sortedFills.length > 0) {
        const firstFillDayMs = new Date(new Date(sortedFills[0].time).toISOString().slice(0, 10) + "T00:00:00Z").getTime()
        const anchorBaseTs = firstLedgerTs ?? sortedFills[0].time
        const anchorStartMs = new Date(new Date(anchorBaseTs).toISOString().slice(0, 10) + "T00:00:00Z").getTime()
        if (anchorStartMs < firstFillDayMs) {
          const daysGap = Math.max(1, Math.round((firstFillDayMs - anchorStartMs) / 86_400_000))
          for (let step = 0; step < daysGap; step++) {
            const tMs = anchorStartMs + step * 86_400_000
            const dKey = new Date(tMs).toISOString().slice(0, 10)
            const interpPnl = hasTruncatedFills ? priorPnl * (step / daysGap) : 0
            dMap.set(dKey, {
              ts: tMs,
              rawTs: tMs,
              pnl: interpPnl,
              equity: Math.max(0, eqBase + interpPnl),
              volume: 0,
            })
          }
        } else {
          const startDay = new Date(anchorStartMs).toISOString().slice(0, 10)
          dMap.set(startDay, {
            ts: anchorStartMs,
            rawTs: anchorStartMs,
            pnl: priorPnl,
            equity: Math.max(0, eqBase + priorPnl),
            volume: 0,
          })
        }

        const weekAgo = now - 168 * 3600 * 1000
        let preWeekPnl = priorPnl
        for (const f of sortedFills) {
          const delta = num(f.closedPnl) - num(f.fee) + residualPerFill
          if (f.time < weekAgo) preWeekPnl += delta
        }
        const startHour = new Date(weekAgo).toISOString().slice(0, 13)
        hMap.set(startHour, {
          ts: new Date(startHour + ":00:00Z").getTime(),
          rawTs: weekAgo,
          pnl: preWeekPnl,
          equity: Math.max(0, eqBase + preWeekPnl),
          volume: 0,
        })

        for (const f of sortedFills) {
          cumPnl += num(f.closedPnl) - num(f.fee) + residualPerFill
          const vol = num(f.px) * num(f.sz)
          const dKey = new Date(f.time).toISOString().slice(0, 10)
          const prevD = dMap.get(dKey)
          dMap.set(dKey, {
            ts: new Date(dKey + "T00:00:00Z").getTime(),
            rawTs: f.time,
            pnl: cumPnl,
            equity: Math.max(0, eqBase + cumPnl),
            volume: (prevD?.volume ?? 0) + vol,
          })

          if (f.time >= weekAgo) {
            const hKey = new Date(f.time).toISOString().slice(0, 13)
            const prevH = hMap.get(hKey)
            hMap.set(hKey, {
              ts: new Date(hKey + ":00:00Z").getTime(),
              rawTs: f.time,
              pnl: cumPnl,
              equity: Math.max(0, eqBase + cumPnl),
              volume: (prevH?.volume ?? 0) + vol,
            })
          }
        }
      }

      const todayKey = new Date(now).toISOString().slice(0, 10)
      const prevTodayD = dMap.get(todayKey)
      dMap.set(todayKey, {
        ts: new Date(todayKey + "T00:00:00Z").getTime(),
        rawTs: now,
        pnl: netPnlAcc,
        equity: Math.max(0, equity),
        volume: prevTodayD?.volume ?? 0,
      })
      const curHourKey = new Date(now).toISOString().slice(0, 13)
      const prevCurH = hMap.get(curHourKey)
      hMap.set(curHourKey, {
        ts: new Date(curHourKey + ":00:00Z").getTime(),
        rawTs: now,
        pnl: netPnlAcc,
        equity: Math.max(0, equity),
        volume: prevCurH?.volume ?? 0,
      })

      perAccountDailyMaps.push(dMap)
      perAccountHourlyMaps.push(hMap)
    } else {
      errors.push(`${cfg.shortAddress}: ${chRes.reason?.message ?? "error"}`)
    }
  }

  // Market legs already fetched in parallel above when cached or after perpMeta
  for (const leg of ctxLegs) {
    marketLegs.push(leg)
  }

  const health: VenueHealth = {
    venue,
    label: venueLabel,
    status: errors.length === 0 ? "live" : accounts.length > 0 ? "degraded" : "error",
    latencyMs: Date.now() - started,
    accountCount: accounts.length,
    error: errors.length ? errors.join("; ") : undefined,
  }

  return { health, accounts, positions, trades, perAccountDailyMaps, perAccountHourlyMaps, marketLegs }
}

/* ------------------------------------------------------------------ Arcus */

type ArcusAccountRaw = {
  accountIndex?: number
  address: string
  equity?: string
  freeCollateral?: string
  netDeposits?: string
  positions?: Record<string, ArcusPositionRaw> | ArcusPositionRaw[]
}

type ArcusPositionRaw = {
  marketId?: number
  marketDisplayName?: string
  symbol?: string
  side?: string
  size?: string
  entryPrice?: string
  markPrice?: string
  unrealizedPnl?: string
  realizedPnl?: string
  liquidationPrice?: string
  leverage?: string | number
  marginMode?: string
}

type ArcusFillRaw = {
  tradeId?: string
  orderId?: string
  address?: string
  marketDisplayName?: string
  side?: string
  size?: string
  price?: string
  fee?: string
  closedPnl?: string
  role?: string
  createdAt: number
}

type ArcusPortfolioRaw = {
  data?: Array<
    [
      string,
      {
        resolution?: string
        accountEquityHistory?: Array<[number, string]>
        pnlHistory?: Array<[number, string]>
      }
    ]
  >
}

type ArcusMarketRaw = {
  marketDisplayName: string
  baseAsset: string
  status: string
  markPrice?: string
  oraclePrice?: string
  lastTradePrice?: string
  fundingRate?: string
  volume24hNotional?: string
}

async function fetchArcusVenue(configs: AccountConfig[], fast = false) {
  const venue: VenueId = "arcus"
  const venueLabel = VENUE_META[venue].label
  const venueCacheKey = `${venue}:${configs.map((c) => c.address.toLowerCase()).sort().join(",")}`
  const started = Date.now()

  const accounts: AccountSummary[] = []
  const positions: PositionRow[] = []
  let trades: TradeRow[] = []
  let perAccountDailyMaps: Array<Map<string, CachedMapEntry>> = []
  let perAccountHourlyMaps: Array<Map<string, CachedMapEntry>> = []
  const marketLegs: ArbitrageLeg[] = []
  const errors: string[] = []

  const useCachedPort = fast && arcusPnlCache.has(venueCacheKey)
  const since90d = Date.now() - 90 * 86400 * 1000

  const [mktRes, ...acctBundles] = await Promise.all([
    fetchJson<{ markets?: ArcusMarketRaw[] }>("https://api.arcus.xyz/v1/markets").then(
      (r) => ({ ok: true as const, data: r.data }),
      (e) => ({ ok: false as const, err: e })
    ),
    ...configs.map(async (cfg) => {
      const [accRes, fillsRes, portRes] = await Promise.all([
        fetchJson<ArcusAccountRaw>(`https://api.arcus.xyz/v1/account?address=${cfg.address}`).then(
          (v) => ({ status: "fulfilled" as const, value: v }),
          (r) => ({ status: "rejected" as const, reason: r })
        ),
        fetchJson<{ fills?: ArcusFillRaw[] }>(
          useCachedPort
            ? `https://api.arcus.xyz/v1/fills?address=${cfg.address}&limit=25`
            : `https://api.arcus.xyz/v1/fills?address=${cfg.address}&from=${since90d * 1000}&limit=200`
        ).then(
          (v) => ({ status: "fulfilled" as const, value: v }),
          (r) => ({ status: "rejected" as const, reason: r })
        ),
        useCachedPort
          ? Promise.resolve({ status: "skipped" as const })
          : fetchJson<ArcusPortfolioRaw>(`https://api.arcus.xyz/v1/portfolio?address=${cfg.address}`).then(
              (v) => ({ status: "fulfilled" as const, value: v }),
              (r) => ({ status: "rejected" as const, reason: r })
            ),
      ])
      return { cfg, accRes, fillsRes, portRes }
    }),
  ])

  if (mktRes.ok) {
    for (const m of mktRes.data.markets ?? []) {
      if (m.status !== "ONLINE") continue
      const mark = num(m.markPrice, num(m.lastTradePrice))
      if (mark <= 0) continue
      marketLegs.push({
        venue,
        venueLabel,
        symbol: normalizeSymbol(m.baseAsset || m.marketDisplayName),
        markPrice: mark,
        oraclePrice: num(m.oraclePrice, mark),
        fundingRate8h: num(m.fundingRate) * 8,
        volume24h: num(m.volume24hNotional),
      })
    }
  } else {
    errors.push(`Markets: ${mktRes.err?.message ?? "error"}`)
  }
  const arcFundingMap = new Map(marketLegs.map((l) => [l.symbol, l.fundingRate8h]))

  for (const { cfg, accRes, fillsRes, portRes } of acctBundles) {
    let fillsList: ArcusFillRaw[] = []
    if (fillsRes.status === "fulfilled") {
      fillsList = fillsRes.value.data.fills ?? []
      for (const f of fillsList) {
        const price = num(f.price)
        const size = num(f.size)
        const tsMs = f.createdAt > 1e14 ? Math.floor(f.createdAt / 1000) : f.createdAt
        trades.push({
          id: `arcus-${f.tradeId ?? tsMs}`,
          venue,
          venueLabel,
          address: cfg.address,
          accountLabel: cfg.label,
          symbol: normalizeSymbol(f.marketDisplayName ?? "UNKNOWN"),
          marketKind: "perps",
          side: f.side?.toUpperCase() === "BUY" ? "BUY" : "SELL",
          size,
          price,
          notional: size * price,
          fee: num(f.fee),
          closedPnl: f.closedPnl !== undefined ? num(f.closedPnl) : null,
          role: f.role?.toUpperCase() === "MAKER" ? "MAKER" : "TAKER",
          timestamp: tsMs,
        })
      }
    }

    if (portRes.status === "fulfilled") {
      const seriesMap = new Map(portRes.value.data.data ?? [])
      const acctDailyMap = new Map<string, CachedMapEntry>()
      const acctHourlyMap = new Map<string, CachedMapEntry>()

      const totalAll = seriesMap.get("totalAll")
      if (totalAll?.accountEquityHistory) {
        const pnlLookup = new Map<number, number>(
          (totalAll.pnlHistory ?? []).map(([ts, v]) => [ts, num(v)])
        )
        for (const [tsRaw, eqStr] of totalAll.accountEquityHistory) {
          const tsMs = tsRaw > 1e14 ? Math.floor(tsRaw / 1000) : tsRaw
          const dayKey = new Date(tsMs).toISOString().slice(0, 10)
          const prev = acctDailyMap.get(dayKey)
          if (!prev || tsMs >= prev.rawTs) {
            acctDailyMap.set(dayKey, {
              ts: new Date(dayKey + "T00:00:00Z").getTime(),
              rawTs: tsMs,
              equity: num(eqStr),
              pnl: pnlLookup.get(tsRaw) ?? 0,
            })
          }
        }
      }
      for (const bucketKey of ["totalWeek", "totalDay"] as const) {
        const bucket = seriesMap.get(bucketKey)
        if (!bucket?.accountEquityHistory) continue
        const pnlLookup = new Map<number, number>(
          (bucket.pnlHistory ?? []).map(([ts, v]) => [ts, num(v)])
        )
        for (const [tsRaw, eqStr] of bucket.accountEquityHistory) {
          const tsMs = tsRaw > 1e14 ? Math.floor(tsRaw / 1000) : tsRaw
          const hourKey = new Date(tsMs).toISOString().slice(0, 13)
          const prev = acctHourlyMap.get(hourKey)
          if (!prev || tsMs >= prev.rawTs) {
            acctHourlyMap.set(hourKey, {
              ts: new Date(hourKey + ":00:00Z").getTime(),
              rawTs: tsMs,
              equity: num(eqStr),
              pnl: pnlLookup.get(tsRaw) ?? 0,
            })
          }
        }
      }

      if (acctDailyMap.size > 0) perAccountDailyMaps.push(acctDailyMap)
      if (acctHourlyMap.size > 0) perAccountHourlyMaps.push(acctHourlyMap)
    }

    if (accRes.status === "fulfilled") {
      const a = accRes.value.data
      const eq = num(a.equity)
      const freeCol = num(a.freeCollateral)
      const netDep = a.netDeposits !== undefined ? num(a.netDeposits) : null
      const posObj = a.positions ?? {}
      const rawPos = Array.isArray(posObj) ? posObj : Object.values(posObj)

      let uPnlSum = 0
      const parsedPos: PositionRow[] = []
      for (const p of rawPos) {
        const size = Math.abs(num(p.size))
        if (size === 0) continue
        const entry = num(p.entryPrice)
        const mark = num(p.markPrice, entry)
        const notional = size * mark
        const uPnl = num(p.unrealizedPnl)
        uPnlSum += uPnl
        const sym = normalizeSymbol(p.marketDisplayName ?? p.symbol ?? "PERP")
        parsedPos.push({
          id: `arcus-${cfg.id}-${sym}`,
          venue,
          venueLabel,
          address: cfg.address,
          accountLabel: cfg.label,
          symbol: sym,
          side: p.side?.toUpperCase() === "SHORT" || num(p.size) < 0 ? "SHORT" : "LONG",
          size,
          entryPrice: entry,
          markPrice: mark,
          notionalValue: notional,
          unrealizedPnl: uPnl,
          unrealizedPnlPct: notional > 0 ? (uPnl / notional) * 100 : 0,
          realizedPnl: num(p.realizedPnl),
          liquidationPrice: num(p.liquidationPrice) > 0 ? num(p.liquidationPrice) : null,
          fundingPaid: 0,
          fundingRate8h: arcFundingMap.get(sym),
          leverage: p.leverage ? num(p.leverage) : null,
          marginMode: p.marginMode?.toUpperCase() === "ISOLATED" ? "ISOLATED" : "CROSS",
        })
      }
      positions.push(...parsedPos)

      const realized = netDep !== null ? eq - netDep - uPnlSum : fillsList.reduce((s, f) => s + num(f.closedPnl) - num(f.fee), 0)

      accounts.push({
        id: cfg.id,
        configId: cfg.id,
        venue,
        venueLabel,
        address: cfg.address,
        shortAddress: cfg.shortAddress,
        label: cfg.label,
        accountIndex: a.accountIndex,
        equity: eq,
        collateral: eq,
        availableBalance: freeCol,
        marginUsed: Math.max(0, eq - freeCol),
        unrealizedPnl: uPnlSum,
        realizedPnl: realized,
        netDeposits: netDep,
        openPositionsCount: parsedPos.length,
        openOrdersCount: 0,
        color: cfg.color,
      })

      const netPnlAcc = realized + uPnlSum
      const dMap = perAccountDailyMaps.at(-1)
      if (dMap && dMap.size > 0) {
        const sortedDaily = Array.from(dMap.values()).sort((x, y) => x.ts - y.ts)
        const latestDaily = sortedDaily.at(-1)
        if (latestDaily) {
          const pnlOff = netPnlAcc - latestDaily.pnl
          const eqOff = eq - latestDaily.equity
          for (const v of dMap.values()) {
            v.pnl += pnlOff
            v.equity = Math.max(0, v.equity + eqOff)
          }
          const earliestDaily = sortedDaily[0]
          if (earliestDaily && Math.abs(earliestDaily.pnl) > 0.01) {
            const preTs = earliestDaily.ts - 86_400_000
            const preKey = new Date(preTs).toISOString().slice(0, 10)
            if (!dMap.has(preKey)) {
              dMap.set(preKey, {
                ts: preTs,
                rawTs: preTs,
                pnl: 0,
                equity: Math.max(0, netDep ?? earliestDaily.equity - earliestDaily.pnl),
                volume: 0,
              })
            }
          }
        }
      }
      const hMap = perAccountHourlyMaps.at(-1)
      if (hMap && hMap.size > 0) {
        const latestHourly = Array.from(hMap.values()).sort((x, y) => x.ts - y.ts).at(-1)
        if (latestHourly) {
          const pnlOff = netPnlAcc - latestHourly.pnl
          const eqOff = eq - latestHourly.equity
          for (const v of hMap.values()) {
            v.pnl += pnlOff
            v.equity = Math.max(0, v.equity + eqOff)
          }
        }
      }
    } else {
      errors.push(`${cfg.shortAddress}: ${accRes.reason?.message ?? "error"}`)
    }
  }

  if (useCachedPort) {
    const cachedPnl = arcusPnlCache.get(venueCacheKey)
    if (cachedPnl) {
      perAccountDailyMaps = cachedPnl.daily
      perAccountHourlyMaps = cachedPnl.hourly
    }
    const prevTrades = arcusTradesCache.get(venueCacheKey)
    if (prevTrades) {
      trades = mergeTradesById(trades, prevTrades)
    }
  } else {
    if (perAccountDailyMaps.length > 0 || perAccountHourlyMaps.length > 0) {
      arcusPnlCache.set(venueCacheKey, { daily: perAccountDailyMaps, hourly: perAccountHourlyMaps })
    }
    if (trades.length > 0) {
      arcusTradesCache.set(venueCacheKey, trades)
    }
  }

  const health: VenueHealth = {
    venue,
    label: venueLabel,
    status: errors.length === 0 ? "live" : accounts.length > 0 ? "degraded" : "error",
    latencyMs: Date.now() - started,
    accountCount: accounts.length,
    error: errors.length ? errors.join("; ") : undefined,
  }

  return { health, accounts, positions, trades, perAccountDailyMaps, perAccountHourlyMaps, marketLegs }
}

/* --------------------------------------------------------------- Trade[XYZ] */

type HyperliquidClearinghouse = {
  assetPositions?: Array<{
    type?: string
    position?: {
      coin?: string
      szi?: string
      entryPx?: string
      positionValue?: string
      unrealizedPnl?: string
      liquidationPx?: string | null
      marginUsed?: string
      leverage?: { type?: string; value?: number } | number
      cumFunding?: { allTime?: string; sinceOpen?: string }
    }
    coin?: string
    szi?: string
    entryPx?: string
    positionValue?: string
    unrealizedPnl?: string
    liquidationPx?: string | null
    leverage?: { type?: string; value?: number } | number
    cumFunding?: { allTime?: string; sinceOpen?: string }
  }>
  marginSummary?: {
    accountValue?: string
    totalMarginUsed?: string
    totalNtlPos?: string
  }
  crossMarginSummary?: {
    accountValue?: string
    totalMarginUsed?: string
    totalNtlPos?: string
  }
  withdrawable?: string
}

type HyperliquidFill = {
  coin: string
  px: string
  sz: string
  side: string
  time: number
  dir?: string
  closedPnl?: string
  hash?: string
  fee?: string
  tid?: number
  crossed?: boolean
}

type HyperliquidMetaAndCtxs = [
  {
    universe?: Array<{
      name?: string
      szDecimals?: number
      maxLeverage?: number
      isDelisted?: boolean
    }>
  },
  Array<{
    funding?: string
    openInterest?: string
    prevDayPx?: string
    dayNtlVlm?: string
    oraclePx?: string
    markPx?: string
    midPx?: string
  }>,
]

let tradexyzBackoffUntil = 0

async function hyperliquidInfoPost<T>(body: Record<string, unknown>) {
  const started = Date.now()
  const res = await fetch("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (res.status === 429) {
    tradexyzBackoffUntil = Date.now() + 20_000
    throw new Error("HTTP 429")
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`)
  }
  const data = (await res.json()) as T
  return { data, latencyMs: Date.now() - started }
}

async function fetchTradeXyzVenue(configs: AccountConfig[], fast = false) {
  const venue: VenueId = "tradexyz"
  const venueLabel = VENUE_META[venue].label
  const started = Date.now()

  const accounts: AccountSummary[] = []
  const positions: PositionRow[] = []
  const trades: TradeRow[] = []
  const perAccountDailyMaps: Array<Map<string, { ts: number; rawTs: number; pnl: number; equity: number; volume: number }>> = []
  const perAccountHourlyMaps: Array<Map<string, { ts: number; rawTs: number; pnl: number; equity: number; volume: number }>> = []
  const marketLegs: ArbitrageLeg[] = []
  const errors: string[] = []

  const now = Date.now()
  const ctxTtl = fast ? 30_000 : 15_000
  const hasFreshCtx =
    tradexyzCtxCache && (now - tradexyzCtxCache.at < ctxTtl || now < tradexyzBackoffUntil)

  const metaCtxPromise: Promise<{ legs: ArbitrageLeg[]; error?: string }> =
    hasFreshCtx && tradexyzCtxCache
      ? Promise.resolve({ legs: tradexyzCtxCache.legs })
      : hyperliquidInfoPost<HyperliquidMetaAndCtxs>({ type: "metaAndAssetCtxs", dex: "xyz" })
          .then((r) => {
            const universe = Array.isArray(r.data?.[0]?.universe) ? r.data[0].universe : []
            const ctxs = Array.isArray(r.data?.[1]) ? r.data[1] : []
            const out: ArbitrageLeg[] = []
            for (let i = 0; i < universe.length; i++) {
              const u = universe[i]
              const c = ctxs[i]
              if (!u?.name || u.isDelisted || !c) continue
              if (!u.name.toLowerCase().startsWith("xyz:")) continue
              const mark = num(c.markPx, num(c.midPx))
              if (mark <= 0) continue
              out.push({
                venue,
                venueLabel,
                symbol: normalizeSymbol(u.name),
                markPrice: mark,
                oraclePrice: num(c.oraclePx, mark),
                fundingRate8h: num(c.funding) * 8,
                volume24h: num(c.dayNtlVlm),
              })
            }
            if (out.length > 0) {
              tradexyzCtxCache = { at: Date.now(), legs: out }
              return { legs: out }
            }
            return { legs: tradexyzCtxCache?.legs ?? [] }
          })
          .catch((e) => ({
            legs: tradexyzCtxCache?.legs ?? [],
            error: tradexyzCtxCache ? undefined : e instanceof Error ? e.message : "Trade[XYZ] market fetch failed",
          }))

  const [ctxRes, ...acctBundles] = await Promise.all([
    metaCtxPromise,
    ...configs.map(async (cfg) => {
      const [chRes, fillsRes] = await Promise.allSettled([
        hyperliquidInfoPost<HyperliquidClearinghouse>({ type: "clearinghouseState", user: cfg.address, dex: "xyz" }),
        hyperliquidInfoPost<HyperliquidFill[]>({ type: "userFills", user: cfg.address }),
      ])
      return { cfg, chRes, fillsRes }
    }),
  ])

  if (ctxRes.error) {
    errors.push(ctxRes.error)
  }
  for (const leg of ctxRes.legs) {
    marketLegs.push(leg)
  }
  const xyzFundingMap = new Map(marketLegs.map((l) => [l.symbol, l.fundingRate8h]))

  const since90d = Date.now() - 90 * 86400 * 1000

  for (const { cfg, chRes, fillsRes } of acctBundles) {
    let fillsList: HyperliquidFill[] = []
    if (fillsRes.status === "fulfilled") {
      const raw = fillsRes.value.data
      fillsList = (Array.isArray(raw) ? raw : []).filter((f) => String(f.coin ?? "").toLowerCase().startsWith("xyz:"))
      for (const f of fillsList) {
        if (f.time < since90d) continue
        const price = num(f.px)
        const size = num(f.sz)
        trades.push({
          id: `tradexyz-${f.tid ?? `${f.time}-${f.coin}-${f.px}-${f.sz}`}`,
          venue,
          venueLabel,
          address: cfg.address,
          accountLabel: cfg.label,
          symbol: normalizeSymbol(f.coin),
          marketKind: "perps",
          side: f.side === "B" ? "BUY" : "SELL",
          size,
          price,
          notional: size * price,
          fee: num(f.fee),
          closedPnl: f.closedPnl !== undefined ? num(f.closedPnl) : null,
          role: f.crossed ? "TAKER" : "MAKER",
          timestamp: f.time,
          txHash: f.hash,
        })
      }
    }

    const realizedSum = fillsList.reduce((acc, f) => acc + num(f.closedPnl) - num(f.fee), 0)

    if (chRes.status === "fulfilled") {
      const d = chRes.value.data
      const equity = num(d?.marginSummary?.accountValue ?? d?.crossMarginSummary?.accountValue)
      const marginUsed = num(d?.marginSummary?.totalMarginUsed ?? d?.crossMarginSummary?.totalMarginUsed)
      const avail = num(d?.withdrawable, Math.max(0, equity - marginUsed))
      const rawPositions = d?.assetPositions ?? []

      let uPnlSum = 0
      const parsedPos: PositionRow[] = []
      for (const item of rawPositions) {
        const p = item.position ?? item
        const szi = num(p.szi)
        if (Math.abs(szi) === 0) continue
        const sym = normalizeSymbol(p.coin ?? "")
        const entry = num(p.entryPx)
        const notional = Math.abs(num(p.positionValue))
        const uPnl = num(p.unrealizedPnl)
        uPnlSum += uPnl
        const lev = typeof p.leverage === "number" ? p.leverage : p.leverage?.value ?? null
        const marginMode =
          typeof p.leverage === "object" && p.leverage?.type?.toLowerCase() === "isolated" ? "ISOLATED" : "CROSS"
        const mark = Math.abs(szi) > 0 && notional > 0 ? notional / Math.abs(szi) : entry
        parsedPos.push({
          id: `tradexyz-${cfg.id}-${sym}`,
          venue,
          venueLabel,
          address: cfg.address,
          accountLabel: cfg.label,
          symbol: sym,
          side: szi >= 0 ? "LONG" : "SHORT",
          size: Math.abs(szi),
          entryPrice: entry,
          markPrice: mark,
          notionalValue: notional,
          unrealizedPnl: uPnl,
          unrealizedPnlPct: lev && notional > 0 ? (uPnl / (notional / lev)) * 100 : 0,
          realizedPnl: 0,
          liquidationPrice: p.liquidationPx ? num(p.liquidationPx) : null,
          fundingPaid: p.cumFunding?.sinceOpen !== undefined ? num(p.cumFunding.sinceOpen) : 0,
          fundingRate8h: xyzFundingMap.get(sym),
          leverage: lev,
          marginMode,
        })
      }
      positions.push(...parsedPos)

      accounts.push({
        id: cfg.id,
        configId: cfg.id,
        venue,
        venueLabel,
        address: cfg.address,
        shortAddress: cfg.shortAddress,
        label: cfg.label,
        equity,
        collateral: equity,
        availableBalance: avail,
        marginUsed,
        unrealizedPnl: uPnlSum,
        realizedPnl: realizedSum,
        netDeposits: null,
        openPositionsCount: parsedPos.length,
        openOrdersCount: 0,
        color: cfg.color,
      })

      const dMap = new Map<string, { ts: number; rawTs: number; pnl: number; equity: number; volume: number }>()
      const hMap = new Map<string, { ts: number; rawTs: number; pnl: number; equity: number; volume: number }>()
      const sortedFills = [...fillsList].filter((f) => f.time >= since90d).sort((a, b) => a.time - b.time)
      const eqBase = equity - uPnlSum - realizedSum
      let cumPnl = 0

      if (sortedFills.length > 0) {
        const startDay = new Date(since90d).toISOString().slice(0, 10)
        dMap.set(startDay, {
          ts: new Date(startDay + "T00:00:00Z").getTime(),
          rawTs: since90d,
          pnl: 0,
          equity: Math.max(0, eqBase),
          volume: 0,
        })
        const weekAgo = now - 168 * 3600 * 1000
        let preWeekPnl = 0
        for (const f of sortedFills) {
          const delta = num(f.closedPnl) - num(f.fee)
          if (f.time < weekAgo) preWeekPnl += delta
        }
        const startHour = new Date(weekAgo).toISOString().slice(0, 13)
        hMap.set(startHour, {
          ts: new Date(startHour + ":00:00Z").getTime(),
          rawTs: weekAgo,
          pnl: preWeekPnl,
          equity: Math.max(0, eqBase + preWeekPnl),
          volume: 0,
        })

        for (const f of sortedFills) {
          cumPnl += num(f.closedPnl) - num(f.fee)
          const vol = num(f.px) * num(f.sz)
          const dKey = new Date(f.time).toISOString().slice(0, 10)
          const prevD = dMap.get(dKey)
          dMap.set(dKey, {
            ts: new Date(dKey + "T00:00:00Z").getTime(),
            rawTs: f.time,
            pnl: cumPnl,
            equity: Math.max(0, eqBase + cumPnl),
            volume: (prevD?.volume ?? 0) + vol,
          })

          if (f.time >= weekAgo) {
            const hKey = new Date(f.time).toISOString().slice(0, 13)
            const prevH = hMap.get(hKey)
            hMap.set(hKey, {
              ts: new Date(hKey + ":00:00Z").getTime(),
              rawTs: f.time,
              pnl: cumPnl,
              equity: Math.max(0, eqBase + cumPnl),
              volume: (prevH?.volume ?? 0) + vol,
            })
          }
        }
      }

      const todayKey = new Date(now).toISOString().slice(0, 10)
      if (!dMap.has(todayKey)) {
        dMap.set(todayKey, {
          ts: new Date(todayKey + "T00:00:00Z").getTime(),
          rawTs: now,
          pnl: realizedSum,
          equity: Math.max(0, equity),
          volume: 0,
        })
      }
      const curHourKey = new Date(now).toISOString().slice(0, 13)
      if (!hMap.has(curHourKey)) {
        hMap.set(curHourKey, {
          ts: new Date(curHourKey + ":00:00Z").getTime(),
          rawTs: now,
          pnl: realizedSum,
          equity: Math.max(0, equity),
          volume: 0,
        })
      }

      perAccountDailyMaps.push(dMap)
      perAccountHourlyMaps.push(hMap)
    } else {
      errors.push(`${cfg.shortAddress}: ${chRes.reason?.message ?? "error"}`)
    }
  }

  const health: VenueHealth = {
    venue,
    label: venueLabel,
    status: errors.length === 0 ? "live" : accounts.length > 0 || marketLegs.length > 0 ? "degraded" : "error",
    latencyMs: Date.now() - started,
    accountCount: accounts.length,
    error: errors.length ? errors.join("; ") : undefined,
  }

  return { health, accounts, positions, trades, perAccountDailyMaps, perAccountHourlyMaps, marketLegs }
}

/* ------------------------------------------------------------------ Time Series Merger */

function mergePnlTimeline(
  maps: Array<Map<string, CachedMapEntry>>,
  keysCount: number,
  isHourly: boolean,
  currentEquityFallback: number,
  currentPnlFallback: number
): PnlPoint[] {
  const allKeys = new Set<string>()
  maps.forEach((m) => m.forEach((_, k) => allKeys.add(k)))
  const sortedKeys = Array.from(allKeys).sort()

  if (sortedKeys.length === 0) {
    const now = Date.now()
    const len = Math.min(keysCount, 7)
    return Array.from({ length: len }, (_, i) => {
      const ts = now - (len - 1 - i) * (isHourly ? 3600000 : 86400000)
      return {
        timestamp: ts,
        label: isHourly ? formatHourLabel(ts) : formatDayLabel(ts),
        fullDate: new Date(ts).toISOString().slice(0, 10),
        equity: currentEquityFallback,
        pnl: currentPnlFallback,
        dailyPnl: 0,
        prevPnl: currentPnlFallback,
        volume: 0,
      }
    })
  }

  // Forward-fill each individual account across unified keys; for hourly 24H/48H series,
  // seed accounts whose first snapshot lands later in the window with their earliest snapshot so equity/PnL don't jump from 0.
  const firstKey = sortedKeys[0]
  const lastPerSource = maps.map((m) => {
    if (m.size > 0 && !m.has(firstKey)) {
      const earliestKey = Array.from(m.keys()).sort()[0]
      const earliest = earliestKey ? m.get(earliestKey) : undefined
      if (earliest) {
        if (isHourly) return { pnl: earliest.pnl, equity: earliest.equity }
        if (earliest.seedPnl !== undefined) return { pnl: earliest.seedPnl, equity: 0 }
      }
    }
    return { pnl: 0, equity: 0 }
  })
  const fullSeries: PnlPoint[] = []

  sortedKeys.forEach((key, idx) => {
    let totalPnl = 0
    let totalEquity = 0
    let totalVol = 0
    let ts = new Date(isHourly ? key + ":00:00Z" : key + "T00:00:00Z").getTime()

    maps.forEach((m, srcIdx) => {
      const entry = m.get(key)
      if (entry) {
        lastPerSource[srcIdx] = { pnl: entry.pnl, equity: entry.equity }
        ts = entry.ts
        totalVol += entry.volume ?? 0
      }
      totalPnl += lastPerSource[srcIdx].pnl
      totalEquity += lastPerSource[srcIdx].equity
    })

    const prevTotal = idx > 0 ? fullSeries[idx - 1].pnl : totalPnl
    fullSeries.push({
      timestamp: ts,
      label: isHourly ? formatHourLabel(ts) : formatDayLabel(ts),
      fullDate: new Date(ts).toISOString().slice(0, 10),
      equity: totalEquity,
      pnl: totalPnl,
      dailyPnl: totalPnl - prevTotal,
      prevPnl: 0,
      volume: totalVol,
    })
  })

  const sliced = fullSeries.slice(-keysCount)
  const hasFullPrior = fullSeries.length >= sliced.length * 2
  const availPrior = fullSeries.length - sliced.length

  return sliced.map((pt, i) => {
    let prevBaseline = pt.pnl
    if (hasFullPrior) {
      const prevIdx = fullSeries.length - sliced.length * 2 + i
      prevBaseline = fullSeries[prevIdx]?.pnl ?? pt.pnl
    } else if (availPrior > 1) {
      const ratio = sliced.length > 1 ? i / (sliced.length - 1) : 0
      const prevIdx = Math.min(availPrior - 1, Math.round(ratio * (availPrior - 1)))
      prevBaseline = fullSeries[prevIdx]?.pnl ?? pt.pnl
    } else {
      prevBaseline = fullSeries[0]?.pnl ?? pt.pnl
    }
    return { ...pt, prevPnl: prevBaseline }
  })
}

function alignSeriesTail(
  pts: PnlPoint[],
  liveEquity: number,
  liveNetPnl: number,
  baseRealizedPnl = liveNetPnl,
  baseEquity = liveEquity
): PnlPoint[] {
  if (pts.length === 0) return pts
  const lastIdx = pts.length - 1
  const last = pts[lastIdx]
  const histPnlOffset = baseRealizedPnl - last.pnl
  const histEqOffset = baseEquity - last.equity

  return pts.map((p, idx) => {
    if (idx < lastIdx) {
      return {
        ...p,
        equity: Math.max(0, p.equity + histEqOffset),
        pnl: p.pnl + histPnlOffset,
        prevPnl: p.prevPnl + histPnlOffset,
      }
    }
    const prevPnl = lastIdx > 0 ? pts[lastIdx - 1].pnl + histPnlOffset : liveNetPnl
    return {
      ...p,
      equity: Math.max(0, liveEquity),
      pnl: liveNetPnl,
      prevPnl: p.prevPnl + histPnlOffset,
      dailyPnl: liveNetPnl - prevPnl,
    }
  })
}

function ensureTodayDailyPoint(pts: PnlPoint[], now: number, liveEquity: number, liveNetPnl: number): PnlPoint[] {
  const todayUtc = new Date(now).toISOString().slice(0, 10)
  const utcMidnightMs = new Date(todayUtc + "T00:00:00Z").getTime()
  if (pts.length === 0) {
    return [
      {
        timestamp: utcMidnightMs,
        label: formatDayLabel(utcMidnightMs),
        fullDate: todayUtc,
        equity: Math.max(0, liveEquity),
        pnl: liveNetPnl,
        dailyPnl: 0,
        prevPnl: liveNetPnl,
        volume: 0,
      },
    ]
  }
  const last = pts[pts.length - 1]
  if (last.fullDate >= todayUtc) return pts
  return [
    ...pts,
    {
      timestamp: utcMidnightMs,
      label: formatDayLabel(utcMidnightMs),
      fullDate: todayUtc,
      equity: last.equity,
      pnl: last.pnl,
      dailyPnl: 0,
      prevPnl: last.pnl,
      volume: 0,
    },
  ]
}

function buildUtcTodaySeries(
  hourlyAligned: PnlPoint[],
  dailyAligned: PnlPoint[],
  now: number,
  liveEquity: number,
  liveNetPnl: number
): PnlPoint[] {
  const todayUtc = new Date(now).toISOString().slice(0, 10)
  const utcMidnightMs = new Date(todayUtc + "T00:00:00Z").getTime()

  const prevDay = [...dailyAligned].reverse().find((d) => d.fullDate < todayUtc)
  const preMidnightHour = [...hourlyAligned].reverse().find((h) => h.timestamp <= utcMidnightMs)
  const basePnl0 = preMidnightHour?.pnl ?? prevDay?.pnl ?? hourlyAligned[0]?.pnl ?? liveNetPnl
  const baseEq0 = preMidnightHour?.equity ?? prevDay?.equity ?? hourlyAligned[0]?.equity ?? liveEquity

  const afterMidnight = hourlyAligned.filter((p) => p.timestamp > utcMidnightMs)
  const rawPts: PnlPoint[] = [
    {
      timestamp: utcMidnightMs,
      label: "00:00",
      fullDate: todayUtc,
      equity: Math.max(0, baseEq0),
      pnl: basePnl0,
      dailyPnl: 0,
      prevPnl: basePnl0,
      volume: 0,
    },
    ...afterMidnight,
  ]

  if (afterMidnight.length === 0) {
    const tailTs = Math.max(utcMidnightMs + 60_000, Math.floor(now / 60_000) * 60_000)
    rawPts.push({
      timestamp: tailTs,
      label: formatHourLabel(tailTs),
      fullDate: todayUtc,
      equity: Math.max(0, liveEquity),
      pnl: liveNetPnl,
      dailyPnl: liveNetPnl - basePnl0,
      prevPnl: basePnl0,
      volume: 0,
    })
  } else {
    const lastIdx = rawPts.length - 1
    rawPts[lastIdx] = {
      ...rawPts[lastIdx],
      equity: Math.max(0, liveEquity),
      pnl: liveNetPnl,
    }
  }

  return rawPts.map((pt, i) => ({
    ...pt,
    prevPnl: basePnl0,
    dailyPnl: i === 0 ? 0 : pt.pnl - rawPts[i - 1].pnl,
  }))
}

const DEFAULT_OVERLAP_SYMBOLS = new Set([
  "BTC",
  "ETH",
  "SOL",
  "ARB",
  "HYPE",
  "SUI",
  "DOGE",
  "AVAX",
  "LINK",
  "XRP",
  "OP",
  "LTC",
  "AAVE",
  "PAXG",
])
let cachedOverlapSymbols = new Set<string>(DEFAULT_OVERLAP_SYMBOLS)
let lastFullHistoryAt = 0
let lastFullHistoryKey = ""
const HISTORY_CACHE_TTL_MS = 60_000
const inflightFullMap = new Map<string, Promise<DashboardPayload>>()
const inflightFastMap = new Map<string, Promise<DashboardPayload>>()
const settledTailAnchor = new Map<string, { pnl: number; eq: number }>()

/* ------------------------------------------------------------------ Main Aggregator */

export async function buildDashboardPayload(opts?: {
  fast?: boolean
  accounts?: AccountConfig[]
  isCustomWallets?: boolean
}): Promise<DashboardPayload> {
  const activeConfigs = opts?.accounts ?? MONITORED_ACCOUNTS
  const isCustomWallets = Boolean(opts?.isCustomWallets)
  const accountsSig = activeConfigs
    .map((a) => `${a.venue}:${a.address.toLowerCase()}:${a.label}`)
    .sort()
    .join("|")

  const now = Date.now()
  const sameUtcDay =
    lastFullHistoryAt > 0 &&
    new Date(now).toISOString().slice(0, 10) === new Date(lastFullHistoryAt).toISOString().slice(0, 10)
  const useFast = Boolean(
    opts?.fast &&
      sameUtcDay &&
      accountsSig === lastFullHistoryKey &&
      now - lastFullHistoryAt < HISTORY_CACHE_TTL_MS &&
      lighterPnlCache.size >= 1
  )

  if (useFast) {
    const existing = inflightFastMap.get(accountsSig)
    if (existing) return existing
    const req = buildDashboardPayloadInner(true, activeConfigs, isCustomWallets, accountsSig).finally(() => {
      inflightFastMap.delete(accountsSig)
    })
    inflightFastMap.set(accountsSig, req)
    return req
  }

  const existingFull = inflightFullMap.get(accountsSig)
  if (existingFull) return existingFull
  const reqFull = buildDashboardPayloadInner(false, activeConfigs, isCustomWallets, accountsSig).finally(() => {
    inflightFullMap.delete(accountsSig)
  })
  inflightFullMap.set(accountsSig, reqFull)
  return reqFull
}

async function buildDashboardPayloadInner(
  useFast: boolean,
  activeConfigs: AccountConfig[],
  isCustomWallets: boolean,
  accountsSig: string
): Promise<DashboardPayload> {
  const started = Date.now()

  const coreAccounts = activeConfigs.filter((a) => a.venue === "lighter-core")
  const rhAccounts = activeConfigs.filter((a) => a.venue === "lighter-rh")
  const txflowAccounts = activeConfigs.filter((a) => a.venue === "txflow")
  const arcusAccounts = activeConfigs.filter((a) => a.venue === "arcus")
  const tradexyzAccounts = activeConfigs.filter((a) => a.venue === "tradexyz")

  // Kick off all venues simultaneously in parallel for minimal venue-to-dashboard latency
  const [coreRes, rhRes, arcusRes, txflowRes, tradexyzRes] = await Promise.all([
    fetchLighterVenue("lighter-core", "https://mainnet.zklighter.elliot.ai", coreAccounts, useFast),
    fetchLighterVenue("lighter-rh", "https://api.rh.lighter.xyz", rhAccounts, useFast),
    fetchArcusVenue(arcusAccounts, useFast),
    fetchTxFlowVenue(txflowAccounts, cachedOverlapSymbols, useFast),
    fetchTradeXyzVenue(tradexyzAccounts, useFast),
  ])

  if (!useFast) {
    lastFullHistoryAt = Date.now()
    lastFullHistoryKey = accountsSig
  }

  const discovered = new Set<string>(DEFAULT_OVERLAP_SYMBOLS)
  for (const leg of [...coreRes.marketLegs, ...rhRes.marketLegs, ...arcusRes.marketLegs, ...tradexyzRes.marketLegs]) {
    discovered.add(leg.symbol)
  }
  for (const pos of [
    ...coreRes.positions,
    ...rhRes.positions,
    ...txflowRes.positions,
    ...arcusRes.positions,
    ...tradexyzRes.positions,
  ]) {
    discovered.add(pos.symbol)
  }
  cachedOverlapSymbols = discovered

  const venueHealth = [coreRes.health, rhRes.health, txflowRes.health, arcusRes.health, tradexyzRes.health]
  const accounts = [
    ...coreRes.accounts,
    ...rhRes.accounts,
    ...txflowRes.accounts,
    ...arcusRes.accounts,
    ...tradexyzRes.accounts,
  ]
  const positions = [
    ...coreRes.positions,
    ...rhRes.positions,
    ...txflowRes.positions,
    ...arcusRes.positions,
    ...tradexyzRes.positions,
  ].sort((a, b) => b.notionalValue - a.notionalValue)
  const trades = [
    ...coreRes.trades,
    ...rhRes.trades,
    ...txflowRes.trades,
    ...arcusRes.trades,
    ...tradexyzRes.trades,
  ].sort((a, b) => b.timestamp - a.timestamp)

  const arbitrage = computeArbitrage([
    ...coreRes.marketLegs,
    ...rhRes.marketLegs,
    ...txflowRes.marketLegs,
    ...arcusRes.marketLegs,
    ...tradexyzRes.marketLegs,
  ])

  const totalEquity = accounts.reduce((s, a) => s + a.equity, 0)
  const totalCollateral = accounts.reduce((s, a) => s + a.collateral, 0)
  const availableBalance = accounts.reduce((s, a) => s + a.availableBalance, 0)
  const totalUnrealizedPnl = positions.reduce((s, p) => s + p.unrealizedPnl, 0)
  const totalRealizedPnl = accounts.reduce((s, a) => s + a.realizedPnl, 0)
  const netPnl = totalRealizedPnl + totalUnrealizedPnl

  const longNotional = positions.filter((p) => p.side === "LONG").reduce((s, p) => s + p.notionalValue, 0)
  const shortNotional = positions.filter((p) => p.side === "SHORT").reduce((s, p) => s + p.notionalValue, 0)
  const totalNotionalExposure = longNotional + shortNotional

  const bestArb = arbitrage[0]
  const actionableArbs = arbitrage.filter((a) => a.signal === "ACTIONABLE")

  const dailyMaps = [
    ...coreRes.perAccountDailyMaps,
    ...rhRes.perAccountDailyMaps,
    ...arcusRes.perAccountDailyMaps,
    ...txflowRes.perAccountDailyMaps,
    ...tradexyzRes.perAccountDailyMaps,
  ]
  const hourlyMaps = [
    ...coreRes.perAccountHourlyMaps,
    ...rhRes.perAccountHourlyMaps,
    ...arcusRes.perAccountHourlyMaps,
    ...txflowRes.perAccountHourlyMaps,
    ...tradexyzRes.perAccountHourlyMaps,
  ]

  const getSettledAnchor = (key: string, liveNetPnlVal: number, liveEqVal: number) => {
    const scopedKey = `${accountsSig}:${key}`
    if (!useFast || !settledTailAnchor.has(scopedKey)) {
      settledTailAnchor.set(scopedKey, { pnl: liveNetPnlVal, eq: liveEqVal })
    }
    return settledTailAnchor.get(scopedKey)!
  }

  const buildSeriesSet = (
    key: string,
    dMaps: typeof dailyMaps,
    hMaps: typeof hourlyMaps,
    eq: number,
    pnl: number
  ) => {
    const anchor = getSettledAnchor(key, pnl, eq)
    const nowTs = Date.now()
    const zeroFirstStep = (pts: PnlPoint[]) =>
      pts.length > 0 ? [{ ...pts[0], dailyPnl: 0 }, ...pts.slice(1)] : pts
    const hourlyAligned = zeroFirstStep(
      alignSeriesTail(mergePnlTimeline(hMaps, 169, true, eq, pnl), eq, pnl, anchor.pnl, anchor.eq)
    )
    const d30 = zeroFirstStep(
      alignSeriesTail(
        ensureTodayDailyPoint(mergePnlTimeline(dMaps, 31, false, eq, pnl), nowTs, eq, pnl),
        eq,
        pnl,
        anchor.pnl,
        anchor.eq
      )
    )
    const d90 = zeroFirstStep(
      alignSeriesTail(
        ensureTodayDailyPoint(mergePnlTimeline(dMaps, 91, false, eq, pnl), nowTs, eq, pnl),
        eq,
        pnl,
        anchor.pnl,
        anchor.eq
      )
    )
    const allRaw = alignSeriesTail(
      ensureTodayDailyPoint(mergePnlTimeline(dMaps, Number.MAX_SAFE_INTEGER, false, eq, pnl), nowTs, eq, pnl),
      eq,
      pnl,
      anchor.pnl,
      anchor.eq
    )
    const dAll =
      allRaw.length > 0 && Math.abs(allRaw[0].pnl) > 0.005
        ? [
            {
              timestamp: allRaw[0].timestamp - 86_400_000,
              label: formatDayLabel(allRaw[0].timestamp - 86_400_000),
              fullDate: new Date(allRaw[0].timestamp - 86_400_000).toISOString().slice(0, 10),
              equity: Math.max(0, allRaw[0].equity - allRaw[0].pnl),
              pnl: 0,
              dailyPnl: 0,
              prevPnl: 0,
              volume: 0,
            },
            ...allRaw.map((pt, idx) => (idx === 0 ? { ...pt, dailyPnl: pt.pnl } : pt)),
          ]
        : allRaw
    return {
      "24H": buildUtcTodaySeries(hourlyAligned, d30, nowTs, eq, pnl),
      "7D": hourlyAligned,
      "30D": d30,
      "90D": d90,
      ALL: dAll,
    }
  }

  const pnlSeries = buildSeriesSet("all", dailyMaps, hourlyMaps, totalEquity, netPnl)

  const venueEq = (v: VenueId) => accounts.filter((a) => a.venue === v).reduce((s, a) => s + a.equity, 0)
  const venueRealized = (v: VenueId) => accounts.filter((a) => a.venue === v).reduce((s, a) => s + a.realizedPnl, 0)
  const venueUpnl = (v: VenueId) => positions.filter((p) => p.venue === v).reduce((s, p) => s + p.unrealizedPnl, 0)
  const venueNetPnl = (v: VenueId) => venueRealized(v) + venueUpnl(v)

  const venuePnlSeries = {
    "lighter-core": buildSeriesSet(
      "lighter-core",
      coreRes.perAccountDailyMaps,
      coreRes.perAccountHourlyMaps,
      venueEq("lighter-core"),
      venueNetPnl("lighter-core")
    ),
    "lighter-rh": buildSeriesSet(
      "lighter-rh",
      rhRes.perAccountDailyMaps,
      rhRes.perAccountHourlyMaps,
      venueEq("lighter-rh"),
      venueNetPnl("lighter-rh")
    ),
    txflow: buildSeriesSet(
      "txflow",
      txflowRes.perAccountDailyMaps,
      txflowRes.perAccountHourlyMaps,
      venueEq("txflow"),
      venueNetPnl("txflow")
    ),
    arcus: buildSeriesSet(
      "arcus",
      arcusRes.perAccountDailyMaps,
      arcusRes.perAccountHourlyMaps,
      venueEq("arcus"),
      venueNetPnl("arcus")
    ),
    tradexyz: buildSeriesSet(
      "tradexyz",
      tradexyzRes.perAccountDailyMaps,
      tradexyzRes.perAccountHourlyMaps,
      venueEq("tradexyz"),
      venueNetPnl("tradexyz")
    ),
  }

  const allAnchor = getSettledAnchor("all", netPnl, totalEquity)
  const calendarPoints = alignSeriesTail(
    ensureTodayDailyPoint(
      mergePnlTimeline(dailyMaps, Number.MAX_SAFE_INTEGER, false, totalEquity, netPnl),
      Date.now(),
      totalEquity,
      netPnl
    ),
    totalEquity,
    netPnl,
    allAnchor.pnl,
    allAnchor.eq
  )
  const dailyCalendar: CalendarDayPoint[] = calendarPoints.map((pt, idx) => ({
    date: pt.fullDate,
    timestamp: pt.timestamp,
    dailyPnl: idx === 0 ? pt.pnl : pt.dailyPnl,
    cumulativePnl: pt.pnl,
    equity: pt.equity,
    volume: pt.volume,
  }))

  // Generate dynamic notifications from live state
  const alerts: DashboardAlert[] = []
  if (bestArb) {
    alerts.push({
      id: "alert-top-arb",
      type: "arb",
      titleEn: `${bestArb.symbol} Arbitrage Spread`,
      titleId: `Spread Arbitrase ${bestArb.symbol}`,
      bodyEn: `${bestArb.priceSpreadBps.toFixed(1)} bps (${bestArb.longVenue.venueLabel} → ${bestArb.shortVenue.venueLabel}), Funding APR ${bestArb.fundingSpreadApr.toFixed(1)}%.`,
      bodyId: `${bestArb.priceSpreadBps.toFixed(1)} bps (${bestArb.longVenue.venueLabel} → ${bestArb.shortVenue.venueLabel}), APR Funding ${bestArb.fundingSpreadApr.toFixed(1)}%.`,
      time: "Live",
      severity: bestArb.signal === "ACTIONABLE" ? "positive" : "info",
    })
  }
  for (const pos of positions.slice(0, 2)) {
    alerts.push({
      id: `alert-pos-${pos.id}`,
      type: "pnl",
      titleEn: `${pos.symbol} ${pos.side} on ${pos.venueLabel}`,
      titleId: `Posisi ${pos.symbol} ${pos.side} di ${pos.venueLabel}`,
      bodyEn: `Size ${pos.size.toFixed(4)} @ $${pos.entryPrice.toFixed(2)} · uPnL ${pos.unrealizedPnl >= 0 ? "+" : ""}$${pos.unrealizedPnl.toFixed(2)}`,
      bodyId: `Ukuran ${pos.size.toFixed(4)} @ $${pos.entryPrice.toFixed(2)} · uPnL ${pos.unrealizedPnl >= 0 ? "+" : ""}$${pos.unrealizedPnl.toFixed(2)}`,
      time: "Active",
      severity: pos.unrealizedPnl >= 0 ? "positive" : "warning",
    })
  }
  if (trades[0]) {
    const t = trades[0]
    alerts.push({
      id: `alert-fill-${t.id}`,
      type: "fill",
      titleEn: `Latest Fill: ${t.side} ${t.symbol}`,
      titleId: `Eksekusi Terakhir: ${t.side} ${t.symbol}`,
      bodyEn: `${t.size.toFixed(4)} @ $${t.price.toLocaleString("en-US", { maximumFractionDigits: 2 })} on ${t.venueLabel}`,
      bodyId: `${t.size.toFixed(4)} @ $${t.price.toLocaleString("en-US", { maximumFractionDigits: 2 })} di ${t.venueLabel}`,
      time: timeAgo(t.timestamp),
      severity: "info",
    })
  }

  const openPositionSymbols = new Set(positions.map((p) => p.symbol))
  const txflowUniverse = (txflowMetaCache?.universe ?? [])
    .filter((u) => !u.haltTrading && discovered.has(normalizeSymbol(u.name)))
    .sort((a, b) => {
      const sa = normalizeSymbol(a.name)
      const sb = normalizeSymbol(b.name)
      const pa = openPositionSymbols.has(sa) ? 2 : DEFAULT_OVERLAP_SYMBOLS.has(sa) ? 1 : 0
      const pb = openPositionSymbols.has(sb) ? 2 : DEFAULT_OVERLAP_SYMBOLS.has(sb) ? 1 : 0
      return pb - pa
    })
    .slice(0, 10)
    .map((u) => ({ symbol: normalizeSymbol(u.name), index: u.index }))

  return {
    generatedAt: Date.now(),
    syncLatencyMs: Date.now() - started,
    configuredWallets: activeConfigs,
    isCustomWallets,
    txflowUniverse,
    summary: {
      totalEquity,
      totalCollateral,
      availableBalance,
      totalUnrealizedPnl,
      totalRealizedPnl,
      netPnl,
      totalNotionalExposure,
      longNotional,
      shortNotional,
      activePositionsCount: positions.length,
      bestArbApr: arbitrage.reduce((m, a) => Math.max(m, a.fundingSpreadApr), 0),
      bestArbSpreadBps: arbitrage.reduce((m, a) => Math.max(m, a.priceSpreadBps), 0),
      actionableArbCount: actionableArbs.length,
      totalTradesCount: trades.length,
    },
    venueHealth,
    accounts,
    positions,
    arbitrage,
    trades,
    pnlSeries,
    venuePnlSeries,
    dailyCalendar,
    alerts,
  }
}

export async function fetchLifetimeTrades(accounts?: AccountConfig[]): Promise<TradeRow[]> {
  const activeConfigs = accounts ?? MONITORED_ACCOUNTS
  const accountsSig = activeConfigs
    .map((a) => `${a.venue}:${a.address.toLowerCase()}:${a.label}`)
    .sort()
    .join("|")

  const cached = lifetimeTradesCache.get(accountsSig)
  if (cached && Date.now() - cached.at < 2_500) {
    return cached.trades
  }

  const inflight = inflightLifetimeMap.get(accountsSig)
  if (inflight) return inflight

  const run = async (): Promise<TradeRow[]> => {
    const isIncremental = Boolean(cached)
    const lighterMaxPages = isIncremental ? 1 : 60
    const lighterLimit = isIncremental ? 50 : 100

    async function fetchLighterLifetimeVenue(venue: "lighter-core" | "lighter-rh", baseUrl: string, cfgs: AccountConfig[]) {
      if (cfgs.length === 0) return [] as TradeRow[]
      const venueLabel = VENUE_META[venue].label
      const acctResults = await Promise.allSettled(
        cfgs.map((cfg) =>
          fetchJson<{ accounts?: LighterAccountRaw[] }>(
            `${baseUrl}/api/v1/account?by=l1_address&value=${cfg.address}&active_only=true`
          ).then((r) => ({ cfg, list: r.data.accounts ?? [] }))
        )
      )
      const tasks: Array<{ cfg: AccountConfig; raw: LighterAccountRaw; subIdx: number }> = []
      for (const r of acctResults) {
        if (r.status !== "fulfilled") continue
        r.value.list.forEach((raw, subIdx) => {
          tasks.push({ cfg: r.value.cfg, raw, subIdx })
        })
      }

      const out: TradeRow[] = []
      await Promise.allSettled(
        tasks.map(async ({ cfg, raw, subIdx }) => {
          const acctLabel = subIdx > 0 ? `${cfg.label} #${subIdx + 1}` : cfg.label
          let cursor = ""
          let pages = 0
          while (pages < lighterMaxPages) {
            const qs = new URLSearchParams({
              account_index: String(raw.index),
              sort_by: "timestamp",
              sort_dir: "desc",
              limit: String(lighterLimit),
            })
            if (cursor) qs.set("cursor", cursor)
            const { data } = await fetchJson<{ trades?: LighterTradeRaw[]; next_cursor?: string }>(
              `${baseUrl}/api/v1/trades?${qs.toString()}`
            )
            const rows = data.trades ?? []
            pages++
            for (const t of rows) {
              const tsMs = t.timestamp > 1e12 ? t.timestamp : t.timestamp * 1000
              const isBid = t.bid_account_id === raw.index
              const side: "BUY" | "SELL" = isBid ? "BUY" : "SELL"
              const isMaker = (isBid && !t.is_maker_ask) || (!isBid && !!t.is_maker_ask)
              const closedRaw = isBid ? t.bid_account_pnl : t.ask_account_pnl
              const price = num(t.price)
              const size = num(t.size)
              out.push({
                id: `${venue}-${raw.index}-${t.trade_id_str ?? t.trade_id}`,
                venue,
                venueLabel,
                address: cfg.address,
                accountLabel: acctLabel,
                symbol: normalizeSymbol(t.market_symbol),
                marketKind: t.market_kind ?? "perps",
                side,
                size,
                price,
                notional: num(t.usd_amount, size * price),
                fee: 0,
                closedPnl: closedRaw !== undefined ? num(closedRaw) : null,
                role: isMaker ? "MAKER" : "TAKER",
                timestamp: tsMs,
                txHash: t.tx_hash,
              })
            }
            if (!data.next_cursor || rows.length < lighterLimit) break
            cursor = data.next_cursor
          }
        })
      )
      return out
    }

    async function fetchArcusLifetime(cfgs: AccountConfig[]) {
      if (cfgs.length === 0) return [] as TradeRow[]
      const venue: VenueId = "arcus"
      const venueLabel = VENUE_META[venue].label
      const out: TradeRow[] = []
      const limit = isIncremental ? 50 : 500
      const fromUs = isIncremental ? (Date.now() - 14 * 86400 * 1000) * 1000 : 1_700_000_000_000_000
      await Promise.allSettled(
        cfgs.map(async (cfg) => {
          const { data } = await fetchJson<{ fills?: ArcusFillRaw[] }>(
            `https://api.arcus.xyz/v1/fills?address=${cfg.address}&from=${fromUs}&limit=${limit}`
          )
          for (const f of data.fills ?? []) {
            const price = num(f.price)
            const size = num(f.size)
            const tsMs = f.createdAt > 1e14 ? Math.floor(f.createdAt / 1000) : f.createdAt
            out.push({
              id: `arcus-${f.tradeId ?? tsMs}`,
              venue,
              venueLabel,
              address: cfg.address,
              accountLabel: cfg.label,
              symbol: normalizeSymbol(f.marketDisplayName ?? "UNKNOWN"),
              marketKind: "perps",
              side: f.side?.toUpperCase() === "BUY" ? "BUY" : "SELL",
              size,
              price,
              notional: size * price,
              fee: num(f.fee),
              closedPnl: f.closedPnl !== undefined ? num(f.closedPnl) : null,
              role: f.role?.toUpperCase() === "MAKER" ? "MAKER" : "TAKER",
              timestamp: tsMs,
            })
          }
        })
      )
      return out
    }

    async function fetchTxFlowLifetime(cfgs: AccountConfig[]) {
      if (cfgs.length === 0) return [] as TradeRow[]
      const venue: VenueId = "txflow"
      const venueLabel = VENUE_META[venue].label
      const out: TradeRow[] = []
      await Promise.allSettled(
        cfgs.map(async (cfg) => {
          const { data } = await txflowPost<{ data?: { data?: TxFlowFill[] } | TxFlowFill[] }>({
            type: "userFills",
            user: cfg.address,
            limit: 500,
          })
          const raw = data.data
          const fills = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : []
          for (const f of fills) {
            const price = num(f.px)
            const size = num(f.sz)
            out.push({
              id: `txflow-${f.tid ?? `${f.time}-${f.coin}`}`,
              venue,
              venueLabel,
              address: cfg.address,
              accountLabel: cfg.label,
              symbol: normalizeSymbol(f.symbol ?? f.coin),
              marketKind: "perps",
              side: f.side === "B" || f.dir?.toLowerCase() === "buy" ? "BUY" : "SELL",
              size,
              price,
              notional: size * price,
              fee: num(f.fee),
              closedPnl: f.closedPnl !== undefined ? num(f.closedPnl) : null,
              role: f.tradeSide?.toUpperCase() === "MAKER" ? "MAKER" : "TAKER",
              timestamp: f.time,
              txHash: f.hash,
            })
          }
        })
      )
      return out
    }

    const fetchTradeXyzLifetime = async (cfgs: AccountConfig[]) => {
      if (cfgs.length === 0) return [] as TradeRow[]
      const venue: VenueId = "tradexyz"
      const venueLabel = VENUE_META[venue].label
      const out: TradeRow[] = []
      await Promise.allSettled(
        cfgs.map(async (cfg) => {
          const { data: fills } = await hyperliquidInfoPost<HyperliquidFill[]>({
            type: "userFills",
            user: cfg.address,
          })
          if (!Array.isArray(fills)) return
          for (const f of fills) {
            if (!String(f.coin ?? "").toLowerCase().startsWith("xyz:")) continue
            const price = num(f.px)
            const size = num(f.sz)
            out.push({
              id: `tradexyz-${f.tid ?? `${f.time}-${f.coin}-${f.px}-${f.sz}`}`,
              venue,
              venueLabel,
              address: cfg.address,
              accountLabel: cfg.label,
              symbol: normalizeSymbol(f.coin),
              marketKind: "perps",
              side: f.side === "B" ? "BUY" : "SELL",
              size,
              price,
              notional: size * price,
              fee: num(f.fee),
              closedPnl: f.closedPnl !== undefined ? num(f.closedPnl) : null,
              role: f.crossed ? "TAKER" : "MAKER",
              timestamp: f.time,
              txHash: f.hash,
            })
          }
        })
      )
      return out
    }

    const coreCfgs = activeConfigs.filter((a) => a.venue === "lighter-core")
    const rhCfgs = activeConfigs.filter((a) => a.venue === "lighter-rh")
    const arcusCfgs = activeConfigs.filter((a) => a.venue === "arcus")
    const txflowCfgs = activeConfigs.filter((a) => a.venue === "txflow")
    const tradexyzCfgs = activeConfigs.filter((a) => a.venue === "tradexyz")

    const [coreT, rhT, arcusT, txflowT, tradexyzT] = await Promise.all([
      fetchLighterLifetimeVenue("lighter-core", "https://mainnet.zklighter.elliot.ai", coreCfgs),
      fetchLighterLifetimeVenue("lighter-rh", "https://api.rh.lighter.xyz", rhCfgs),
      fetchArcusLifetime(arcusCfgs),
      fetchTxFlowLifetime(txflowCfgs),
      fetchTradeXyzLifetime(tradexyzCfgs),
    ])

    const fresh = [...coreT, ...rhT, ...arcusT, ...txflowT, ...tradexyzT]
    const merged = cached ? mergeTradesById(fresh, cached.trades) : mergeTradesById(fresh, [])
    merged.sort((a, b) => b.timestamp - a.timestamp)
    lifetimeTradesCache.set(accountsSig, { at: Date.now(), trades: merged })
    return merged
  }

  const promise = run().finally(() => {
    inflightLifetimeMap.delete(accountsSig)
  })
  inflightLifetimeMap.set(accountsSig, promise)
  return promise
}
