import { NextResponse } from "next/server"
import { isSecureRequest, verifySameOrigin } from "@/lib/auth"
import { SESSION_COOKIE_NAME } from "@/lib/session"

export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 })
  }

  const res = NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
  )
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(req),
    path: "/",
    maxAge: 0,
  })
  return res
}
