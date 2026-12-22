"use client"

import { useEffect } from "react"
import { RefreshCw } from "lucide-react"

export default function GlobalAppError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error("[dashboard error]", error?.message)
  }, [error])

  return (
    <div className="assetora flex min-h-dvh flex-col items-center justify-center bg-(--as-bg) px-6 text-center">
      <div className="flex max-w-sm flex-col items-center gap-4 rounded-xl bg-(--as-surface) p-6 shadow-(--as-shadow-card)">
        <h2 className="text-base font-medium text-(--as-ink)">Dashboard interrupted</h2>
        <p className="text-xs leading-5 text-(--as-muted)">
          A temporary network or rendering hiccup occurred. Reload to reconnect cleanly.
        </p>
        {error?.message && (
          <p className="as-mono max-w-full break-words rounded-md bg-(--as-sunken) px-2.5 py-1.5 text-[11px] text-(--as-subtle)">
            {error.message.slice(0, 140)}
          </p>
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-(--as-primary-bg) px-4 text-xs font-medium text-(--as-primary-fg) hover:bg-(--as-primary-bg-hover)"
          >
            <RefreshCw className="size-3.5" strokeWidth={1.5} />
            Try again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-9 cursor-pointer items-center rounded-lg bg-(--as-surface) px-3 text-xs font-medium text-(--as-muted) shadow-(--as-shadow-control) hover:bg-(--as-sunken) hover:text-(--as-ink)"
          >
            Reload page
          </button>
        </div>
      </div>
    </div>
  )
}
