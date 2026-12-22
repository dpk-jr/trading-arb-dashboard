"use client"

import { createContext, useCallback, useContext, useSyncExternalStore, type ReactNode } from "react"
import { ThemeProvider } from "next-themes"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Toaster } from "@/components/ui/sonner"
import type { Locale } from "@/lib/types"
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

export function useLocale() {
  return useContext(LocaleContext)
}

export function usePrivacy() {
  return useContext(PrivacyContext)
}

const LOCALE_KEY = "arb-locale"
const HIDE_EQUITY_KEY = "arb-hide-equity"
const listeners = new Set<() => void>()
const privacyListeners = new Set<() => void>()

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

export function Providers({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(subscribeLocale, getLocaleSnapshot, getServerLocaleSnapshot)
  const hideEquity = useSyncExternalStore(subscribePrivacy, getPrivacySnapshot, getServerPrivacySnapshot)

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

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} disableTransitionOnChange>
      <LocaleContext.Provider value={{ locale, setLocale, t: getDict(locale) }}>
        <PrivacyContext.Provider value={{ hideEquity, setHideEquity, toggleHideEquity }}>
          <TooltipProvider delay={300} closeDelay={0}>
            {children}
            <Toaster position="bottom-right" />
          </TooltipProvider>
        </PrivacyContext.Provider>
      </LocaleContext.Provider>
    </ThemeProvider>
  )
}
