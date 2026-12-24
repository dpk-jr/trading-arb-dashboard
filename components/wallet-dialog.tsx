"use client"

import { useState, type FormEvent } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import type { AccountConfig, VenueId } from "@/lib/types"
import { VENUE_META } from "@/lib/venues"
import { useLocale } from "./providers"
import { controlClass } from "./primitives"
import { AdaptiveModal } from "./sheet"

const VENUES: VenueId[] = ["lighter-core", "lighter-rh", "txflow", "arcus", "tradexyz"]
const ADDR_RE = /^0x[a-fA-F0-9]{40}$/

export function WalletFormModal({
  open,
  onOpenChange,
  initial,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: AccountConfig | null
  onSaved: (wallets: AccountConfig[]) => void
}) {
  const { t } = useLocale()
  const isEdit = Boolean(initial)
  const [venue, setVenue] = useState<VenueId>(initial?.venue ?? "lighter-core")
  const [address, setAddress] = useState(initial?.address ?? "")
  const [label, setLabel] = useState(initial?.label ?? "")
  const [error, setError] = useState("")
  const [submitting, setSubmitting] = useState(false)

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    const cleanAddr = address.trim()
    if (!ADDR_RE.test(cleanAddr)) {
      setError(t.walletAddrError)
      return
    }
    setError("")
    setSubmitting(true)
    try {
      const res = await fetch("/api/wallets", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(isEdit && initial ? { id: initial.id } : {}),
          venue,
          address: cleanAddr,
          label: label.trim(),
        }),
      })
      const json = (await res.json()) as { wallets?: AccountConfig[]; error?: string }
      if (!res.ok || !json.wallets) {
        setError(json.error || "Failed to save wallet")
        return
      }
      toast.success(isEdit ? t.walletUpdated : t.walletAdded)
      onSaved(json.wallets)
      onOpenChange(false)
    } catch {
      setError("Network error while saving wallet")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AdaptiveModal
      title={isEdit ? t.editWallet : t.addWallet}
      open={open}
      onOpenChange={onOpenChange}
      footer={
        <>
          <button
            type="button"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
            className={cn(controlClass, "flex-1 justify-center md:flex-none md:px-4")}
          >
            {t.cancel}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void submit()}
            className="flex h-9 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-(--as-primary-bg) px-4 text-sm font-medium text-(--as-primary-fg) transition-colors hover:bg-(--as-primary-bg-hover) disabled:opacity-60 md:flex-none"
          >
            {submitting && <Loader2 className="size-4 animate-spin" />}
            <span>{submitting ? t.saving : t.save}</span>
          </button>
        </>
      }
    >
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-(--as-muted)">{t.filterVenue}</span>
          <div className="grid grid-cols-2 gap-2">
            {VENUES.map((v) => {
              const meta = VENUE_META[v]
              const active = venue === v
              return (
                <button
                  key={v}
                  type="button"
                  onClick={() => setVenue(v)}
                  className={cn(
                    controlClass,
                    "h-9 justify-start gap-2 px-3 text-xs",
                    active && "bg-(--as-nav-active) text-(--as-ink) ring-1 ring-(--as-accent-fg)"
                  )}
                >
                  <span className="size-2 shrink-0 rounded-full" style={{ background: meta.color }} />
                  <span className="truncate">{meta.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-(--as-muted)">{t.walletAddress}</span>
          <input
            type="text"
            value={address}
            onChange={(e) => {
              setAddress(e.target.value)
              if (error) setError("")
            }}
            placeholder={t.walletAddressPlaceholder}
            spellCheck={false}
            autoCapitalize="none"
            autoComplete="off"
            className={cn(
              "as-mono h-10 w-full rounded-lg border border-(--as-line) bg-(--as-bg) px-3 text-sm text-(--as-ink) outline-none placeholder:text-(--as-placeholder)",
              "focus:border-(--as-accent-fg) focus:ring-1 focus:ring-(--as-accent-fg)"
            )}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-(--as-muted)">{t.walletLabel}</span>
          <input
            type="text"
            maxLength={48}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={t.walletLabelPlaceholder}
            className={cn(
              "h-10 w-full rounded-lg border border-(--as-line) bg-(--as-bg) px-3 text-sm text-(--as-ink) outline-none placeholder:text-(--as-placeholder)",
              "focus:border-(--as-accent-fg) focus:ring-1 focus:ring-(--as-accent-fg)"
            )}
          />
        </label>

        {error && <p className="text-xs font-medium text-(--as-red)">{error}</p>}
      </form>
    </AdaptiveModal>
  )
}

export function RemoveWalletModal({
  wallet,
  onOpenChange,
  onRemoved,
}: {
  wallet: AccountConfig | null
  onOpenChange: (open: boolean) => void
  onRemoved: (wallets: AccountConfig[]) => void
}) {
  const { t } = useLocale()
  const [removing, setRemoving] = useState(false)

  const handleConfirm = async () => {
    if (!wallet) return
    setRemoving(true)
    try {
      const res = await fetch(`/api/wallets?id=${encodeURIComponent(wallet.id)}`, {
        method: "DELETE",
      })
      const json = (await res.json()) as { wallets?: AccountConfig[]; error?: string }
      if (!res.ok || !json.wallets) {
        toast.error(json.error || "Failed to remove wallet")
        return
      }
      toast.success(t.walletRemoved)
      onRemoved(json.wallets)
      onOpenChange(false)
    } catch {
      toast.error("Network error while removing wallet")
    } finally {
      setRemoving(false)
    }
  }

  return (
    <AdaptiveModal
      title={t.confirmRemoveTitle}
      description={wallet ? t.confirmRemoveDesc(`${wallet.label} (${wallet.venueLabel})`) : undefined}
      open={Boolean(wallet)}
      onOpenChange={onOpenChange}
      footer={
        <>
          <button
            type="button"
            disabled={removing}
            onClick={() => onOpenChange(false)}
            className={cn(controlClass, "flex-1 justify-center md:flex-none md:px-4")}
          >
            {t.cancel}
          </button>
          <button
            type="button"
            disabled={removing}
            onClick={() => void handleConfirm()}
            className="flex h-9 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-(--as-red) px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60 md:flex-none"
          >
            {removing && <Loader2 className="size-4 animate-spin" />}
            <span>{t.removeWallet}</span>
          </button>
        </>
      }
    >
      {wallet && (
        <div className="rounded-lg border border-(--as-line) bg-(--as-sunken) p-3 text-xs">
          <p className="font-medium text-(--as-ink)">{wallet.label}</p>
          <p className="as-mono mt-1 break-all text-(--as-subtle)">{wallet.address}</p>
        </div>
      )}
    </AdaptiveModal>
  )
}
