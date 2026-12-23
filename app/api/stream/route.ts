import { cookies } from "next/headers"
import { buildDashboardPayload } from "@/lib/fetchers"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session"
import { resolveMonitoredWalletsFromCookies } from "@/lib/wallet-store"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 25

const STREAM_INTERVAL_MS = 2500
const MAX_STREAM_MS = 20_000

export async function GET(req: Request) {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
  const session = await verifySessionToken(token)

  if (!session) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "private, no-store, max-age=0",
      },
    })
  }

  const { wallets, isCustom } = await resolveMonitoredWalletsFromCookies()
  const encoder = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false
      let timer: ReturnType<typeof setTimeout> | null = null
      let tickIndex = 0
      const startedAt = Date.now()

      const cleanup = () => {
        closed = true
        if (timer) {
          clearTimeout(timer)
          timer = null
        }
        try {
          controller.close()
        } catch {}
      }

      req.signal.addEventListener("abort", cleanup, { once: true })

      const pushTick = async () => {
        if (closed) return
        if (Date.now() - startedAt > MAX_STREAM_MS) {
          cleanup()
          return
        }
        try {
          const isFull = tickIndex === 0 || tickIndex % 24 === 0
          tickIndex++
          const payload = await buildDashboardPayload({
            fast: !isFull,
            accounts: wallets,
            isCustomWallets: isCustom,
          })
          if (closed) return
          const outgoing = isFull
            ? payload
            : {
                ...payload,
                trades: payload.trades.slice(0, 25),
                dailyCalendar: [],
                venuePnlSeries: undefined,
              }
          const eventName = isFull ? "full" : "patch"
          const frame = `event: ${eventName}\ndata: ${JSON.stringify(outgoing)}\n\n`
          controller.enqueue(encoder.encode(frame))
        } catch {
          if (!closed) {
            try {
              controller.enqueue(encoder.encode(`: keepalive\n\n`))
            } catch {}
          }
        }
        if (!closed) {
          timer = setTimeout(() => {
            void pushTick()
          }, STREAM_INTERVAL_MS)
        }
      }

      void pushTick()
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "private, no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  })
}
