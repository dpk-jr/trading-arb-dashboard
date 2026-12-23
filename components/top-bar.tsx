"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { flushSync } from "react-dom"
import { useTheme } from "next-themes"
import { CalendarDays, Download, Eye, EyeOff, LogOut, Menu, Moon, Search, Sun } from "lucide-react"
import { cn } from "@/lib/utils"
import type { DashboardPayload } from "@/lib/types"
import { useLocale, usePrivacy, useTimezone } from "./providers"
import { AdaptivePopover } from "./sheet"
import { VRule, controlClass } from "./primitives"
import { BrandMark } from "./sidebar"
import { PnlCalendar, getLatestMonthPnl } from "./pnl-calendar"

const iconButtonClass = cn(controlClass, "size-8 justify-center px-0 max-md:size-10")
const subscribeNoop = () => () => {}

export function TopBar({
  data,
  query,
  onQuery,
  onExport,
  onOpenMenu,
  onSignOut,
}: {
  data: DashboardPayload
  query: string
  onQuery: (q: string) => void
  onExport: () => void
  onOpenMenu: () => void
  onSignOut: () => void
}) {
  const { locale, setLocale, t } = useLocale()
  const { hideEquity, toggleHideEquity } = usePrivacy()
  const { timezone, setTimezone } = useTimezone()
  const { resolvedTheme, setTheme } = useTheme()
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  )
  const inputRef = useRef<HTMLInputElement>(null)
  const [mobileSearch, setMobileSearch] = useState(false)
  const [calendarOpen, setCalendarOpen] = useState(false)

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

  const isDark = mounted ? resolvedTheme === "dark" : false
  const latestMonthPnl = getLatestMonthPnl(data)
  const monthBadge = `${latestMonthPnl > 0 ? "+" : latestMonthPnl < 0 ? "-" : ""}$${Math.abs(latestMonthPnl).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`

  return (
    <header className="relative flex h-16 shrink-0 items-center justify-between gap-4 border-b border-(--as-line) bg-(--as-surface) px-6 max-md:gap-2 max-md:px-4">
      <div className="flex min-w-0 items-center gap-3">
        <button type="button" aria-label="Open menu" onClick={onOpenMenu} className={cn(iconButtonClass, "lg:hidden")}>
          <Menu className="size-4" strokeWidth={1.5} />
        </button>
        <BrandMark className="lg:hidden" />

        <div
          className={cn(
            "items-center gap-2 md:static md:flex",
            mobileSearch ? "absolute inset-0 z-10 flex bg-(--as-surface) px-4" : "hidden"
          )}
        >
          <label
            className={cn(
              controlClass,
              "w-56 xl:w-68 min-w-0 cursor-text max-md:h-10 max-md:flex-1",
              "focus-within:shadow-[0_0_0_2px_var(--as-accent-fg)]"
            )}
          >
            <Search className="size-4 shrink-0 text-(--as-subtle)" strokeWidth={1.5} />
            <span className="flex min-w-0 flex-1 items-center">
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
                className="w-full min-w-0 bg-transparent text-sm leading-none font-normal text-(--as-ink) outline-none placeholder:text-(--as-placeholder) max-md:text-base [&::-webkit-search-cancel-button]:hidden"
              />
            </span>
            {query ? (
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
            ) : (
              <kbd className="hidden rounded bg-(--as-sunken) px-1.5 py-0.5 text-[11px] leading-none text-(--as-subtle) shadow-(--as-shadow-control) md:inline">
                /
              </kbd>
            )}
          </label>
          <button
            type="button"
            onClick={closeSearch}
            className="h-10 shrink-0 cursor-pointer px-2 text-sm font-medium text-(--as-accent-fg) md:hidden"
          >
            {t.cancel}
          </button>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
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
          <Search className="size-4" strokeWidth={1.5} />
          {query && <span aria-hidden className="absolute top-2 right-2 size-1.5 rounded-full bg-(--as-blue)" />}
        </button>

        {/* Hide / Show Equity Toggle */}
        <button
          type="button"
          onClick={toggleHideEquity}
          aria-label={hideEquity ? t.showEquity : t.hideEquity}
          aria-pressed={hideEquity}
          title={hideEquity ? t.showEquity : t.hideEquity}
          className={cn(iconButtonClass, hideEquity && "bg-(--as-sunken) text-(--as-accent-fg)")}
        >
          {hideEquity ? <EyeOff className="size-4" strokeWidth={1.5} /> : <Eye className="size-4" strokeWidth={1.5} />}
        </button>

        {/* Timezone Toggle WIB / UTC */}
        <div
          role="group"
          aria-label="Timezone"
          className="inline-flex h-8 items-center rounded-lg bg-(--as-sunken) p-0.5 shadow-(--as-shadow-control) max-md:h-10 max-sm:hidden"
        >
          {(["wib", "utc"] as const).map((tz) => (
            <button
              key={tz}
              type="button"
              onClick={() => setTimezone(tz)}
              className={cn(
                "as-mono cursor-pointer rounded-md px-2 py-1 text-xs font-medium uppercase transition-colors",
                timezone === tz
                  ? "bg-(--as-surface) text-(--as-ink) shadow-xs"
                  : "text-(--as-subtle) hover:text-(--as-ink)"
              )}
            >
              {tz}
            </button>
          ))}
        </div>

        {/* Language Toggle EN / ID */}
        <div
          role="group"
          aria-label="Language"
          className="inline-flex h-8 items-center rounded-lg bg-(--as-sunken) p-0.5 shadow-(--as-shadow-control) max-md:h-10"
        >
          {(["en", "id"] as const).map((lang) => (
            <button
              key={lang}
              type="button"
              onClick={() => setLocale(lang)}
              className={cn(
                "cursor-pointer rounded-md px-2 py-1 text-xs font-medium uppercase transition-colors",
                locale === lang
                  ? "bg-(--as-surface) text-(--as-ink) shadow-xs"
                  : "text-(--as-subtle) hover:text-(--as-ink)"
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
          {isDark ? <Sun className="size-4" strokeWidth={1.5} /> : <Moon className="size-4" strokeWidth={1.5} />}
        </button>

        {/* Primary Export Button */}
        <button
          type="button"
          onClick={onExport}
          aria-label={t.exportCsv}
          className={cn(
            "flex h-8 cursor-pointer items-center justify-center gap-2 rounded-lg bg-(--as-primary-bg) px-3 text-sm leading-none font-medium text-(--as-primary-fg) outline-none",
            "transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98]",
            "[@media(hover:hover)]:hover:bg-(--as-primary-bg-hover)",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--as-accent-fg)",
            "max-md:h-10 max-sm:w-10 max-sm:px-0"
          )}
        >
          <Download className="size-4" strokeWidth={1.5} />
          <span className="max-xl:sr-only">{t.exportCsv}</span>
        </button>

        <VRule className="max-md:hidden" />

        {/* Extension-style PnL Calendar Toggle (Top-Right) */}
        <AdaptivePopover
          title={t.pnlCalendarTitle}
          tooltip={t.pnlCalendarTitle}
          open={calendarOpen}
          onOpenChange={setCalendarOpen}
          className="w-[460px] max-w-[calc(100vw-24px)] p-4"
          trigger={
            <button
              type="button"
              aria-label={t.pnlCalendarTitle}
              aria-expanded={calendarOpen}
              className={cn(
                controlClass,
                "gap-1.5 px-2.5 max-sm:w-10 max-sm:px-0 max-sm:justify-center",
                calendarOpen && "bg-(--as-sunken) ring-1 ring-(--as-accent-fg)"
              )}
            >
              <CalendarDays className="size-4 text-(--as-accent-fg)" strokeWidth={1.5} />
              <span
                className={cn(
                  "as-mono text-xs font-medium max-sm:sr-only",
                  latestMonthPnl > 0.005
                    ? "text-(--as-green)"
                    : latestMonthPnl < -0.005
                      ? "text-(--as-red)"
                      : "text-(--as-ink)"
                )}
              >
                {monthBadge}
              </span>
            </button>
          }
        >
          {(phone) => (
            <div className="flex flex-col gap-3">
              {!phone && (
                <div className="flex items-center justify-between border-b border-(--as-line) pb-2.5">
                  <div>
                    <p className="text-sm font-medium text-(--as-ink)">{t.pnlCalendarTitle}</p>
                    <p className="text-[11px] text-(--as-subtle)">{t.pnlCalendarSub} ({timezone.toUpperCase()})</p>
                  </div>
                </div>
              )}
              <PnlCalendar data={data} />
            </div>
          )}
        </AdaptivePopover>

        <button
          type="button"
          onClick={onSignOut}
          aria-label={t.signOut}
          title={t.signOut}
          className={iconButtonClass}
        >
          <LogOut className="size-4" strokeWidth={1.5} />
        </button>
      </div>
    </header>
  )
}
