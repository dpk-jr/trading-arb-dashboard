import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import { cookies } from "next/headers"
import type { AccountConfig, VenueId } from "./types"
import { MONITORED_ACCOUNTS, VENUE_META, shortAddr } from "./venues"

export const WALLETS_COOKIE_NAME = "arb_wallets"
export const WALLETS_COOKIE_MAX_AGE = 60 * 60 * 24 * 365 // 1 year

const VALID_VENUES = new Set<VenueId>(["lighter-core", "lighter-rh", "txflow", "arcus", "tradexyz"])
const ETH_ADDR_RE = /^0x[a-fA-F0-9]{40}$/
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/

type CompactWallet = {
  i: string
  v: VenueId
  a: string
  l?: string
  c?: string
}

function getSecret(): string | null {
  const secret = process.env.AUTH_SESSION_SECRET
  return secret && secret.length >= 32 ? secret : null
}

function signPayload(payloadB64: string, secret: string): string {
  return createHmac("sha256", secret).update(payloadB64).digest("base64url")
}

export function normalizeWalletConfig(raw: {
  id?: unknown
  venue?: unknown
  address?: unknown
  label?: unknown
  color?: unknown
}): AccountConfig | null {
  if (typeof raw.venue !== "string" || !VALID_VENUES.has(raw.venue as VenueId)) return null
  if (typeof raw.address !== "string") return null
  const addr = raw.address.trim()
  if (!ETH_ADDR_RE.test(addr)) return null

  const venue = raw.venue as VenueId
  const meta = VENUE_META[venue]
  const id =
    typeof raw.id === "string" && /^[a-zA-Z0-9_-]{2,40}$/.test(raw.id)
      ? raw.id
      : `w-${randomUUID().slice(0, 8)}`

  const rawLabel = typeof raw.label === "string" ? raw.label.trim().slice(0, 48) : ""
  const shortAddress = shortAddr(addr)
  const label = rawLabel || `${meta.shortLabel} · ${shortAddress}`
  const color = typeof raw.color === "string" && HEX_COLOR_RE.test(raw.color) ? raw.color : meta.color

  return {
    id,
    venue,
    venueLabel: meta.label,
    address: addr,
    shortAddress,
    label,
    color,
  }
}

export function validateWalletInput(input: {
  venue?: unknown
  address?: unknown
  label?: unknown
  color?: unknown
}): { ok: true; venue: VenueId; address: string; label: string; color: string } | { ok: false; error: string } {
  if (typeof input.venue !== "string" || !VALID_VENUES.has(input.venue as VenueId)) {
    return { ok: false, error: "Invalid venue" }
  }
  if (typeof input.address !== "string" || !ETH_ADDR_RE.test(input.address.trim())) {
    return { ok: false, error: "Invalid EVM wallet address (0x + 40 hex chars)" }
  }
  const venue = input.venue as VenueId
  const meta = VENUE_META[venue]
  const address = input.address.trim()
  const rawLabel = typeof input.label === "string" ? input.label.trim() : ""
  if (rawLabel.length > 48) {
    return { ok: false, error: "Label must be 48 characters or less" }
  }
  const label = rawLabel || `${meta.shortLabel} · ${shortAddr(address)}`
  const color = typeof input.color === "string" && HEX_COLOR_RE.test(input.color) ? input.color : meta.color

  return { ok: true, venue, address, label, color }
}

export function serializeWalletsCookie(wallets: AccountConfig[]): string | null {
  const secret = getSecret()
  if (!secret) return null
  const compact: CompactWallet[] = wallets.slice(0, 24).map((w) => ({
    i: w.id,
    v: w.venue,
    a: w.address,
    l: w.label,
    c: w.color,
  }))
  const payloadB64 = Buffer.from(JSON.stringify(compact), "utf8").toString("base64url")
  const sig = signPayload(payloadB64, secret)
  return `${payloadB64}.${sig}`
}

export function parseWalletsCookie(raw: string | undefined | null): AccountConfig[] | null {
  if (!raw || typeof raw !== "string") return null
  const secret = getSecret()
  if (!secret) return null

  const dotIdx = raw.indexOf(".")
  if (dotIdx <= 0 || dotIdx !== raw.lastIndexOf(".")) return null

  const payloadB64 = raw.slice(0, dotIdx)
  const sigB64 = raw.slice(dotIdx + 1)
  if (!payloadB64 || !sigB64) return null

  const expected = Buffer.from(signPayload(payloadB64, secret), "utf8")
  const actual = Buffer.from(sigB64, "utf8")
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null
  }

  try {
    const decoded = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as unknown
    if (!Array.isArray(decoded)) return null
    const out: AccountConfig[] = []
    const seenIds = new Set<string>()
    for (const item of decoded) {
      if (!item || typeof item !== "object") continue
      const c = item as Partial<CompactWallet>
      const normalized = normalizeWalletConfig({
        id: c.i,
        venue: c.v,
        address: c.a,
        label: c.l,
        color: c.c,
      })
      if (!normalized || seenIds.has(normalized.id)) continue
      seenIds.add(normalized.id)
      out.push(normalized)
    }
    return out
  } catch {
    return null
  }
}

export async function resolveMonitoredWalletsFromCookies(): Promise<{
  wallets: AccountConfig[]
  isCustom: boolean
}> {
  try {
    const store = await cookies()
    const raw = store.get(WALLETS_COOKIE_NAME)?.value
    const parsed = parseWalletsCookie(raw)
    if (parsed !== null) {
      return { wallets: parsed, isCustom: true }
    }
  } catch {
    // Fallback outside request context
  }
  return { wallets: MONITORED_ACCOUNTS, isCustom: false }
}
