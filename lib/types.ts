export type VenueId = "lighter-core" | "lighter-rh" | "txflow" | "arcus" | "tradexyz"

export type Locale = "en" | "id"

export type AccountConfig = {
  id: string
  venue: VenueId
  venueLabel: string
  address: string
  shortAddress: string
  label: string
  color: string
}

export type VenueHealth = {
  venue: VenueId
  label: string
  status: "live" | "degraded" | "error"
  latencyMs: number
  accountCount: number
  error?: string
}

export type AccountSummary = {
  id: string
  configId?: string
  venue: VenueId
  venueLabel: string
  address: string
  shortAddress: string
  label: string
  accountIndex?: number | string
  equity: number
  collateral: number
  availableBalance: number
  marginUsed: number
  unrealizedPnl: number
  realizedPnl: number
  netDeposits: number | null
  openPositionsCount: number
  openOrdersCount: number
  color: string
}

export type PositionRow = {
  id: string
  venue: VenueId
  venueLabel: string
  address: string
  accountLabel: string
  symbol: string
  side: "LONG" | "SHORT"
  size: number
  entryPrice: number
  markPrice: number
  notionalValue: number
  unrealizedPnl: number
  unrealizedPnlPct: number
  realizedPnl: number
  liquidationPrice: number | null
  fundingPaid: number
  fundingRate8h?: number
  leverage: number | null
  marginMode: "CROSS" | "ISOLATED"
}

export type TradeRow = {
  id: string
  venue: VenueId
  venueLabel: string
  address: string
  accountLabel: string
  symbol: string
  marketKind: string
  side: "BUY" | "SELL"
  size: number
  price: number
  notional: number
  fee: number
  closedPnl: number | null
  role: "MAKER" | "TAKER" | "TRADE"
  timestamp: number // ms
  txHash?: string
}

export type ArbitrageLeg = {
  venue: VenueId
  venueLabel: string
  symbol: string
  markPrice: number
  oraclePrice: number
  fundingRate8h: number // decimal e.g. 0.0001 = 0.01%
  volume24h: number
}

export type ArbitrageRow = {
  id: string
  symbol: string
  longVenue: ArbitrageLeg
  shortVenue: ArbitrageLeg
  fundingLongVenue?: ArbitrageLeg
  fundingShortVenue?: ArbitrageLeg
  venues: ArbitrageLeg[]
  priceSpreadPct: number
  priceSpreadBps: number
  fundingSpread8hPct: number
  fundingSpreadApr: number
  estNetEdgeBps: number
  estMakerNetEdgeBps?: number
  signal: "ACTIONABLE" | "WATCH" | "NEUTRAL"
}

export type PnlPoint = {
  timestamp: number // ms
  label: string
  fullDate: string
  equity: number
  pnl: number
  dailyPnl: number
  prevPnl: number
  volume: number
}

export type CalendarDayPoint = {
  date: string // YYYY-MM-DD (UTC)
  timestamp: number // ms
  dailyPnl: number
  cumulativePnl: number
  equity: number
  volume: number
}

export type DashboardAlert = {
  id: string
  type: "arb" | "pnl" | "fill" | "health"
  titleEn: string
  titleId: string
  bodyEn: string
  bodyId: string
  time: string
  severity: "positive" | "warning" | "info"
}

export type DashboardPayload = {
  generatedAt: number
  syncLatencyMs?: number
  configuredWallets?: AccountConfig[]
  isCustomWallets?: boolean
  txflowUniverse?: Array<{ symbol: string; index: number }>
  summary: {
    totalEquity: number
    totalCollateral: number
    availableBalance: number
    totalUnrealizedPnl: number
    totalRealizedPnl: number
    netPnl: number
    totalNotionalExposure: number
    longNotional: number
    shortNotional: number
    activePositionsCount: number
    bestArbApr: number
    bestArbSpreadBps: number
    actionableArbCount: number
    totalTradesCount: number
  }
  venueHealth: VenueHealth[]
  accounts: AccountSummary[]
  positions: PositionRow[]
  arbitrage: ArbitrageRow[]
  trades: TradeRow[]
  pnlSeries: {
    "24H": PnlPoint[]
    "7D": PnlPoint[]
    "30D": PnlPoint[]
    "90D": PnlPoint[]
    ALL: PnlPoint[]
  }
  venuePnlSeries?: Partial<Record<VenueId, {
    "24H": PnlPoint[]
    "7D": PnlPoint[]
    "30D": PnlPoint[]
    "90D": PnlPoint[]
    ALL: PnlPoint[]
  }>>
  dailyCalendar: CalendarDayPoint[]
  alerts: DashboardAlert[]
}
