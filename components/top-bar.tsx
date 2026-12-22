"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { flushSync } from "react-dom"
import { useTheme } from "next-themes"
import { Bell, Download, HelpCircle, Menu, Moon, RefreshCw, Search, Sun } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import type { DashboardAlert } from "@/lib/types"
import { useLocale } from "./providers"
import { AdaptivePopover } from "./sheet"
import { FigmaImg, VRule, controlClass } from "./primitives"

const iconButtonClass = cn(controlClass, "size-[30px] justify-center px-0 max-md:size-10")
const subscribeNoop = () => () => {}

export function TopBar({
  query,
  onQuery,
  onExport,
  onOpenMenu,
  onRefresh,
  refreshing,
  autoRefresh,
  onToggleAutoRefresh,
  alerts,
}: {
  query: string
  onQuery: (q: string) => void
  onExport: () => void
  onOpenMenu: () => void
  onRefresh: () => void
  refreshing: boolean
  autoRefresh: boolean
  onToggleAutoRefresh: () => void
  alerts: DashboardAlert[]
}) {
  const { locale, setLocale, t } = useLocale()
  const { resolvedTheme, setTheme } = useTheme()
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  )
  const inputRef = useRef<HTMLInputElement>(null)
  const [mobileSearch, setMobileSearch] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target
      const typing = el instanceof Element && el.closest("input, textarea, [contenteditable=true]")
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        flushSync(() => setMobileSearch(true))
        inputRef.current?.focus()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const closeSearch = () => {
    onQuery("")
    setMobileSearch(false)
  }

  const isDark = mounted ? resolvedTheme === "dark" : true

  return (
    <header className="relative flex h-[63px] shrink-0 items-center justify-between gap-3 border-b border-(--as-line) bg-(--as-surface) px-4 max-md:gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <button type="button" aria-label="Open menu" onClick={onOpenMenu} className={cn(iconButtonClass, "lg:hidden")}>
          <Menu className="size-4" strokeWidth={1.9} />
        </button>
        <FigmaImg name="logo.svg" width={30} height={22} alt={t.brand} className="mx-1 lg:hidden" />

        <div
          className={cn(
            "items-center gap-2 md:static md:flex",
            mobileSearch ? "absolute inset-0 z-10 flex bg-(--as-surface) px-4" : "hidden"
          )}
        >
          <label
            className={cn(
              controlClass,
              "w-[260px] xl:w-[300px] min-w-0 cursor-text max-md:h-10 max-md:flex-1",
              "focus-within:shadow-[0px_1px_2px_0px_rgba(2,21,19,0.12),0px_0px_0px_1px_var(--as-blue),0px_0px_0px_4px_rgba(12,128,118,0.16)]"
            )}
          >
            <Search className="size-3.5 shrink-0 text-(--as-subtle)" strokeWidth={2} />
            <span className="flex min-w-0 flex-1 items-center px-[2px]">
              <input
                ref={inputRef}
                type="search"
                enterKeyHint="search"
                value={query}
                onChange={(e) => onQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    closeSearch()
                    e.currentTarget.blur()
                  }
                }}
                placeholder={t.searchPlaceholder}
                aria-label={t.searchLabel}
                className="w-full min-w-0 bg-transparent text-sm leading-none font-medium tracking-[-0.28px] text-(--as-ink) outline-none placeholder:text-(--as-placeholder) max-md:text-base [&::-webkit-search-cancel-button]:hidden"
              />
            </span>
            {query && (
              <button
                type="button"
                onClick={() => {
                  onQuery("")
                  inputRef.current?.focus()
                }}
                className="cursor-pointer rounded px-1 text-xs leading-none text-(--as-subtle) hover:text-(--as-ink) max-md:-my-2 max-md:py-3"
              >
                {t.clear}
              </button>
            )}
          </label>
          <button
            type="button"
            onClick={closeSearch}
            className="h-10 shrink-0 cursor-pointer px-1 text-sm font-medium text-(--as-accent-fg) md:hidden"
          >
            {t.cancel}
          </button>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          aria-label={t.searchLabel}
          aria-expanded={mobileSearch}
          onClick={() => {
            flushSync(() => setMobileSearch(true))
            inputRef.current?.focus()
          }}
          className={cn(iconButtonClass, "relative md:hidden")}
        >
          <Search className="size-4" strokeWidth={1.9} />
          {query && <span aria-hidden className="absolute top-2 right-2 size-1.5 rounded-full bg-(--as-blue)" />}
        </button>

        {/* Language Toggle EN / ID */}
        <div
          role="group"
          aria-label="Language"
          className="inline-flex h-[30px] items-center rounded-lg bg-(--as-sunken) p-0.5 shadow-(--as-shadow-control) max-md:h-10"
        >
          {(["en", "id"] as const).map((lang) => (
            <button
              key={lang}
              type="button"
              onClick={() => setLocale(lang)}
              className={cn(
                "cursor-pointer rounded-md px-2 py-1 text-xs font-semibold uppercase transition-colors",
                locale === lang
                  ? "bg-(--as-blue) text-white shadow-xs"
                  : "text-(--as-muted) hover:text-(--as-ink)"
              )}
            >
              {lang}
            </button>
          ))}
        </div>

        {/* Light / Dark Mode Toggle */}
        <button
          type="button"
          onClick={() => setTheme(isDark ? "light" : "dark")}
          aria-label={isDark ? t.themeLight : t.themeDark}
          title={isDark ? t.themeLight : t.themeDark}
          className={iconButtonClass}
        >
          {isDark ? <Sun className="size-3.5 text-(--as-mint)" strokeWidth={2} /> : <Moon className="size-3.5" strokeWidth={2} />}
        </button>

        {/* Live Sync */}
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label={t.refresh}
          className={cn(controlClass, "max-sm:w-10 max-sm:px-0 max-sm:justify-center")}
        >
          <RefreshCw className={cn("size-3.5", refreshing && "animate-spin text-(--as-accent-fg)")} strokeWidth={2} />
          <span className="max-sm:sr-only">{refreshing ? t.syncing : t.refresh}</span>
        </button>

        {/* Export CSV */}
        <button
          type="button"
          onClick={onExport}
          aria-label={t.exportCsv}
          className={cn(
            "as-chip flex h-[30px] [--as-chip-color:#07433F] cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 text-sm leading-none font-medium tracking-[-0.28px] text-[#C6FFFC] outline-none",
            "transition-[background-color] duration-[120ms] ease-out-strong",
            "[@media(hover:hover)]:hover:[--as-chip-color:#086057] active:[--as-chip-color:#021513]",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgba(12,128,118,0.5)]",
            "max-md:h-10 max-sm:w-10 max-sm:px-0"
          )}
        >
          <Download className="size-3.5" strokeWidth={2} />
          <span className="max-sm:sr-only">{t.exportCsv}</span>
        </button>

        <VRule className="max-md:hidden" />

        {/* Help & Settings */}
        <AdaptivePopover
          title={t.help}
          tooltip={t.help}
          className="w-64 gap-0 p-1.5"
          trigger={
            <button type="button" aria-label={t.help} className={iconButtonClass}>
              <HelpCircle className="size-4" strokeWidth={1.85} />
            </button>
          }
        >
          {(phone) => (
            <>
              {!phone && (
                <>
                  <p className="px-2 pt-1.5 pb-1 text-xs font-medium text-(--as-subtle)">{t.keyboardShortcuts}</p>
                  {[
                    [t.shortcutSearch, "/"],
                    [t.shortcutSidebar, "⌘ B"],
                    [t.shortcutClear, "Esc"],
                  ].map(([label, key]) => (
                    <div key={label} className="flex items-center justify-between rounded-md px-2 py-1.5 text-sm font-medium text-(--as-muted)">
                      {label}
                      <kbd className="rounded-[5px] bg-(--as-sunken) px-1.5 py-0.5 font-sans text-xs text-(--as-ink) shadow-(--as-shadow-control)">
                        {key}
                      </kbd>
                    </div>
                  ))}
                  <div className="my-1.5 h-px bg-(--as-line)" />
                </>
              )}
              <button
                type="button"
                onClick={onToggleAutoRefresh}
                className="flex w-full cursor-pointer items-center justify-between rounded-md px-2 py-2 text-left text-sm font-medium text-(--as-muted) hover:bg-(--as-sunken) hover:text-(--as-ink)"
              >
                <span>{t.autoRefresh}</span>
                <span className={cn("text-xs font-semibold", autoRefresh ? "text-(--as-green)" : "text-(--as-subtle)")}>
                  {autoRefresh ? "ON" : "OFF"}
                </span>
              </button>
            </>
          )}
        </AdaptivePopover>

        <Notifications alerts={alerts} />
      </div>
    </header>
  )
}

