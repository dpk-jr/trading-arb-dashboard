export const SESSION_COOKIE_NAME = "arb_session"
export const SESSION_TTL_SECONDS = 60 * 60 * 12 // 12 hours

type SessionPayload = {
  sub: "desk-admin"
  iat: number
  exp: number
  jti: string
}

function getSecret(): string | null {
  const secret = process.env.AUTH_SESSION_SECRET
  if (!secret || secret.length < 32) return null
  return secret
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = ""
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i])
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function fromBase64Url(str: string): Uint8Array | null {
  try {
    const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4)
    const bin = atob(padded)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i)
    }
    return out
  } catch {
    return null
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const enc = new TextEncoder()
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ])
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i]
  }
  return diff === 0
}

export async function createSessionToken(): Promise<string | null> {
  const secret = getSecret()
  if (!secret) return null

  const now = Math.floor(Date.now() / 1000)
  const nonceBytes = new Uint8Array(16)
  crypto.getRandomValues(nonceBytes)

  const payload: SessionPayload = {
    sub: "desk-admin",
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
    jti: toBase64Url(nonceBytes),
  }

  const enc = new TextEncoder()
  const payloadB64 = toBase64Url(enc.encode(JSON.stringify(payload)))
  const key = await importHmacKey(secret)
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(payloadB64))
  const sigB64 = toBase64Url(new Uint8Array(sigBuf))
  return `${payloadB64}.${sigB64}`
}

export async function verifySessionToken(token: string | undefined | null): Promise<SessionPayload | null> {
  if (!token || typeof token !== "string") return null
  const secret = getSecret()
  if (!secret) return null

  const dotIdx = token.indexOf(".")
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf(".")) return null

  const payloadB64 = token.slice(0, dotIdx)
  const sigB64 = token.slice(dotIdx + 1)
  if (!payloadB64 || !sigB64) return null

  const sigBytes = fromBase64Url(sigB64)
  if (!sigBytes) return null

  const enc = new TextEncoder()
  const key = await importHmacKey(secret)
  const expectedBuf = await crypto.subtle.sign("HMAC", key, enc.encode(payloadB64))
  const expectedBytes = new Uint8Array(expectedBuf)

  if (!constantTimeEqual(sigBytes, expectedBytes)) return null

  const payloadBytes = fromBase64Url(payloadB64)
  if (!payloadBytes) return null

  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as Partial<SessionPayload>
    const now = Math.floor(Date.now() / 1000)
    if (parsed.sub !== "desk-admin") return null
    if (typeof parsed.exp !== "number" || parsed.exp <= now) return null
    if (typeof parsed.iat !== "number" || parsed.iat > now + 60) return null
    return parsed as SessionPayload
  } catch {
    return null
  }
}
