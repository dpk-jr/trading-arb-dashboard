type AttemptRecord = {
  count: number
  firstAt: number
  blockedUntil: number
}

const MAX_ATTEMPTS = 5
const WINDOW_MS = 15 * 60 * 1000 // 15 minutes
const LOCKOUT_MS = 15 * 60 * 1000 // 15 minutes
const MAX_ENTRIES = 5000

const store = new Map<string, AttemptRecord>()

function pruneExpired(now: number) {
  if (store.size < MAX_ENTRIES) return
  for (const [key, rec] of store.entries()) {
    if (rec.blockedUntil < now && now - rec.firstAt > WINDOW_MS) {
      store.delete(key)
    }
  }
}

export function getClientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for")
  if (xff) {
    const first = xff.split(",")[0]?.trim()
    if (first) return first.slice(0, 64)
  }
  const realIp = req.headers.get("x-real-ip")?.trim()
  if (realIp) return realIp.slice(0, 64)
  return "local"
}

export function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now()
  pruneExpired(now)

  const rec = store.get(ip)
  if (!rec) return { allowed: true, retryAfterSec: 0 }

  if (rec.blockedUntil > now) {
    return {
      allowed: false,
      retryAfterSec: Math.ceil((rec.blockedUntil - now) / 1000),
    }
  }

  if (now - rec.firstAt > WINDOW_MS) {
    store.delete(ip)
    return { allowed: true, retryAfterSec: 0 }
  }

  return { allowed: true, retryAfterSec: 0 }
}

export function recordLoginFailure(ip: string): { blocked: boolean; remaining: number; retryAfterSec: number } {
  const now = Date.now()
  const existing = store.get(ip)

  if (!existing || now - existing.firstAt > WINDOW_MS) {
    store.set(ip, { count: 1, firstAt: now, blockedUntil: 0 })
    return { blocked: false, remaining: MAX_ATTEMPTS - 1, retryAfterSec: 0 }
  }

  const nextCount = existing.count + 1
  if (nextCount >= MAX_ATTEMPTS) {
    const blockedUntil = now + LOCKOUT_MS
    store.set(ip, { count: nextCount, firstAt: existing.firstAt, blockedUntil })
    return { blocked: true, remaining: 0, retryAfterSec: Math.ceil(LOCKOUT_MS / 1000) }
  }

  store.set(ip, { count: nextCount, firstAt: existing.firstAt, blockedUntil: 0 })
  return { blocked: false, remaining: MAX_ATTEMPTS - nextCount, retryAfterSec: 0 }
}

export function clearLoginFailures(ip: string): void {
  store.delete(ip)
}
