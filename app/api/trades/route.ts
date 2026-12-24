import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { fetchLifetimeTrades } from "@/lib/fetchers"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session"
import { resolveMonitoredWalletsFromCookies } from "@/lib/wallet-store"

export const dynamic = "force-dynamic"
export const maxDuration = 25

const noStore = { "Cache-Control": "private, no-store, max-age=0" }

export async function GET() {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
  const session = await verifySessionToken(token)

  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noStore })
  }

  const { wallets } = await resolveMonitoredWalletsFromCookies()

  try {
    const trades = await fetchLifetimeTrades(wallets)
    return NextResponse.json({ trades, count: trades.length, fetchedAt: Date.now() }, { headers: noStore })
  } catch {
    return NextResponse.json({ error: "Failed to fetch lifetime trades" }, { status: 500, headers: noStore })
  }
}
