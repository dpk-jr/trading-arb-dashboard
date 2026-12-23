import { randomUUID } from "node:crypto"
import { cookies } from "next/headers"
import { NextResponse, type NextRequest } from "next/server"
import { isSecureRequest, verifySameOrigin } from "@/lib/auth"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session"
import type { AccountConfig } from "@/lib/types"
import { MONITORED_ACCOUNTS, VENUE_META, shortAddr } from "@/lib/venues"
import {
  resolveMonitoredWalletsFromCookies,
  serializeWalletsCookie,
  validateWalletInput,
  WALLETS_COOKIE_MAX_AGE,
  WALLETS_COOKIE_NAME,
} from "@/lib/wallet-store"

export const dynamic = "force-dynamic"

const noStore = { "Cache-Control": "private, no-store, max-age=0" }

async function requireAuth() {
  const store = await cookies()
  const token = store.get(SESSION_COOKIE_NAME)?.value
  return verifySessionToken(token)
}

function setWalletsCookie(res: NextResponse, req: Request, wallets: AccountConfig[]) {
  const signed = serializeWalletsCookie(wallets)
  if (!signed) return false
  res.cookies.set({
    name: WALLETS_COOKIE_NAME,
    value: signed,
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(req),
    path: "/",
    maxAge: WALLETS_COOKIE_MAX_AGE,
  })
  return true
}

export async function GET() {
  const session = await requireAuth()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noStore })
  }
  const { wallets, isCustom } = await resolveMonitoredWalletsFromCookies()
  return NextResponse.json({ wallets, isCustom }, { status: 200, headers: noStore })
}

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403, headers: noStore })
  }
  const session = await requireAuth()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noStore })
  }

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400, headers: noStore })
  }

  if (body.action === "reset") {
    const res = NextResponse.json({ wallets: MONITORED_ACCOUNTS, isCustom: false }, { status: 200, headers: noStore })
    res.cookies.set({
      name: WALLETS_COOKIE_NAME,
      value: "",
      httpOnly: true,
      sameSite: "lax",
      secure: isSecureRequest(req),
      path: "/",
      maxAge: 0,
    })
    return res
  }

  const valid = validateWalletInput({
    venue: body.venue,
    address: body.address,
    label: body.label,
    color: body.color,
  })
  if (!valid.ok) {
    return NextResponse.json({ error: valid.error }, { status: 400, headers: noStore })
  }

  const { wallets: current } = await resolveMonitoredWalletsFromCookies()
  if (current.length >= 24) {
    return NextResponse.json({ error: "Maximum 24 monitored wallets reached" }, { status: 400, headers: noStore })
  }

  const dup = current.some(
    (w) => w.venue === valid.venue && w.address.toLowerCase() === valid.address.toLowerCase()
  )
  if (dup) {
    return NextResponse.json({ error: "This wallet is already monitored on the selected venue" }, { status: 409, headers: noStore })
  }

  const meta = VENUE_META[valid.venue]
  const nextWallet: AccountConfig = {
    id: `w-${randomUUID().slice(0, 8)}`,
    venue: valid.venue,
    venueLabel: meta.label,
    address: valid.address,
    shortAddress: shortAddr(valid.address),
    label: valid.label,
    color: valid.color,
  }
  const updated = [...current, nextWallet]
  const res = NextResponse.json({ wallets: updated, isCustom: true, added: nextWallet }, { status: 201, headers: noStore })
  if (!setWalletsCookie(res, req, updated)) {
    return NextResponse.json({ error: "Session secret is not configured" }, { status: 500, headers: noStore })
  }
  return res
}

export async function PATCH(req: Request) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403, headers: noStore })
  }
  const session = await requireAuth()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noStore })
  }

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400, headers: noStore })
  }

  const id = typeof body.id === "string" ? body.id.trim() : ""
  if (!id) {
    return NextResponse.json({ error: "Wallet id is required" }, { status: 400, headers: noStore })
  }

  const valid = validateWalletInput({
    venue: body.venue,
    address: body.address,
    label: body.label,
    color: body.color,
  })
  if (!valid.ok) {
    return NextResponse.json({ error: valid.error }, { status: 400, headers: noStore })
  }

  const { wallets: current } = await resolveMonitoredWalletsFromCookies()
  const idx = current.findIndex((w) => w.id === id)
  if (idx < 0) {
    return NextResponse.json({ error: "Wallet not found" }, { status: 404, headers: noStore })
  }

  const dup = current.some(
    (w) => w.id !== id && w.venue === valid.venue && w.address.toLowerCase() === valid.address.toLowerCase()
  )
  if (dup) {
    return NextResponse.json({ error: "This wallet is already monitored on the selected venue" }, { status: 409, headers: noStore })
  }

  const meta = VENUE_META[valid.venue]
  const updatedWallet: AccountConfig = {
    id,
    venue: valid.venue,
    venueLabel: meta.label,
    address: valid.address,
    shortAddress: shortAddr(valid.address),
    label: valid.label,
    color: valid.color,
  }
  const updated = current.map((w) => (w.id === id ? updatedWallet : w))
  const res = NextResponse.json({ wallets: updated, isCustom: true, updated: updatedWallet }, { status: 200, headers: noStore })
  if (!setWalletsCookie(res, req, updated)) {
    return NextResponse.json({ error: "Session secret is not configured" }, { status: 500, headers: noStore })
  }
  return res
}

export async function DELETE(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403, headers: noStore })
  }
  const session = await requireAuth()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noStore })
  }

  let id = req.nextUrl.searchParams.get("id")?.trim() ?? ""
  if (!id) {
    try {
      const body = (await req.json()) as Record<string, unknown>
      if (typeof body.id === "string") id = body.id.trim()
    } catch {}
  }

  if (!id) {
    return NextResponse.json({ error: "Wallet id is required" }, { status: 400, headers: noStore })
  }

  const { wallets: current } = await resolveMonitoredWalletsFromCookies()
  const exists = current.some((w) => w.id === id)
  if (!exists) {
    return NextResponse.json({ error: "Wallet not found" }, { status: 404, headers: noStore })
  }

  const updated = current.filter((w) => w.id !== id)
  const res = NextResponse.json({ wallets: updated, isCustom: true }, { status: 200, headers: noStore })
  if (!setWalletsCookie(res, req, updated)) {
    return NextResponse.json({ error: "Session secret is not configured" }, { status: 500, headers: noStore })
  }
  return res
}
