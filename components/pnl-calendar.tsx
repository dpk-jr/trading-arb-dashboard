"use client"

import { useMemo, useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"
import type { CalendarDayPoint, DashboardPayload } from "@/lib/types"
import { useLocale } from "./providers"
import { controlClass } from "./primitives"

const fmtUsd = (v: number, signed = false) => {
  const abs = Math.abs(v).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  if (!signed) return v < 0 ? `-${abs}` : abs
  return v > 0 ? `+${abs}` : v < 0 ? `-${abs}` : abs
}

const fmtCompactSigned = (v: number) => {
  if (Math.abs(v) < 0.005) return "$0.00"
  const sign = v > 0 ? "+" : "-"
  const abs = Math.abs(v)
  if (abs >= 10_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(2)}k`
  return `${sign}$${abs.toFixed(2)}`
}

export function PnlCalendar({ data }: { data: DashboardPayload }) {
  const { locale, t } = useLocale()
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
    // 2024-01-01 is a Monday
    return Array.from({ length: 7 }, (_, i) => fmt.format(Date.UTC(2024, 0, 1 + i)))
  }, [locale])

  const monthLabel = useMemo(() => {
    const [yr, mo] = activeMonth.split("-").map(Number)
    return new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(Date.UTC(yr, mo - 1, 1))
  }, [activeMonth, locale])

  const { cells, monthlyPnl, winDays, lossDays, maxAbsPnl, defaultActiveDate } = useMemo(() => {
    const [yr, mo] = activeMonth.split("-").map(Number)
    const firstDow = new Date(Date.UTC(yr, mo - 1, 1)).getUTCDay()
    const leadingBlanks = (firstDow + 6) % 7 // Monday = 0 ... Sunday = 6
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
    <section
      aria-labelledby="as-pnl-calendar"
      className="flex flex-col gap-5 border-b border-(--as-line) bg-(--as-bg) px-6 py-6 max-md:px-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="as-pnl-calendar" className="text-base leading-6 font-medium text-(--as-ink)">
            {t.pnlCalendarTitle}
          </h2>
          <p className="text-xs leading-4 text-(--as-subtle)">{t.pnlCalendarSub}</p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-(--as-subtle)">{t.calMonthlyPnl}</span>
              <span
                className={cn(
                  "as-mono font-semibold",
                  monthlyPnl > 0.005
                    ? "text-(--as-green)"
                    : monthlyPnl < -0.005
                      ? "text-(--as-red)"
                      : "text-(--as-ink)"
                )}
              >
                {fmtUsd(monthlyPnl, true)}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-(--as-subtle)">{t.calWinLoss}</span>
              <span className="as-mono font-medium text-(--as-ink)">
                <span className="text-(--as-green)">{winDays}W</span>
                <span className="mx-1 text-(--as-subtle)">/</span>
                <span className="text-(--as-red)">{lossDays}L</span>
              </span>
            </div>

            <div className="flex items-center gap-1.5 max-sm:hidden">
              <span className="text-(--as-subtle)">{t.calWinRate}</span>
              <span className="as-mono font-medium text-(--as-ink)">{winRate.toFixed(0)}%</span>
            </div>
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg bg-(--as-sunken) p-0.5 shadow-(--as-shadow-control)">
            <button
              type="button"
              disabled={!canPrev}
              aria-label={t.calPrevMonth}
              onClick={() => canPrev && setSelectedMonth(availableMonths[monthIdx - 1])}
              className={cn(
                controlClass,
                "h-7 border-0 bg-transparent px-1.5 shadow-none disabled:cursor-not-allowed disabled:opacity-35"
              )}
            >
              <ChevronLeft className="size-4" strokeWidth={1.5} />
            </button>
            <span className="min-w-[120px] px-2 text-center text-xs font-medium text-(--as-ink)">
              {monthLabel}
            </span>
            <button
              type="button"
              disabled={!canNext}
              aria-label={t.calNextMonth}
              onClick={() => canNext && setSelectedMonth(availableMonths[monthIdx + 1])}
              className={cn(
                controlClass,
                "h-7 border-0 bg-transparent px-1.5 shadow-none disabled:cursor-not-allowed disabled:opacity-35"
              )}
            >
              <ChevronRight className="size-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </div>

      {/* 7-column calendar heatmap */}
      <div className="flex flex-col gap-1.5">
        <div className="grid grid-cols-7 gap-1.5">
          {weekdayLabels.map((wd) => (
            <div key={wd} className="px-1 text-center text-[11px] font-medium text-(--as-subtle)">
              {wd}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {cells.map((cell) => {
            if (!cell.dayNum || !cell.date) {
              return <div key={cell.key} aria-hidden className="min-h-[64px] rounded-lg bg-transparent max-md:min-h-[50px]" />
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
                  "group relative flex min-h-[64px] flex-col justify-between rounded-lg border px-2 py-1.5 text-left transition-colors outline-none max-md:min-h-[50px] max-md:px-1.5 max-md:py-1",
                  isFuture && !pt ? "cursor-default border-transparent bg-transparent opacity-35" : "cursor-pointer",
                  !hasActivity &&
                    !isFuture &&
                    "border-(--as-line) bg-(--as-sunken)/55 hover:bg-(--as-hover)",
                  isWin &&
                    (isHighIntensity
                      ? "border-(--as-green)/30 bg-(--as-green)/14 hover:bg-(--as-green)/18"
                      : "border-(--as-green)/20 bg-(--as-green)/7 hover:bg-(--as-green)/12"),
                  isLoss &&
                    (isHighIntensity
                      ? "border-(--as-red)/30 bg-(--as-red)/14 hover:bg-(--as-red)/18"
                      : "border-(--as-red)/20 bg-(--as-red)/7 hover:bg-(--as-red)/12"),
                  isSelected && "ring-1 ring-(--as-accent-fg) border-(--as-accent-fg)/60",
                  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--as-accent-fg)"
                )}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={cn(
                      "as-mono text-[11px] leading-none",
                      isToday ? "font-semibold text-(--as-accent-fg)" : "text-(--as-subtle)"
                    )}
                  >
                    {cell.dayNum}
                  </span>
                  {isToday && <span aria-hidden className="size-1.5 rounded-full bg-(--as-accent-fg)" />}
                </div>

                {pt ? (
                  <span
                    className={cn(
                      "as-mono truncate text-xs leading-tight font-medium max-sm:text-[10px]",
                      isWin ? "text-(--as-green)" : isLoss ? "text-(--as-red)" : "text-(--as-subtle)"
                    )}
                  >
                    {fmtCompactSigned(pnl)}
                  </span>
                ) : (
                  <span className="as-mono text-[11px] leading-tight text-(--as-placeholder)">—</span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Selected Day Detail Strip */}
      {inspectedDate && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-(--as-line) bg-(--as-sunken)/50 px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <span className="as-mono font-medium text-(--as-ink)">{inspectedDate}</span>
            {!inspectedPoint && <span className="text-(--as-subtle)">{t.calNoTrades}</span>}
          </div>

          {inspectedPoint && (
            <div className="flex flex-wrap items-center gap-5 max-sm:gap-3">
              <div className="flex items-center gap-1.5">
                <span className="text-(--as-subtle)">{t.seriesDaily}</span>
                <span
                  className={cn(
                    "as-mono font-semibold",
                    inspectedPoint.dailyPnl > 0.005
                      ? "text-(--as-green)"
                      : inspectedPoint.dailyPnl < -0.005
                        ? "text-(--as-red)"
                        : "text-(--as-ink)"
                  )}
                >
                  {fmtUsd(inspectedPoint.dailyPnl, true)}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-(--as-subtle)">{t.calCumPnl}</span>
                <span
                  className={cn(
                    "as-mono font-medium",
                    inspectedPoint.cumulativePnl >= 0 ? "text-(--as-green)" : "text-(--as-red)"
                  )}
                >
                  {fmtUsd(inspectedPoint.cumulativePnl, true)}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-(--as-subtle)">{t.colEquity}</span>
                <span className="as-mono font-medium text-(--as-ink)">{fmtUsd(inspectedPoint.equity)}</span>
              </div>
              {inspectedPoint.volume > 0 && (
                <div className="flex items-center gap-1.5">
                  <span className="text-(--as-subtle)">{t.calVolume}</span>
                  <span className="as-mono font-medium text-(--as-muted)">{fmtUsd(inspectedPoint.volume)}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
