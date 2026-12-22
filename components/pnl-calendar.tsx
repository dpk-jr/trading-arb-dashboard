"use client"

import { useMemo, useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"
import type { CalendarDayPoint, DashboardPayload } from "@/lib/types"
import { useLocale, usePrivacy } from "./providers"
import { controlClass } from "./primitives"

const MASKED_USD = "$••••"

const fmtUsd = (v: number, signed = false, hidden = false) => {
  if (hidden) return MASKED_USD
  const abs = Math.abs(v).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  if (!signed) return v < 0 ? `-${abs}` : abs
  return v > 0 ? `+${abs}` : v < 0 ? `-${abs}` : abs
}

const fmtCompactSigned = (v: number, hidden = false) => {
  if (hidden) return "•••"
  if (Math.abs(v) < 0.005) return "$0"
  const sign = v > 0 ? "+" : "-"
  const abs = Math.abs(v)
  if (abs >= 10_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`
  if (abs >= 100) return `${sign}$${abs.toFixed(0)}`
  return `${sign}$${abs.toFixed(1)}`
}

export function getLatestMonthPnl(data: DashboardPayload): number {
  if (!data.dailyCalendar.length) return 0
  const latestMonth = data.dailyCalendar[data.dailyCalendar.length - 1].date.slice(0, 7)
  let sum = 0
  for (const pt of data.dailyCalendar) {
    if (pt.date.startsWith(latestMonth)) sum += pt.dailyPnl
  }
  return sum
}

export function PnlCalendar({ data }: { data: DashboardPayload }) {
  const { locale, t } = useLocale()
  const { hideEquity } = usePrivacy()
  const todayUtc = useMemo(() => new Date(data.generatedAt).toISOString().slice(0, 10), [data.generatedAt])

  const dayMap = useMemo(() => {
    const map = new Map<string, CalendarDayPoint>()
    for (const pt of data.dailyCalendar) {
      map.set(pt.date, pt)
    }
    return map
  }, [data.dailyCalendar])

  const availableMonths = useMemo(() => {
    const set = new Set<string>()
    for (const pt of data.dailyCalendar) {
      set.add(pt.date.slice(0, 7))
    }
    if (set.size === 0) set.add(todayUtc.slice(0, 7))
    return Array.from(set).sort()
  }, [data.dailyCalendar, todayUtc])

  const [selectedMonth, setSelectedMonth] = useState<string | null>(null)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)

  const activeMonth = useMemo(() => {
    if (selectedMonth && availableMonths.includes(selectedMonth)) return selectedMonth
    return availableMonths.at(-1) ?? todayUtc.slice(0, 7)
  }, [selectedMonth, availableMonths, todayUtc])

  const monthIdx = availableMonths.indexOf(activeMonth)
  const canPrev = monthIdx > 0
  const canNext = monthIdx >= 0 && monthIdx < availableMonths.length - 1

  const weekdayLabels = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-US", {
      weekday: "short",
      timeZone: "UTC",
    })
    return Array.from({ length: 7 }, (_, i) => fmt.format(Date.UTC(2024, 0, 1 + i)))
  }, [locale])

  const monthLabel = useMemo(() => {
    const [yr, mo] = activeMonth.split("-").map(Number)
    return new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-US", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(Date.UTC(yr, mo - 1, 1))
  }, [activeMonth, locale])

  const { cells, monthlyPnl, winDays, lossDays, maxAbsPnl, defaultActiveDate } = useMemo(() => {
    const [yr, mo] = activeMonth.split("-").map(Number)
    const firstDow = new Date(Date.UTC(yr, mo - 1, 1)).getUTCDay()
    const leadingBlanks = (firstDow + 6) % 7
    const daysInMonth = new Date(Date.UTC(yr, mo, 0)).getUTCDate()
    const totalCells = Math.ceil((leadingBlanks + daysInMonth) / 7) * 7

    let sumPnl = 0
    let wins = 0
    let losses = 0
    let maxAbs = 0
    let latestDateWithData: string | null = null

    const out: Array<{
      key: string
      dayNum: number | null
      date: string | null
      point: CalendarDayPoint | null
    }> = []

    for (let idx = 0; idx < totalCells; idx++) {
      const dayNum = idx - leadingBlanks + 1
      if (dayNum < 1 || dayNum > daysInMonth) {
        out.push({ key: `blank-${idx}`, dayNum: null, date: null, point: null })
        continue
      }
      const dateStr = `${activeMonth}-${String(dayNum).padStart(2, "0")}`
      const pt = dayMap.get(dateStr) ?? null
      if (pt) {
        sumPnl += pt.dailyPnl
        if (pt.dailyPnl > 0.005) wins++
        else if (pt.dailyPnl < -0.005) losses++
        maxAbs = Math.max(maxAbs, Math.abs(pt.dailyPnl))
        latestDateWithData = dateStr
      }
      out.push({ key: dateStr, dayNum, date: dateStr, point: pt })
    }

    return {
      cells: out,
      monthlyPnl: sumPnl,
      winDays: wins,
      lossDays: losses,
      maxAbsPnl: maxAbs,
      defaultActiveDate: latestDateWithData,
    }
  }, [activeMonth, dayMap])

  const inspectedDate =
    selectedDate && selectedDate.startsWith(activeMonth) ? selectedDate : defaultActiveDate
  const inspectedPoint = inspectedDate ? dayMap.get(inspectedDate) ?? null : null
  const activeDaysTotal = winDays + lossDays
  const winRate = activeDaysTotal > 0 ? (winDays / activeDaysTotal) * 100 : 0

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-(--as-subtle)">{t.calMonthlyPnl}</span>
            <span
              className={cn(
                "as-mono font-semibold",
                hideEquity
                  ? "text-(--as-ink)"
                  : monthlyPnl > 0.005
                    ? "text-(--as-green)"
                    : monthlyPnl < -0.005
                      ? "text-(--as-red)"
                      : "text-(--as-ink)"
              )}
            >
              {fmtUsd(monthlyPnl, true, hideEquity)}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="as-mono font-medium text-(--as-ink)">
              <span className="text-(--as-green)">{winDays}W</span>
              <span className="mx-0.5 text-(--as-subtle)">/</span>
              <span className="text-(--as-red)">{lossDays}L</span>
            </span>
            <span className="as-mono text-(--as-subtle)">({winRate.toFixed(0)}%)</span>
          </div>
        </div>

        <div className="inline-flex items-center gap-0.5 rounded-lg bg-(--as-sunken) p-0.5 shadow-(--as-shadow-control)">
          <button
            type="button"
            disabled={!canPrev}
            aria-label={t.calPrevMonth}
            onClick={() => canPrev && setSelectedMonth(availableMonths[monthIdx - 1])}
            className={cn(
              controlClass,
              "h-6 border-0 bg-transparent px-1 shadow-none disabled:cursor-not-allowed disabled:opacity-35"
            )}
          >
            <ChevronLeft className="size-3.5" strokeWidth={1.5} />
          </button>
          <span className="min-w-[84px] px-1.5 text-center text-xs font-medium text-(--as-ink)">
            {monthLabel}
          </span>
          <button
            type="button"
            disabled={!canNext}
            aria-label={t.calNextMonth}
            onClick={() => canNext && setSelectedMonth(availableMonths[monthIdx + 1])}
            className={cn(
              controlClass,
              "h-6 border-0 bg-transparent px-1 shadow-none disabled:cursor-not-allowed disabled:opacity-35"
            )}
          >
            <ChevronRight className="size-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* 7-column compact heatmap grid */}
      <div className="flex flex-col gap-1">
        <div className="grid grid-cols-7 gap-1">
          {weekdayLabels.map((wd) => (
            <div key={wd} className="text-center text-[10px] font-medium text-(--as-subtle)">
              {wd}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {cells.map((cell) => {
            if (!cell.dayNum || !cell.date) {
              return <div key={cell.key} aria-hidden className="min-h-[46px] rounded-md bg-transparent" />
            }

            const pt = cell.point
            const pnl = pt?.dailyPnl ?? 0
            const hasActivity = pt !== null && Math.abs(pnl) >= 0.005
            const isWin = hasActivity && pnl > 0
            const isLoss = hasActivity && pnl < 0
            const ratio = maxAbsPnl > 0 ? Math.min(1, Math.abs(pnl) / maxAbsPnl) : 0
            const isHighIntensity = ratio >= 0.45
            const isSelected = inspectedDate === cell.date
            const isToday = cell.date === todayUtc
            const isFuture = cell.date > todayUtc

            return (
              <button
                key={cell.key}
                type="button"
                disabled={isFuture && !pt}
                onClick={() => setSelectedDate(cell.date)}
                className={cn(
                  "flex min-h-[46px] flex-col justify-between rounded-md border px-1.5 py-1 text-left transition-colors outline-none",
                  isFuture && !pt ? "cursor-default border-transparent bg-transparent opacity-35" : "cursor-pointer",
                  !hasActivity &&
                    !isFuture &&
                    "border-(--as-line) bg-(--as-sunken)/55 hover:bg-(--as-hover)",
                  isWin &&
                    (isHighIntensity
                      ? "border-(--as-green)/30 bg-(--as-green)/15 hover:bg-(--as-green)/20"
                      : "border-(--as-green)/20 bg-(--as-green)/8 hover:bg-(--as-green)/14"),
                  isLoss &&
                    (isHighIntensity
                      ? "border-(--as-red)/30 bg-(--as-red)/15 hover:bg-(--as-red)/20"
                      : "border-(--as-red)/20 bg-(--as-red)/8 hover:bg-(--as-red)/14"),
                  isSelected && "ring-1 ring-(--as-accent-fg) border-(--as-accent-fg)/60",
                  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--as-accent-fg)"
                )}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={cn(
                      "as-mono text-[10px] leading-none",
                      isToday ? "font-semibold text-(--as-accent-fg)" : "text-(--as-subtle)"
                    )}
                  >
                    {cell.dayNum}
                  </span>
                  {isToday && <span aria-hidden className="size-1 rounded-full bg-(--as-accent-fg)" />}
                </div>

                {pt ? (
                  <span
                    className={cn(
                      "as-mono truncate text-[10px] leading-tight font-medium",
                      hideEquity
                        ? "text-(--as-muted)"
                        : isWin
                          ? "text-(--as-green)"
                          : isLoss
                            ? "text-(--as-red)"
                            : "text-(--as-subtle)"
                    )}
                  >
                    {fmtCompactSigned(pnl, hideEquity)}
                  </span>
                ) : (
                  <span className="as-mono text-[10px] leading-tight text-(--as-placeholder)">—</span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Selected Day Detail Strip */}
      {inspectedDate && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-(--as-line) bg-(--as-sunken)/50 px-3 py-2 text-[11px]">
          <span className="as-mono font-medium text-(--as-ink)">{inspectedDate}</span>
          {inspectedPoint ? (
            <div className="flex flex-wrap items-center gap-3">
              <span
                className={cn(
                  "as-mono font-semibold",
                  hideEquity
                    ? "text-(--as-ink)"
                    : inspectedPoint.dailyPnl > 0.005
                      ? "text-(--as-green)"
                      : inspectedPoint.dailyPnl < -0.005
                        ? "text-(--as-red)"
                        : "text-(--as-ink)"
                )}
              >
                {fmtUsd(inspectedPoint.dailyPnl, true, hideEquity)}
              </span>
              <span className="as-mono text-(--as-subtle)">
                {t.calCumPnl} {fmtUsd(inspectedPoint.cumulativePnl, true, hideEquity)}
              </span>
              {inspectedPoint.volume > 0 && (
                <span className="as-mono text-(--as-subtle)">
                  Vol {fmtUsd(inspectedPoint.volume, false, hideEquity)}
                </span>
              )}
            </div>
          ) : (
            <span className="text-(--as-subtle)">{t.calNoTrades}</span>
          )}
        </div>
      )}
    </div>
  )
}
