import { NextResponse } from "next/server"
import { buildDashboardPayload } from "@/lib/fetchers"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const payload = await buildDashboardPayload()
    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to fetch venue data"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
