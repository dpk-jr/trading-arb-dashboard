import { readFile, rename, writeFile } from "node:fs/promises"
import path from "node:path"
import { createScryptHash } from "./auth"

export type PasswordStorageMode = "kv" | "vercel-api" | "env-local" | "readonly-serverless"

const KV_HASH_KEY = "arb:dashboard_password_hash"

function getKvConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null
}

function getVercelApiConfig() {
  const token = process.env.VERCEL_API_TOKEN
  const projectId = process.env.VERCEL_PROJECT_ID
  const teamId = process.env.VERCEL_TEAM_ID
  return token && projectId ? { token, projectId, teamId } : null
}

export function getPasswordStorageMode(): PasswordStorageMode {
  if (getKvConfig()) return "kv"
  if (getVercelApiConfig()) return "vercel-api"
  if (process.env.VERCEL === "1" || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return "readonly-serverless"
  }
  return "env-local"
}

export async function getPersistedHashFromKv(): Promise<string | null> {
  const kv = getKvConfig()
  if (!kv) return null
  try {
    const res = await fetch(`${kv.url}/get/${encodeURIComponent(KV_HASH_KEY)}`, {
      headers: { Authorization: `Bearer ${kv.token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return null
    const body = (await res.json()) as { result?: unknown }
    return typeof body.result === "string" && body.result.startsWith("scrypt:") ? body.result : null
  } catch {
    return null
  }
}

async function saveHashToKv(hash: string): Promise<boolean> {
  const kv = getKvConfig()
  if (!kv) return false
  try {
    const res = await fetch(`${kv.url}/set/${encodeURIComponent(KV_HASH_KEY)}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${kv.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(hash),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    })
    return res.ok
  } catch {
    return false
  }
}

async function saveHashToVercelEnv(hash: string): Promise<boolean> {
  const cfg = getVercelApiConfig()
  if (!cfg) return false
  const qs = cfg.teamId ? `?teamId=${encodeURIComponent(cfg.teamId)}` : ""
  const base = `https://api.vercel.com/v10/projects/${encodeURIComponent(cfg.projectId)}/env`
  try {
    const listRes = await fetch(`${base}${qs}`, {
      headers: { Authorization: `Bearer ${cfg.token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    })
    if (!listRes.ok) return false
    const listJson = (await listRes.json()) as { envs?: Array<{ id: string; key: string }> }
    const existing = listJson.envs?.find((e) => e.key === "DASHBOARD_PASSWORD_HASH")

    if (existing) {
      const patchRes = await fetch(`${base}/${encodeURIComponent(existing.id)}${qs}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ value: hash }),
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      })
      return patchRes.ok
    }

    const createRes = await fetch(`${base}${qs}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        key: "DASHBOARD_PASSWORD_HASH",
        value: hash,
        type: "encrypted",
        target: ["production", "preview", "development"],
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    })
    return createRes.ok
  } catch {
    return false
  }
}

async function saveHashToEnvLocal(hash: string): Promise<boolean> {
  const envPath = path.join(process.cwd(), ".env.local")
  const tmpPath = path.join(process.cwd(), `.env.local.tmp.${process.pid}`)
  try {
    let content = ""
    try {
      content = await readFile(envPath, "utf8")
    } catch {
      content = ""
    }
    const line = `DASHBOARD_PASSWORD_HASH=${hash}`
    const lines = content ? content.split(/\r?\n/) : []
    const idx = lines.findIndex((l) => l.startsWith("DASHBOARD_PASSWORD_HASH="))
    if (idx >= 0) {
      lines[idx] = line
    } else {
      if (lines.length > 0 && lines[lines.length - 1] === "") {
        lines[lines.length - 1] = line
      } else {
        lines.push(line)
      }
    }
    // Remove plaintext fallback if present so hash takes precedence
    const cleaned = lines.filter((l) => !l.startsWith("DASHBOARD_PASSWORD="))
    await writeFile(tmpPath, cleaned.join("\n").replace(/\n*$/, "\n"), { mode: 0o600 })
    await rename(tmpPath, envPath)
    return true
  } catch {
    return false
  }
}

export async function updateDashboardPassword(newPlainPassword: string): Promise<{
  persisted: boolean
  storage: PasswordStorageMode
  generatedHash: string
}> {
  const generatedHash = createScryptHash(newPlainPassword)
  process.env.DASHBOARD_PASSWORD_HASH = generatedHash
  delete process.env.DASHBOARD_PASSWORD

  const mode = getPasswordStorageMode()
  if (mode === "kv") {
    const ok = await saveHashToKv(generatedHash)
    return { persisted: ok, storage: ok ? "kv" : "readonly-serverless", generatedHash }
  }
  if (mode === "vercel-api") {
    const ok = await saveHashToVercelEnv(generatedHash)
    return { persisted: ok, storage: ok ? "vercel-api" : "readonly-serverless", generatedHash }
  }
  if (mode === "env-local") {
    const ok = await saveHashToEnvLocal(generatedHash)
    return { persisted: ok, storage: ok ? "env-local" : "readonly-serverless", generatedHash }
  }

  return { persisted: false, storage: "readonly-serverless", generatedHash }
}

export async function verifyCurrentPasswordWithStore(input: string): Promise<boolean> {
  const kvHash = await getPersistedHashFromKv()
  if (kvHash) {
    process.env.DASHBOARD_PASSWORD_HASH = kvHash
  }
  const { verifyDashboardPassword } = await import("./auth")
  return verifyDashboardPassword(input)
}
