import { cookies } from "next/headers"
import { NextResponse, type NextRequest } from "next/server"
import { buildDashboardPayload } from "@/lib/fetchers"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session"

export const dynamic = "force-dynamic"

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

  const fast = req.nextUrl.searchParams.get("mode") === "fast"

  try {
    const payload = await buildDashboardPayload({ fast })
    return NextResponse.json(payload, {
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
