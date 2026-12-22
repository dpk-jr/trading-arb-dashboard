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

const LocaleContext = createContext<LocaleContextValue>({
  locale: "en",
  setLocale: () => {},
  t: getDict("en"),
})

export function useLocale() {
  return useContext(LocaleContext)
}

const LOCALE_KEY = "arb-locale"
const listeners = new Set<() => void>()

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

export function Providers({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(subscribeLocale, getLocaleSnapshot, getServerLocaleSnapshot)

  const setLocale = useCallback((l: Locale) => {
    try {
      window.localStorage.setItem(LOCALE_KEY, l)
    } catch {}
    listeners.forEach((cb) => cb())
  }, [])

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} disableTransitionOnChange>
      <LocaleContext.Provider value={{ locale, setLocale, t: getDict(locale) }}>
        <TooltipProvider delay={300} closeDelay={0}>
          {children}
          <Toaster position="bottom-right" />
        </TooltipProvider>
      </LocaleContext.Provider>
    </ThemeProvider>
  )
}
