import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto"

export function createScryptHash(password: string): string {
  const salt = randomBytes(16).toString("hex")
  const derived = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex")
  return `scrypt:${salt}:${derived}`
}

export function isAuthConfigured(): boolean {
  const hasSecret = typeof process.env.AUTH_SESSION_SECRET === "string" && process.env.AUTH_SESSION_SECRET.length >= 32
  const hash = process.env.DASHBOARD_PASSWORD_HASH
  const hasHash = typeof hash === "string" && (hash.startsWith("scrypt:") || hash.startsWith("scrypt$"))
  const hasPlain = typeof process.env.DASHBOARD_PASSWORD === "string" && process.env.DASHBOARD_PASSWORD.length > 0
  return hasSecret && (hasHash || hasPlain)
}

export function verifyDashboardPassword(input: string): boolean {
  if (typeof input !== "string" || input.length === 0 || input.length > 256) return false

  const storedHash = process.env.DASHBOARD_PASSWORD_HASH
  if (storedHash && (storedHash.startsWith("scrypt:") || storedHash.startsWith("scrypt$"))) {
    const sep = storedHash.startsWith("scrypt:") ? ":" : "$"
    const parts = storedHash.split(sep)
    if (parts.length !== 3) return false
    const [, salt, hexKey] = parts
    if (!salt || !hexKey || hexKey.length !== 128) return false
    try {
      const expected = Buffer.from(hexKey, "hex")
      const actual = scryptSync(input, salt, 64, { N: 16384, r: 8, p: 1 })
      if (expected.length !== actual.length) return false
      return timingSafeEqual(expected, actual)
    } catch {
      return false
    }
  }

  const plainEnv = process.env.DASHBOARD_PASSWORD
  if (plainEnv && plainEnv.length > 0) {
    const a = createHash("sha256").update(input).digest()
    const b = createHash("sha256").update(plainEnv).digest()
    return timingSafeEqual(a, b)
  }

  return false
}

function normalizeLocalHost(h: string): string {
  return h.replace(/^127\.0\.0\.1(?=:|$)/, "localhost").replace(/^\[::1\](?=:|$)/, "localhost")
}

export function verifySameOrigin(req: Request): boolean {
  const candidates = new Set<string>()
  const host = req.headers.get("host")
  const xfHost = req.headers.get("x-forwarded-host")
  if (host) candidates.add(normalizeLocalHost(host.split(",")[0].trim()))
  if (xfHost) candidates.add(normalizeLocalHost(xfHost.split(",")[0].trim()))
  try {
    candidates.add(normalizeLocalHost(new URL(req.url).host))
  } catch {}

  if (candidates.size === 0) return false

  const origin = req.headers.get("origin")
  const referer = req.headers.get("referer")
  const fetchSite = req.headers.get("sec-fetch-site")

  if (origin && origin !== "null") {
    try {
      const parsed = normalizeLocalHost(new URL(origin).host)
      if (candidates.has(parsed)) return true
      console.warn("[auth origin mismatch]", { origin: parsed, candidates: [...candidates], fetchSite })
      return false
    } catch {
      console.warn("[auth origin parse error]", { origin, candidates: [...candidates] })
      return false
    }
  }

  if (referer) {
    try {
      const parsed = normalizeLocalHost(new URL(referer).host)
      if (candidates.has(parsed)) return true
      console.warn("[auth referer mismatch]", { referer: parsed, candidates: [...candidates], fetchSite })
      return false
    } catch {
      return false
    }
  }

  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    console.warn("[auth fetchSite rejected]", { fetchSite, origin, candidates: [...candidates] })
    return false
  }
  return true
}

export function isSecureRequest(req: Request): boolean {
  const proto = req.headers.get("x-forwarded-proto")
  if (proto) return proto.split(",")[0].trim() === "https"
  return req.url.startsWith("https://") || process.env.VERCEL === "1"
}
