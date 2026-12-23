import { cookies } from "next/headers"
import { NextResponse, type NextRequest } from "next/server"
import { buildDashboardPayload } from "@/lib/fetchers"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session"
import { resolveMonitoredWalletsFromCookies } from "@/lib/wallet-store"

export const dynamic = "force-dynamic"
export const maxDuration = 25

export async function GET(req: NextRequest) {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
  const session = await verifySessionToken(token)

  if (!session) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    )
  }

  const mode = req.nextUrl.searchParams.get("mode")
  const fast = mode === "fast" || mode === "live"
  const { wallets, isCustom } = await resolveMonitoredWalletsFromCookies()

  try {
    const payload = await buildDashboardPayload({ fast, accounts: wallets, isCustomWallets: isCustom })
    const body =
      mode === "live"
        ? {
            ...payload,
            trades: payload.trades.slice(0, 25),
            dailyCalendar: [],
            venuePnlSeries: undefined,
          }
        : payload
    return NextResponse.json(body, {
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
      },
    })
  } catch {
    return NextResponse.json(
      { error: "Failed to fetch venue data" },
      { status: 500, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    )
  }
}
