"use client"

import { useState, type FormEvent } from "react"
import { Copy, Eye, EyeOff, KeyRound, Loader2, Wallet } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { useLocale } from "./providers"
import { controlClass } from "./primitives"
import { AdaptiveModal } from "./sheet"

export function SettingsDialog({
  open,
  onOpenChange,
  onOpenWallets,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenWallets: () => void
}) {
  const { t } = useLocale()
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [showCurrent, setShowCurrent] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [error, setError] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [generatedHash, setGeneratedHash] = useState<string | null>(null)

  const resetForm = () => {
    setCurrentPassword("")
    setNewPassword("")
    setConfirmPassword("")
    setError("")
    setGeneratedHash(null)
  }

  const handleOpenChange = (next: boolean) => {
    if (!next) resetForm()
    onOpenChange(next)
  }

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!currentPassword) {
      setError(t.currentPassword)
      return
    }
    if (newPassword.length < 8) {
      setError(t.passwordMinError)
      return
    }
    if (newPassword !== confirmPassword) {
      setError(t.passwordMismatchError)
      return
    }

    setError("")
    setSubmitting(true)
    try {
      const res = await fetch("/api/settings/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      })
      const json = (await res.json()) as {
        ok?: boolean
        persisted?: boolean
        storage?: string
        generatedHash?: string
        error?: string
      }

      if (!res.ok || !json.ok) {
        setError(json.error || "Failed to update password")
        return
      }

      if (json.persisted) {
        toast.success(t.passwordUpdated, {
          description: json.storage === "env-local" ? t.passwordSavedEnv : t.passwordSavedRemote,
        })
        resetForm()
        onOpenChange(false)
      } else if (json.generatedHash) {
        setGeneratedHash(json.generatedHash)
        setCurrentPassword("")
        setNewPassword("")
        setConfirmPassword("")
        toast.success(t.passwordUpdated)
      }
    } catch {
      setError("Network error while updating password")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AdaptiveModal
      title={t.settingsTitle}
      open={open}
      onOpenChange={handleOpenChange}
      footer={
        <>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleOpenChange(false)}
            className={cn(controlClass, "flex-1 justify-center md:flex-none md:px-4")}
          >
            {t.cancel}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit()}
            className="flex h-9 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-(--as-primary-bg) px-4 text-sm font-medium text-(--as-primary-fg) transition-colors hover:bg-(--as-primary-bg-hover) disabled:opacity-60 md:flex-none"
          >
            {submitting && <Loader2 className="size-4 animate-spin" />}
            <span>{submitting ? t.saving : t.save}</span>
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3.5">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-(--as-sunken) text-(--as-accent-fg)">
              <KeyRound className="size-4" strokeWidth={1.5} />
            </div>
            <div>
              <h3 className="text-sm font-medium text-(--as-ink)">{t.changePasswordTitle}</h3>
              <p className="text-xs text-(--as-muted)">{t.changePasswordDesc}</p>
            </div>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-(--as-muted)">{t.currentPassword}</span>
            <div className="relative">
              <input
                type={showCurrent ? "text" : "password"}
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value)
                  if (error) setError("")
                }}
                autoComplete="current-password"
                className={cn(
                  "h-10 w-full rounded-lg border border-(--as-line) bg-(--as-bg) pr-10 pl-3 text-sm text-(--as-ink) outline-none",
                  "focus:border-(--as-accent-fg) focus:ring-1 focus:ring-(--as-accent-fg)"
                )}
              />
              <button
                type="button"
                aria-label="Toggle current password"
                onClick={() => setShowCurrent((v) => !v)}
                className="absolute inset-y-0 right-0 flex w-10 cursor-pointer items-center justify-center text-(--as-subtle) hover:text-(--as-ink)"
              >
                {showCurrent ? <EyeOff className="size-4" strokeWidth={1.5} /> : <Eye className="size-4" strokeWidth={1.5} />}
              </button>
            </div>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-(--as-muted)">{t.newPassword}</span>
            <div className="relative">
              <input
                type={showNew ? "text" : "password"}
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value)
                  if (error) setError("")
                }}
                autoComplete="new-password"
                className={cn(
                  "h-10 w-full rounded-lg border border-(--as-line) bg-(--as-bg) pr-10 pl-3 text-sm text-(--as-ink) outline-none",
                  "focus:border-(--as-accent-fg) focus:ring-1 focus:ring-(--as-accent-fg)"
                )}
              />
              <button
                type="button"
                aria-label="Toggle new password"
                onClick={() => setShowNew((v) => !v)}
                className="absolute inset-y-0 right-0 flex w-10 cursor-pointer items-center justify-center text-(--as-subtle) hover:text-(--as-ink)"
              >
                {showNew ? <EyeOff className="size-4" strokeWidth={1.5} /> : <Eye className="size-4" strokeWidth={1.5} />}
              </button>
            </div>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-(--as-muted)">{t.confirmNewPassword}</span>
            <input
              type={showNew ? "text" : "password"}
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value)
                if (error) setError("")
              }}
              autoComplete="new-password"
              className={cn(
                "h-10 w-full rounded-lg border border-(--as-line) bg-(--as-bg) px-3 text-sm text-(--as-ink) outline-none",
                "focus:border-(--as-accent-fg) focus:ring-1 focus:ring-(--as-accent-fg)"
              )}
            />
          </label>

          {error && <p className="text-xs font-medium text-(--as-red)">{error}</p>}

          {generatedHash && (
            <div className="flex flex-col gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
              <p className="leading-relaxed text-(--as-ink)">{t.passwordReadonlyNotice}</p>
              <div className="flex items-center justify-between gap-2 rounded bg-(--as-surface) px-2.5 py-2">
                <code className="as-mono min-w-0 flex-1 truncate text-[11px] text-(--as-ink)">
                  {generatedHash}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(generatedHash).catch(() => {})
                    toast.success(t.hashCopied)
                  }}
                  className={cn(controlClass, "h-7 shrink-0 gap-1 px-2 text-xs")}
                >
                  <Copy className="size-3" strokeWidth={1.5} />
                  <span>{t.copyHash}</span>
                </button>
              </div>
            </div>
          )}
        </form>

        <div className="flex items-center justify-between gap-3 border-t border-(--as-line) pt-4">
          <div className="flex items-center gap-2 text-xs text-(--as-muted)">
            <Wallet className="size-4 text-(--as-accent-fg)" strokeWidth={1.5} />
            <span>{t.manageWalletsHint}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              handleOpenChange(false)
              onOpenWallets()
            }}
            className={cn(controlClass, "h-8 shrink-0 px-3 text-xs font-medium text-(--as-accent-fg)")}
          >
            {t.openWalletsTab}
          </button>
        </div>
      </div>
    </AdaptiveModal>
  )
}
