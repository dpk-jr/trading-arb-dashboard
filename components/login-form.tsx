"use client"

import { useState, useSyncExternalStore, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { useTheme } from "next-themes"
import { Eye, EyeOff, Lock, Moon, Sun } from "lucide-react"
import { cn } from "@/lib/utils"
import { useLocale } from "./providers"
import { controlClass } from "./primitives"
import { BrandMark } from "./sidebar"

const subscribeNoop = () => () => {}

const COPY = {
  en: {
    title: "Sign in",
    subtitle: "Enter the desk password to view live positions, PnL, and arbitrage spreads.",
    passwordLabel: "Password",
    passwordPlaceholder: "Enter password",
    submit: "Continue",
    submitting: "Verifying",
    wrongPassword: "Incorrect password",
    attemptsLeft: (n: number) => `${n} ${n === 1 ? "attempt" : "attempts"} remaining`,
    rateLimited: (sec: number) => `Too many attempts. Try again in ${Math.ceil(sec / 60)}m.`,
    configError: "Server auth is not configured.",
    networkError: "Unable to reach server.",
  },
  id: {
    title: "Masuk",
    subtitle: "Masukkan password desk untuk melihat posisi, PnL, dan spread arbitrase.",
    passwordLabel: "Password",
    passwordPlaceholder: "Masukkan password",
    submit: "Lanjutkan",
    submitting: "Memverifikasi",
    wrongPassword: "Password salah",
    attemptsLeft: (n: number) => `Sisa ${n} percobaan`,
    rateLimited: (sec: number) => `Terlalu banyak percobaan. Coba lagi dalam ${Math.ceil(sec / 60)} menit.`,
    configError: "Autentikasi server belum dikonfigurasi.",
    networkError: "Tidak dapat terhubung ke server.",
  },
} as const

export function LoginForm() {
  const router = useRouter()
  const { locale, setLocale } = useLocale()
  const { resolvedTheme, setTheme } = useTheme()
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  )

  const [password, setPassword] = useState("")
  const [showPw, setShowPw] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const copy = COPY[locale]
  const isDark = mounted ? resolvedTheme === "dark" : false

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!password || loading) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      })
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        remaining?: number
        retryAfterSec?: number
      }
      if (res.ok) {
        router.replace("/")
        router.refresh()
        return
      }
      if (res.status === 429) {
        setError(copy.rateLimited(json.retryAfterSec ?? 900))
      } else if (res.status === 503) {
        setError(copy.configError)
      } else if (res.status === 403) {
        setError("Request origin rejected (403)")
      } else {
        const suffix = typeof json.remaining === "number" ? ` · ${copy.attemptsLeft(json.remaining)}` : ""
        setError(`${copy.wrongPassword}${suffix}`)
      }
    } catch {
      setError(copy.networkError)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="assetora flex min-h-dvh flex-col justify-between bg-(--as-bg) px-6 py-6">
      {/* Top minimal bar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <BrandMark />
          <span className="text-base font-medium text-(--as-ink)">Trading Arb</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex h-8 items-center rounded-lg bg-(--as-sunken) p-0.5 shadow-(--as-shadow-control)">
            {(["en", "id"] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => setLocale(lang)}
                className={cn(
                  "cursor-pointer rounded-md px-2 py-1 text-xs font-medium uppercase transition-colors",
                  locale === lang ? "bg-(--as-surface) text-(--as-ink) shadow-xs" : "text-(--as-subtle) hover:text-(--as-ink)"
                )}
              >
                {lang}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setTheme(isDark ? "light" : "dark")}
            aria-label="Toggle theme"
            className={cn(controlClass, "size-8 justify-center px-0")}
          >
            {isDark ? <Sun className="size-4" strokeWidth={1.5} /> : <Moon className="size-4" strokeWidth={1.5} />}
          </button>
        </div>
      </div>

      {/* Centered flat login card */}
      <main className="mx-auto flex w-full max-w-sm flex-col gap-6 rounded-xl bg-(--as-surface) p-6 shadow-(--as-shadow-card)">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <Lock className="size-4 text-(--as-muted)" strokeWidth={1.5} />
            <h1 className="text-lg font-medium text-(--as-ink)">{copy.title}</h1>
          </div>
          <p className="text-sm leading-5 text-(--as-muted)">{copy.subtitle}</p>
        </div>

        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <label className="flex flex-col gap-2">
            <span className="text-xs font-medium text-(--as-muted)">{copy.passwordLabel}</span>
            <div
              className={cn(
                "flex h-10 items-center gap-2 rounded-lg bg-(--as-surface) px-3 shadow-(--as-shadow-control)",
                "focus-within:shadow-[0_0_0_2px_var(--as-accent-fg)]"
              )}
            >
              <input
                type={showPw ? "text" : "password"}
                autoComplete="current-password"
                autoFocus
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={copy.passwordPlaceholder}
                className="w-full min-w-0 bg-transparent text-sm text-(--as-ink) outline-none placeholder:text-(--as-placeholder)"
              />
              <button
                type="button"
                onClick={() => setShowPw((s) => !s)}
                aria-label={showPw ? "Hide password" : "Show password"}
                className="cursor-pointer text-(--as-subtle) hover:text-(--as-ink)"
              >
                {showPw ? <EyeOff className="size-4" strokeWidth={1.5} /> : <Eye className="size-4" strokeWidth={1.5} />}
              </button>
            </div>
          </label>

          {error && (
            <p role="alert" className="rounded-lg bg-(--as-red)/10 px-3 py-2 text-xs font-medium text-(--as-red)">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading || !password}
            className={cn(
              "flex h-10 w-full cursor-pointer items-center justify-center rounded-lg bg-(--as-primary-bg) text-sm font-medium text-(--as-primary-fg) outline-none",
              "transition-[background-color,transform,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98]",
              "[@media(hover:hover)]:hover:bg-(--as-primary-bg-hover) disabled:cursor-default disabled:opacity-50",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--as-accent-fg)"
            )}
          >
            {loading ? copy.submitting : copy.submit}
          </button>
        </form>
      </main>

      <div className="h-4" aria-hidden />
    </div>
  )
}
