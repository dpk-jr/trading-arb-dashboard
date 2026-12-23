"use client"

import { createContext, useCallback, useContext, useSyncExternalStore, type ReactNode } from "react"
import { ThemeProvider } from "next-themes"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Toaster } from "@/components/ui/sonner"
import type { Locale, TimezoneMode } from "@/lib/types"
import { getDict, type Translation } from "@/lib/i18n"

type LocaleContextValue = {
  locale: Locale
  setLocale: (l: Locale) => void
  t: Translation
}

type PrivacyContextValue = {
  hideEquity: boolean
  setHideEquity: (hide: boolean) => void
  toggleHideEquity: () => void
}

type TimezoneContextValue = {
  timezone: TimezoneMode
  setTimezone: (tz: TimezoneMode) => void
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: "en",
  setLocale: () => {},
  t: getDict("en"),
})

const PrivacyContext = createContext<PrivacyContextValue>({
  hideEquity: false,
  setHideEquity: () => {},
  toggleHideEquity: () => {},
})

const TimezoneContext = createContext<TimezoneContextValue>({
  timezone: "wib",
  setTimezone: () => {},
})

export function useLocale() {
  return useContext(LocaleContext)
}

export function usePrivacy() {
  return useContext(PrivacyContext)
}

export function useTimezone() {
  return useContext(TimezoneContext)
}

const LOCALE_KEY = "arb-locale"
const HIDE_EQUITY_KEY = "arb-hide-equity"
const TIMEZONE_KEY = "arb-tz"
const listeners = new Set<() => void>()
const privacyListeners = new Set<() => void>()
const timezoneListeners = new Set<() => void>()

function subscribeLocale(cb: () => void) {
  listeners.add(cb)
  const onStorage = (e: StorageEvent) => {
    if (e.key === LOCALE_KEY) cb()
  }
  window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(cb)
    window.removeEventListener("storage", onStorage)
  }
}

function getLocaleSnapshot(): Locale {
  try {
    const saved = window.localStorage.getItem(LOCALE_KEY)
    return saved === "id" ? "id" : "en"
  } catch {
    return "en"
  }
}

function getServerLocaleSnapshot(): Locale {
  return "en"
}

function subscribePrivacy(cb: () => void) {
  privacyListeners.add(cb)
  const onStorage = (e: StorageEvent) => {
    if (e.key === HIDE_EQUITY_KEY) cb()
  }
  window.addEventListener("storage", onStorage)
  return () => {
    privacyListeners.delete(cb)
    window.removeEventListener("storage", onStorage)
  }
}

function getPrivacySnapshot(): boolean {
  try {
    return window.localStorage.getItem(HIDE_EQUITY_KEY) === "1"
  } catch {
    return false
  }
}

function getServerPrivacySnapshot(): boolean {
  return false
}

function subscribeTimezone(cb: () => void) {
  timezoneListeners.add(cb)
  const onStorage = (e: StorageEvent) => {
    if (e.key === TIMEZONE_KEY) cb()
  }
  window.addEventListener("storage", onStorage)
  return () => {
    timezoneListeners.delete(cb)
    window.removeEventListener("storage", onStorage)
  }
}

function getTimezoneSnapshot(): TimezoneMode {
  try {
    return window.localStorage.getItem(TIMEZONE_KEY) === "utc" ? "utc" : "wib"
  } catch {
    return "wib"
  }
}

function getServerTimezoneSnapshot(): TimezoneMode {
  return "wib"
}

export function Providers({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(subscribeLocale, getLocaleSnapshot, getServerLocaleSnapshot)
  const hideEquity = useSyncExternalStore(subscribePrivacy, getPrivacySnapshot, getServerPrivacySnapshot)
  const timezone = useSyncExternalStore(subscribeTimezone, getTimezoneSnapshot, getServerTimezoneSnapshot)

  const setLocale = useCallback((l: Locale) => {
    try {
      window.localStorage.setItem(LOCALE_KEY, l)
    } catch {}
    listeners.forEach((cb) => cb())
  }, [])

  const setHideEquity = useCallback((hide: boolean) => {
    try {
      window.localStorage.setItem(HIDE_EQUITY_KEY, hide ? "1" : "0")
    } catch {}
    privacyListeners.forEach((cb) => cb())
  }, [])

  const toggleHideEquity = useCallback(() => {
    setHideEquity(!getPrivacySnapshot())
  }, [setHideEquity])

  const setTimezone = useCallback((tz: TimezoneMode) => {
    try {
      window.localStorage.setItem(TIMEZONE_KEY, tz)
    } catch {}
    timezoneListeners.forEach((cb) => cb())
  }, [])

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} disableTransitionOnChange>
      <LocaleContext.Provider value={{ locale, setLocale, t: getDict(locale) }}>
        <PrivacyContext.Provider value={{ hideEquity, setHideEquity, toggleHideEquity }}>
          <TimezoneContext.Provider value={{ timezone, setTimezone }}>
            <TooltipProvider delay={300} closeDelay={0}>
              {children}
              <Toaster position="bottom-right" />
            </TooltipProvider>
          </TimezoneContext.Provider>
        </PrivacyContext.Provider>
      </LocaleContext.Provider>
    </ThemeProvider>
  )
}
