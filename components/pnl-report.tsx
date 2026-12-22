"use client"

import { useMemo, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react"
import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { Calendar, ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { DashboardPayload, PnlPoint } from "@/lib/types"
import { useLocale } from "./providers"
import { ColorChip, VRule, controlClass, menuItemClass, popupClass } from "./primitives"

const EASE = "ease-[cubic-bezier(0.23,1,0.32,1)]"
const CHART_H = 256
const PAD_TOP = 38
const PAD_BOTTOM = 42

type Timeframe = "24H" | "7D" | "30D" | "90D"
type MetricMode = "pnl" | "equity" | "dailyPnl"

const fmtCurrency = (v: number, signed = false) => {
  const abs = Math.abs(v).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: Math.abs(v) < 100 ? 2 : 0,
    maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0,
  })
  if (!signed) return v < 0 ? `-${abs}` : abs
  return v > 0 ? `+${abs}` : v < 0 ? `-${abs}` : abs
}

export function PnlReport({ data }: { data: DashboardPayload }) {
  const { t } = useLocale()
  const [timeframe, setTimeframe] = useState<Timeframe>("30D")
  const [metric, setMetric] = useState<MetricMode>("pnl")
  const [compare, setCompare] = useState(true)
  const [menuOpen, setMenuOpen] = useState(false)
  const [hover, setHover] = useState<{ index: number; x: number } | null>(null)

  const points: PnlPoint[] = useMemo(() => data.pnlSeries[timeframe] ?? [], [data.pnlSeries, timeframe])
  const count = Math.max(points.length, 1)

  const values = useMemo(
    () =>
      points.map((p) => {
        if (metric === "equity") return p.equity
        if (metric === "dailyPnl") return p.dailyPnl
        return p.pnl
      }),
    [points, metric]
  )

  const prevValues = useMemo(
    () => points.map((p) => (metric === "equity" ? p.equity * 0.94 : metric === "dailyPnl" ? 0 : p.prevPnl)),
    [points, metric]
  )

  const { low, high, minVal, maxVal } = useMemo(() => {
    if (values.length === 0) return { low: 0, high: 0, minVal: 0, maxVal: 1 }
    let lo = 0
    let hi = 0
    let minV = values[0]
    let maxV = values[0]
    for (let i = 0; i < values.length; i++) {
      if (values[i] < values[lo]) lo = i
      if (values[i] > values[hi]) hi = i
      minV = Math.min(minV, values[i])
      maxV = Math.max(maxV, values[i])
      if (compare && metric === "pnl") {
        minV = Math.min(minV, prevValues[i])
        maxV = Math.max(maxV, prevValues[i])
      }
    }
    if (Math.abs(maxV - minV) < 1e-6) {
      minV -= 10
      maxV += 10
    }
    return { low: lo, high: hi, minVal: minV, maxVal: maxV }
  }, [values, prevValues, compare, metric])

  const coords = useMemo(() => {
    const plotH = CHART_H - PAD_TOP - PAD_BOTTOM
    const span = maxVal - minVal || 1
    return values.map((v, i) => {
      const x = count === 1 ? 500 : (i / (count - 1)) * 1000
      const y = PAD_TOP + (1 - (v - minVal) / span) * plotH
      const py = PAD_TOP + (1 - (prevValues[i] - minVal) / span) * plotH
      return { x, y, py }
    })
  }, [values, prevValues, count, minVal, maxVal])

  const primaryPath = useMemo(() => {
    if (coords.length === 0) return ""
    return coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ")
  }, [coords])

  const areaPath = useMemo(() => {
    if (coords.length === 0) return ""
    return `${primaryPath} L ${coords[coords.length - 1].x.toFixed(1)} ${CHART_H} L ${coords[0].x.toFixed(1)} ${CHART_H} Z`
  }, [primaryPath, coords])

  const comparePath = useMemo(() => {
    if (coords.length === 0) return ""
    return coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.py.toFixed(1)}`).join(" ")
  }, [coords])

  const colPct = 100 / count
  const leftPct = (i: number) => i * colPct

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (points.length === 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = Math.min(Math.max(e.clientX - rect.left, 0), rect.width - 1)
    const index = Math.min(points.length - 1, Math.floor((x / rect.width) * points.length))
    setHover({ index, x: (x / rect.width) * 100 })
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (points.length === 0) return
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") {
      if (e.key === "Escape") setHover(null)
      return
    }
    e.preventDefault()
    const current = hover?.index ?? (e.key === "ArrowRight" ? -1 : points.length)
    const next = Math.min(Math.max(current + (e.key === "ArrowRight" ? 1 : -1), 0), points.length - 1)
    setHover({ index: next, x: leftPct(next) + colPct / 2 })
  }

  const labelled = new Set<number>()
  if (points.length > 0) {
    labelled.add(low)
    labelled.add(high)
    if (hover) labelled.add(hover.index)
  }

  const timeframes: { id: Timeframe; label: string }[] = [
    { id: "24H", label: t.period24h },
    { id: "7D", label: t.period7d },
    { id: "30D", label: t.period30d },
    { id: "90D", label: t.period90d },
  ]

  const metricLabel =
    metric === "equity" ? t.seriesEquity : metric === "dailyPnl" ? t.seriesDaily : t.seriesPrimary

  // Evenly sample at most 7 non-overlapping X-axis ticks
  const axisTicks = useMemo(() => {
    if (points.length <= 7) return points.map((p, i) => ({ index: i, label: p.label }))
    const targetCount = 7
    const ticks: { index: number; label: string }[] = []
    for (let k = 0; k < targetCount; k++) {
      const idx = Math.round((k / (targetCount - 1)) * (points.length - 1))
      if (!ticks.some((tk) => tk.index === idx)) {
        ticks.push({ index: idx, label: points[idx].label })
      }
    }
    return ticks
  }, [points])

  return (
    <section aria-labelledby="as-pnl-report" className="flex flex-col gap-5 border-b border-(--as-line) bg-(--as-bg) px-4 py-5">
      {/* Header: wraps cleanly without overlap on 1024px–1440px+ */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h2 id="as-pnl-report" className="text-base leading-[1.4] font-semibold tracking-[-0.32px] whitespace-nowrap text-(--as-ink)">
            {t.chartTitle}
          </h2>
          <div className="flex items-center gap-3.5">
            <span className="flex items-center gap-1.5 text-sm leading-none font-medium tracking-[-0.28px] whitespace-nowrap text-(--as-muted)">
              <ColorChip color="#0C8076" className="size-2.5 rounded-[3px]" />
              {metricLabel}
            </span>
            <button
              type="button"
              onClick={() => setCompare((v) => !v)}
              aria-pressed={compare}
              className={cn(
                "flex cursor-pointer items-center gap-1.5 rounded text-sm leading-none font-medium tracking-[-0.28px] whitespace-nowrap text-(--as-muted) outline-none",
                "transition-opacity duration-200",
                EASE,
                !compare && "opacity-45",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgba(12,128,118,0.5)]"
              )}
            >
              <ColorChip color="#d97706" className="size-2.5 rounded-[3px]" />
              {t.seriesCompare}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Metric Switcher */}
          <div
            role="group"
            aria-label="Chart metric"
            className="inline-flex h-[30px] items-center rounded-lg bg-(--as-sunken) p-0.5 shadow-(--as-shadow-control) max-md:h-10"
          >
            {(
              [
                ["pnl", t.metricCumPnl],
                ["equity", t.metricEquity],
                ["dailyPnl", t.metricDailyPnl],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setMetric(id)}
                className={cn(
                  "cursor-pointer rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                  metric === id ? "bg-(--as-blue) text-white shadow-xs" : "text-(--as-muted) hover:text-(--as-ink)"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Timeframe Menu (auto-closes on select) */}
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger render={<button type="button" className={controlClass} aria-label="Timeframe" />}>
              <Calendar className="size-3.5 text-(--as-subtle)" strokeWidth={1.9} />
              <span className="px-[2px] tracking-[-0.28px] whitespace-nowrap">
                {timeframes.find((f) => f.id === timeframe)?.label}
              </span>
              <ChevronDown className="size-3.5 text-(--as-subtle)" strokeWidth={1.9} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={6} className={cn(popupClass, "w-44")}>
              <DropdownMenuRadioGroup
                value={timeframe}
                onValueChange={(v) => {
                  setTimeframe(v as Timeframe)
                  setMenuOpen(false)
                }}
              >
                {timeframes.map((tf) => (
                  <DropdownMenuRadioItem
                    key={tf.id}
                    value={tf.id}
                    closeOnClick
                    className={menuItemClass}
                  >
                    {tf.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <VRule className="max-md:hidden" />

          <label className="flex cursor-pointer items-center gap-1.5 py-[5px]">
            <span className="px-[2px] text-sm leading-none font-medium tracking-[-0.28px] whitespace-nowrap text-(--as-muted)">
              <span className="max-xl:hidden">{t.compareToggle}</span>
              <span className="xl:hidden">{t.compareShort}</span>
            </span>
            <TealToggle checked={compare} onCheckedChange={setCompare} />
          </label>
        </div>
      </div>

      {/* Dynamic SVG Chart */}
      <div className="max-md:-mx-4 max-md:overflow-x-auto max-md:overscroll-x-contain max-md:px-4 max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden">
        <div className="flex flex-col gap-3 max-md:w-[720px]">
          <div
            role="img"
            tabIndex={0}
            aria-label={`${t.chartTitle} (${timeframe})`}
            onPointerDown={onPointerMove}
            onPointerMove={onPointerMove}
            onPointerLeave={(e) => e.pointerType === "mouse" && setHover(null)}
            onKeyDown={onKeyDown}
            onBlur={() => setHover(null)}
            className="relative w-full cursor-crosshair touch-pan-y max-md:touch-auto outline-none select-none [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[rgba(12,128,118,0.5)]"
            style={{ height: CHART_H }}
          >
            <svg
              viewBox={`0 0 1000 ${CHART_H}`}
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
            >
              <defs>
                <linearGradient id="arbAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0C8076" stopOpacity="0.34" />
                  <stop offset="65%" stopColor="#086057" stopOpacity="0.1" />
                  <stop offset="100%" stopColor="#021513" stopOpacity="0" />
                </linearGradient>
              </defs>

              {[0, 64, 128, 192, 256].map((y) => (
                <line
                  key={`h-${y}`}
                  x1="0"
                  x2="1000"
                  y1={y}
                  y2={y}
                  stroke="var(--as-line)"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                />
              ))}

              {Array.from({ length: Math.min(count, 12) }, (_, i) => {
                const total = Math.min(count, 12)
                const x = total <= 1 ? 500 : (i / (total - 1)) * 1000
                return (
                  <line
                    key={`v-${i}`}
                    x1={x}
                    x2={x}
                    y1="0"
                    y2={CHART_H}
                    stroke="var(--as-line)"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                )
              })}

              {areaPath && <path d={areaPath} fill="url(#arbAreaGrad)" />}

              {compare && comparePath && (
                <path
                  d={comparePath}
                  fill="none"
                  stroke="var(--as-orange)"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                  vectorEffect="non-scaling-stroke"
                />
              )}

              {primaryPath && (
                <path
                  d={primaryPath}
                  fill="none"
                  stroke="var(--as-accent-fg)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>

            {points.map((_, i) => {
              const tone =
                i === low
                  ? "bg-[rgba(229,72,77,0.1)]"
                  : i === high
                    ? "bg-[rgba(12,128,118,0.12)]"
                    : hover?.index === i
                      ? "bg-(--as-nav-hover)"
                      : ""
              if (!tone) return null
              return (
                <div
                  key={`band-${i}`}
                  aria-hidden
                  className={cn("pointer-events-none absolute top-0 h-full", tone)}
                  style={{ left: `${leftPct(i)}%`, width: `${colPct}%` }}
                />
              )
            })}

            {hover && (
              <div
                aria-hidden
                className="pointer-events-none absolute top-0 h-full w-px bg-(--as-subtle)"
                style={{ left: `${hover.x}%` }}
              />
            )}

            {Array.from(labelled).map((i) => {
              const pt = points[i]
              if (!pt) return null
              const val = values[i]
              const prev = prevValues[i]
              const pct = Math.min(Math.max(leftPct(i) + colPct / 2, 10), 90)
              const tag = i === high && hover?.index !== i ? t.bestDay : i === low && hover?.index !== i ? t.worstDay : pt.label
              return (
                <div key={`chip-${i}`} aria-hidden className="pointer-events-none">
                  <ValueChip
                    label={tag}
                    value={fmtCurrency(val, metric !== "equity")}
                    color={val < 0 && metric !== "equity" ? "var(--as-red)" : "var(--as-accent-fg)"}
                    style={{ left: `${pct}%`, top: 6 }}
                  />
                  {compare && (
                    <ValueChip
                      label={t.compareShort}
                      value={fmtCurrency(prev, metric !== "equity")}
                      color="var(--as-orange)"
                      style={{ left: `${pct}%`, top: CHART_H - 36 }}
                    />
                  )}
                </div>
              )
            })}
          </div>

          {/* Non-overlapping sparse X-axis Labels */}
          <div className="flex items-center justify-between text-xs leading-none font-medium tracking-[-0.24px] text-(--as-muted)">
            {axisTicks.map((tk) => (
              <span
                key={`${tk.index}-${tk.label}`}
                className={cn(
                  "whitespace-nowrap",
                  tk.index === low ? "text-(--as-red)" : tk.index === high ? "text-(--as-green)" : "text-(--as-muted)"
                )}
              >
                {tk.label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

function ValueChip({
  label,
  value,
  color,
  style,
}: {
  label: string
  value: string
  color: string
  style: CSSProperties
}) {
  return (
    <div
      className="as-mono absolute z-10 flex -translate-x-1/2 items-center justify-center gap-1.5 rounded-lg bg-(--as-surface) px-2.5 py-1.5 text-xs leading-none font-medium whitespace-nowrap shadow-(--as-shadow-control)"
      style={style}
    >
      <span className="text-(--as-subtle)">{label}:</span>
      <span className="font-semibold" style={{ color }}>
        {value}
      </span>
    </div>
  )
}

function TealToggle({ checked, onCheckedChange }: { checked: boolean; onCheckedChange: (v: boolean) => void }) {
  return (
    <SwitchPrimitive.Root
      checked={checked}
      onCheckedChange={(v) => onCheckedChange(v)}
      className={cn(
        "relative h-5 w-9 shrink-0 cursor-pointer overflow-hidden rounded-[100px] border-[0.5px] outline-none",
        "transition-[background-color,border-color] duration-200",
        EASE,
        "border-(--as-line) bg-(--as-sunken)",
        "data-checked:border-[#0C8076] data-checked:bg-[linear-gradient(90deg,#0C8076_0%,#086057_100%)]",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgba(12,128,118,0.5)]"
      )}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          "absolute top-[2px] left-[2px] size-4 rounded-full bg-white shadow-xs transition-transform duration-200 data-checked:translate-x-4 data-checked:bg-[#C6FFFC]",
          EASE
        )}
      />
    </SwitchPrimitive.Root>
  )
}
