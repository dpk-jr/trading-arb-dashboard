import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { isSecureRequest, verifySameOrigin } from "@/lib/auth"
import {
  getPasswordStorageMode,
  updateDashboardPassword,
  verifyCurrentPasswordWithStore,
} from "@/lib/password-store"
import { checkLoginRateLimit, clearLoginFailures, getClientIp, recordLoginFailure } from "@/lib/rate-limit"
import { createSessionToken, SESSION_COOKIE_NAME, SESSION_TTL_SECONDS, verifySessionToken } from "@/lib/session"

export const dynamic = "force-dynamic"

const noStore = { "Cache-Control": "private, no-store, max-age=0" }

export async function GET() {
  const store = await cookies()
  const session = await verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value)
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noStore })
  }
  return NextResponse.json({ storageMode: getPasswordStorageMode() }, { status: 200, headers: noStore })
}

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403, headers: noStore })
  }

  const store = await cookies()
  const session = await verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value)
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noStore })
  }

  const rateKey = `pw:${getClientIp(req)}`
  const rate = checkLoginRateLimit(rateKey)
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many password attempts", retryAfterSec: rate.retryAfterSec },
      { status: 429, headers: { ...noStore, "Retry-After": String(rate.retryAfterSec) } }
    )
  }

  let body: { currentPassword?: unknown; newPassword?: unknown; confirmPassword?: unknown }
  try {
    body = (await req.json()) as typeof body
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400, headers: noStore })
  }

  const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : ""
  const newPassword = typeof body.newPassword === "string" ? body.newPassword : ""
  const confirmPassword = typeof body.confirmPassword === "string" ? body.confirmPassword : ""

  if (!currentPassword || currentPassword.length > 256) {
    return NextResponse.json({ error: "Current password is required" }, { status: 400, headers: noStore })
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    return NextResponse.json({ error: "New password must be 8-128 characters" }, { status: 400, headers: noStore })
  }
  if (newPassword !== confirmPassword) {
    return NextResponse.json({ error: "New password confirmation does not match" }, { status: 400, headers: noStore })
  }
  if (newPassword === currentPassword) {
    return NextResponse.json({ error: "New password must differ from current password" }, { status: 400, headers: noStore })
  }

  const currentOk = await verifyCurrentPasswordWithStore(currentPassword)
  if (!currentOk) {
    await new Promise((r) => setTimeout(r, 250))
    const fail = recordLoginFailure(rateKey)
    return NextResponse.json(
      { error: "Current password is incorrect", remaining: fail.remaining, retryAfterSec: fail.retryAfterSec },
      { status: fail.blocked ? 429 : 401, headers: noStore }
    )
  }

  clearLoginFailures(rateKey)
  const result = await updateDashboardPassword(newPassword)

  const newToken = await createSessionToken()
  const res = NextResponse.json(
    {
      ok: true,
      persisted: result.persisted,
      storage: result.storage,
      generatedHash: result.persisted ? undefined : result.generatedHash,
    },
    { status: 200, headers: noStore }
  )

  if (newToken) {
    res.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: newToken,
      httpOnly: true,
      sameSite: "lax",
      secure: isSecureRequest(req),
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    })
  }

  return res
}
