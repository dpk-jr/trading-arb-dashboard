import type { ArbitrageLeg, ArbitrageRow } from "./types"
import { VENUE_META } from "./venues"

export const normalizeSymbol = (raw: string): string =>
  raw
    .toUpperCase()
    .replace(/^[A-Z0-9_-]+:/, "")
    .replace(/-(USDC|USDT|USD|PERP)$/i, "")
    .replace(/\/(USDC|USDT|USD)$/i, "")
    .trim()

export function computeArbitrage(allLegs: ArbitrageLeg[]): ArbitrageRow[] {
  const bySymbol = new Map<string, ArbitrageLeg[]>()
  for (const leg of allLegs) {
    if (!leg.symbol || leg.markPrice <= 0) continue
    const list = bySymbol.get(leg.symbol) ?? []
    if (!list.some((x) => x.venue === leg.venue)) {
      list.push(leg)
      bySymbol.set(leg.symbol, list)
    }
  }

  const rows: ArbitrageRow[] = []
  for (const [symbol, rawVenues] of bySymbol.entries()) {
    if (rawVenues.length < 2) continue

    // Cluster legs within 12% of each other to avoid cross-asset ticker collisions (e.g. QNT crypto vs Quantinuum equity)
    const sorted = [...rawVenues].sort((a, b) => a.markPrice - b.markPrice)
    const medianPrice = sorted[Math.floor(sorted.length / 2)].markPrice
    const venues = sorted.filter((v) => Math.abs(v.markPrice - medianPrice) / medianPrice <= 0.12)
    if (venues.length < 2) continue

    const longVenue = venues[0]
    const shortVenue = venues[venues.length - 1]

    const mid = (longVenue.markPrice + shortVenue.markPrice) / 2
    const priceSpreadPct = mid > 0 ? ((shortVenue.markPrice - longVenue.markPrice) / mid) * 100 : 0
    const priceSpreadBps = priceSpreadPct * 100

    const sortedByFunding = [...venues].sort((a, b) => a.fundingRate8h - b.fundingRate8h)
    const fundingLow = sortedByFunding[0]
    const fundingHigh = sortedByFunding[sortedByFunding.length - 1]
    const fundingSpread8hPct = (fundingHigh.fundingRate8h - fundingLow.fundingRate8h) * 100
    const fundingSpreadApr = fundingSpread8hPct * 3 * 365

    const roundTripFeeBps = VENUE_META[longVenue.venue].takerFeeBps + VENUE_META[shortVenue.venue].takerFeeBps
    const roundTripMakerFeeBps = VENUE_META[longVenue.venue].makerFeeBps + VENUE_META[shortVenue.venue].makerFeeBps
    const estNetEdgeBps = priceSpreadBps - roundTripFeeBps
    const estMakerNetEdgeBps = priceSpreadBps - roundTripMakerFeeBps

    let signal: ArbitrageRow["signal"] = "NEUTRAL"
    if (estNetEdgeBps >= 8 || fundingSpreadApr >= 20) signal = "ACTIONABLE"
    else if (priceSpreadBps >= 4 || fundingSpreadApr >= 8) signal = "WATCH"

    rows.push({
      id: `arb-${symbol}`,
      symbol,
      longVenue,
      shortVenue,
      fundingLongVenue: fundingLow,
      fundingShortVenue: fundingHigh,
      venues,
      priceSpreadPct,
      priceSpreadBps,
      fundingSpread8hPct,
      fundingSpreadApr,
      estNetEdgeBps,
      estMakerNetEdgeBps,
      signal,
    })
  }

  return rows.sort((a, b) => b.priceSpreadBps + b.fundingSpreadApr * 0.4 - (a.priceSpreadBps + a.fundingSpreadApr * 0.4))
}
