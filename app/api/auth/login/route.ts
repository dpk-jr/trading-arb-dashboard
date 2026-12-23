import { NextResponse } from "next/server"
import { isAuthConfigured, isSecureRequest, verifySameOrigin } from "@/lib/auth"
import { verifyCurrentPasswordWithStore } from "@/lib/password-store"
import { checkLoginRateLimit, clearLoginFailures, getClientIp, recordLoginFailure } from "@/lib/rate-limit"
import { createSessionToken, SESSION_COOKIE_NAME, SESSION_TTL_SECONDS } from "@/lib/session"

export const dynamic = "force-dynamic"

const noStore = { "Cache-Control": "no-store, max-age=0" }

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403, headers: noStore })
  }

  if (!isAuthConfigured()) {
    return NextResponse.json(
      { error: "Authentication environment variables are not configured" },
      { status: 503, headers: noStore }
    )
  }

  const ip = getClientIp(req)
  const rate = checkLoginRateLimit(ip)
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many failed attempts", retryAfterSec: rate.retryAfterSec },
      {
        status: 429,
        headers: {
          ...noStore,
          "Retry-After": String(rate.retryAfterSec),
        },
      }
    )
  }

  let password = ""
  try {
    const body = (await req.json()) as { password?: unknown }
    if (typeof body?.password === "string") {
      password = body.password
    }
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400, headers: noStore })
  }

  if (!password || password.length > 256) {
    await new Promise((r) => setTimeout(r, 250))
    const fail = recordLoginFailure(ip)
    return NextResponse.json(
      { error: "Invalid password", remaining: fail.remaining, retryAfterSec: fail.retryAfterSec },
      { status: fail.blocked ? 429 : 401, headers: noStore }
    )
  }

  const valid = await verifyCurrentPasswordWithStore(password)
  if (!valid) {
    await new Promise((r) => setTimeout(r, 250))
    const fail = recordLoginFailure(ip)
    return NextResponse.json(
      {
        error: fail.blocked ? "Too many failed attempts" : "Invalid password",
        remaining: fail.remaining,
        retryAfterSec: fail.retryAfterSec,
      },
      {
        status: fail.blocked ? 429 : 401,
        headers: fail.blocked ? { ...noStore, "Retry-After": String(fail.retryAfterSec) } : noStore,
      }
    )
  }

  clearLoginFailures(ip)
  const token = await createSessionToken()
  if (!token) {
    return NextResponse.json({ error: "Session initialization failed" }, { status: 500, headers: noStore })
  }

  const res = NextResponse.json({ ok: true }, { status: 200, headers: noStore })
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(req),
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  })
  return res
}