function Notifications({ alerts }: { alerts: DashboardAlert[] }) {
  const { locale, t } = useLocale()
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set())
  const unreadCount = alerts.filter((a) => !readIds.has(a.id)).length

  const markAll = (
    <button
      type="button"
      disabled={unreadCount === 0}
      onClick={() => {
        setReadIds(new Set(alerts.map((a) => a.id)))
        toast.success(t.allReadToast)
      }}
      className="cursor-pointer text-xs font-medium text-(--as-accent-fg) hover:underline disabled:cursor-default disabled:text-(--as-subtle) disabled:no-underline max-md:-mr-2 max-md:px-2 max-md:py-3 max-md:text-sm"
    >
      {t.markAllRead}
    </button>
  )

  return (
    <AdaptivePopover
      title={t.notifications}
      tooltip={t.notifications}
      className="w-80 gap-0 p-1.5"
      action={markAll}
      trigger={
        <button type="button" aria-label={t.notifications} className={cn(iconButtonClass, "relative")}>
          <Bell className="size-4" strokeWidth={1.85} />
          {unreadCount > 0 && <span aria-hidden className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-(--as-blue)" />}
        </button>
      }
    >
      {(phone) => (
        <>
          {!phone && (
            <div className="flex items-center justify-between px-2 pt-1.5 pb-1">
              <p className="text-xs font-medium text-(--as-subtle)">{t.notifications}</p>
              {markAll}
            </div>
          )}
          {alerts.length === 0 ? (
            <p className="px-2 py-4 text-center text-xs text-(--as-muted)">{t.noAlerts}</p>
          ) : (
            alerts.map((n) => {
              const isUnread = !readIds.has(n.id)
              return (
                <div key={n.id} className="flex flex-col gap-1 rounded-md px-2 py-2 hover:bg-(--as-sunken) max-md:py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-(--as-ink)">
                      {isUnread && <span aria-hidden className="size-1.5 shrink-0 self-center rounded-full bg-(--as-blue)" />}
                      <span className="truncate">{locale === "id" ? n.titleId : n.titleEn}</span>
                    </span>
                    <span className="shrink-0 text-xs text-(--as-subtle)">{n.time}</span>
                  </div>
                  <span className="text-xs leading-snug text-(--as-muted)">{locale === "id" ? n.bodyId : n.bodyEn}</span>
                </div>
              )
            })
          )}
        </>
      )}
    </AdaptivePopover>
  )
}
