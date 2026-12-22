"use client"

import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { Calendar, ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  axis,
  crosshair,
  domain,
  roll,
  scale,
  series,
  type AxisApi,
  type ChartScale,
  type CrosshairApi,
  type SeriesApi,
} from "@/lib/chart-motion"
import type { DashboardPayload, PnlPoint } from "@/lib/types"
import { useLocale, usePrivacy } from "./providers"
import { ColorChip, controlClass, menuItemClass, popupClass } from "./primitives"

const VIEW_W = 920
const VIEW_H = 300
const PAD = { l: 64, r: 18, t: 18, b: 28 }
const PLOT: [number, number, number, number] = [PAD.l, PAD.t, VIEW_W - PAD.r, VIEW_H - PAD.b]

type Timeframe = "24H" | "7D" | "30D" | "90D"
type MetricMode = "periodPnl" | "pnl" | "equity" | "dailyPnl"

const MASKED_USD = "$••••"

const fmtCurrency = (v: number, signed = false, hidden = false) => {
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

const fmtAxisUsd = (v: number, hidden = false) => {
  if (hidden) return MASKED_USD
  if (Math.abs(v) < 0.005) return "$0"
  const sign = v < 0 ? "-" : ""
  const abs = Math.abs(v)
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`
  if (abs >= 10_000) return `${sign}$${(abs / 1_000).toFixed(0)}k`
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`
  if (abs >= 100) return `${sign}$${abs.toFixed(0)}`
  return `${sign}$${abs.toFixed(0)}`
}

function makeRow(label: string, value: string, toneClass?: string) {
  const row = document.createElement("div")
  row.className = "flex items-center justify-between gap-4 leading-5"
  const k = document.createElement("span")
  k.className = "text-(--as-subtle)"
  k.textContent = label
  const v = document.createElement("span")
  v.className = cn("as-mono font-medium", toneClass ?? "text-(--as-ink)")
  v.textContent = value
  row.append(k, v)
  return row
}

export function PnlReport({ data }: { data: DashboardPayload }) {
  const { locale, t } = useLocale()
  const { hideEquity } = usePrivacy()
  const [timeframe, setTimeframe] = useState<Timeframe>("30D")
  const [metric, setMetric] = useState<MetricMode>("periodPnl")
  const [menuOpen, setMenuOpen] = useState(false)

  const points: PnlPoint[] = useMemo(() => data.pnlSeries[timeframe] ?? [], [data.pnlSeries, timeframe])
  const basePnl = points[0]?.pnl ?? 0
  const baseEquity = points[0]?.equity ?? 0

  const values = useMemo(
    () =>
      points.map((p) => {
        if (metric === "equity") return p.equity
        if (metric === "dailyPnl") return p.dailyPnl
        if (metric === "pnl") return p.pnl
        return p.pnl - basePnl
      }),
    [points, metric, basePnl]
  )

  const latestValue = values.at(-1) ?? 0
  const firstValue = values[0] ?? 0
  const headlineValue =
    metric === "dailyPnl" ? values.reduce((s, v) => s + v, 0) : latestValue
  const equityReturnPct =
    metric !== "dailyPnl" && baseEquity > 0
      ? ((metric === "equity" ? latestValue - firstValue : latestValue - (metric === "pnl" ? basePnl : 0)) /
          baseEquity) *
        100
      : null

  const isNegative = metric !== "equity" && headlineValue < -0.005

  const svgRef = useRef<SVGSVGElement | null>(null)
  const yAxisRef = useRef<SVGGElement | null>(null)
  const xAxisRef = useRef<SVGGElement | null>(null)
  const areaRef = useRef<SVGPathElement | null>(null)
  const lineRef = useRef<SVGPathElement | null>(null)
  const guideRef = useRef<SVGLineElement | null>(null)
  const dotRef = useRef<SVGCircleElement | null>(null)
  const tipRef = useRef<HTMLDivElement | null>(null)
  const rollRef = useRef<HTMLSpanElement | null>(null)

  const ctrlRef = useRef<{
    x: ChartScale
    y: ChartScale
    xa: AxisApi
    ya: AxisApi
    main: SeriesApi
    ch: CrosshairApi
    lastMetric: MetricMode
  } | null>(null)

  const liveRef = useRef({
    points,
    values,
    metric,
    timeframe,
    hideEquity,
    locale,
    t,
  })

  useLayoutEffect(() => {
    const svg = svgRef.current
    const yg = yAxisRef.current
    const xg = xAxisRef.current
    const pathEl = lineRef.current
    const areaEl = areaRef.current
    const guideEl = guideRef.current
    const dotEl = dotRef.current
    const tipEl = tipRef.current

    if (!svg || !yg || !xg || !pathEl || !areaEl || !guideEl || !dotEl || !tipEl) {
      return
    }

    const initX = scale([0, 1], [PLOT[0], PLOT[2]])
    const initY = scale([0, 100], [PLOT[3], PLOT[1]])

    const ya = axis(yg, {
      scale: initY,
      orient: "left",
      count: 5,
      grid: PLOT[2] - PLOT[0],
      format: (v) => fmtAxisUsd(v, liveRef.current.hideEquity),
      duration: 0,
    })

    const xa = axis(xg, {
      scale: initX,
      orient: "bottom",
      time: true,
      utc: true,
      count: 6,
      duration: 0,
    })

    const main = series(pathEl, {
      x: initX,
      y: initY,
      area: areaEl,
      curve: "monotone",
      base: 0,
    })

    const ch = crosshair(svg, {
      count: 0,
      plot: PLOT,
      guide: guideEl,
      dots: [dotEl],
      tip: tipEl,
      at(i) {
        const cur = ctrlRef.current
        const st = liveRef.current
        if (!cur || i < 0 || i >= st.points.length) return null
        return {
          x: cur.x(st.points[i].timestamp),
          ys: [cur.y(st.values[i] ?? 0)],
        }
      },
      render(i, tip) {
        const st = liveRef.current
        const pt = st.points[i]
        if (!pt) return
        const val = st.values[i] ?? 0

        const header = document.createElement("div")
        header.className = "mb-1.5 border-b border-(--as-line) pb-1 text-[11px] font-medium text-(--as-muted)"
        header.textContent =
          st.timeframe === "24H" || st.timeframe === "7D"
            ? new Date(pt.timestamp).toLocaleString(st.locale === "id" ? "id-ID" : "en-US", {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
                timeZone: "UTC",
              }) + " UTC"
            : pt.fullDate

        const rows: HTMLElement[] = [header]
        const primaryLabel =
          st.metric === "equity"
            ? st.t.seriesEquity
            : st.metric === "dailyPnl"
              ? st.t.seriesDaily
              : st.metric === "pnl"
                ? st.t.seriesPrimary
                : st.t.seriesPeriod

        const tone =
          st.metric === "equity"
            ? "text-(--as-ink)"
            : val > 0
              ? "text-(--as-green)"
              : val < 0
                ? "text-(--as-red)"
                : "text-(--as-ink)"

        rows.push(makeRow(primaryLabel, fmtCurrency(val, st.metric !== "equity", st.hideEquity), tone))

        if (st.metric !== "pnl") {
          const cumTone = pt.pnl > 0 ? "text-(--as-green)" : pt.pnl < 0 ? "text-(--as-red)" : "text-(--as-muted)"
          rows.push(makeRow(st.t.calCumPnl, fmtCurrency(pt.pnl, true, st.hideEquity), cumTone))
        }

        if (st.metric !== "dailyPnl") {
          const stepTone =
            pt.dailyPnl > 0 ? "text-(--as-green)" : pt.dailyPnl < 0 ? "text-(--as-red)" : "text-(--as-muted)"
          rows.push(makeRow(st.timeframe === "24H" || st.timeframe === "7D" ? "Δ Step" : st.t.seriesDaily, fmtCurrency(pt.dailyPnl, true, st.hideEquity), stepTone))
        }

        if (st.metric !== "equity") {
          rows.push(makeRow(st.t.colEquity, fmtCurrency(pt.equity, false, st.hideEquity), "text-(--as-muted)"))
        }

        if (pt.volume > 0) {
          rows.push(makeRow("Vol", fmtCurrency(pt.volume, false, st.hideEquity), "text-(--as-muted)"))
        }

        tip.replaceChildren(...rows)
      },
      say(i) {
        const st = liveRef.current
        const pt = st.points[i]
        if (!pt) return ""
        return `${pt.fullDate}: ${fmtCurrency(st.values[i] ?? 0, st.metric !== "equity", st.hideEquity)}`
      },
    })

    ctrlRef.current = {
      x: initX,
      y: initY,
      xa,
      ya,
      main,
      ch,
      lastMetric: "periodPnl",
    }

    return () => {
      ch.destroy()
      main.destroy()
      ctrlRef.current = null
    }
  }, [])

  useLayoutEffect(() => {
    const cur = ctrlRef.current
    if (!cur) return

    liveRef.current = {
      points,
      values,
      metric,
      timeframe,
      hideEquity,
      locale,
      t,
    }

    const count = points.length
    if (count === 0) {
      cur.ch.hide()
      return
    }

    const t0 = points[0].timestamp
    const t1 = points[count - 1].timestamp
    const spanT = t1 - t0
    const nextX = scale(
      spanT > 0 ? [t0, t1] : [t0 - 3_600_000, t0 + 3_600_000],
      [PLOT[0], PLOT[2]]
    )

    const metricChanged = cur.lastMetric !== metric
    const nextDom = domain(values, {
      current: metricChanged ? undefined : cur.y.domain,
      zero: metric !== "equity",
      count: 5,
      keep: metric === "equity" ? 0.35 : 0.55,
      pad: 0.08,
    })
    const nextY = scale(nextDom, [PLOT[3], PLOT[1]])

    const primaryPairs: Array<[number, number]> = points.map((p, i) => [p.timestamp, values[i] ?? 0])

    cur.x = nextX
    cur.y = nextY
    cur.lastMetric = metric

    cur.ya.update(nextY)
    cur.xa.update(nextX)
    cur.main.update(primaryPairs, { x: nextX, y: nextY })
    cur.ch.refresh()
  }, [points, values, metric, timeframe, hideEquity, locale, t])

  useLayoutEffect(() => {
    if (!rollRef.current) return
    roll(rollRef.current, fmtCurrency(headlineValue, metric !== "equity", hideEquity))
  }, [headlineValue, metric, hideEquity])

  const timeframes: { id: Timeframe; label: string }[] = [
    { id: "24H", label: t.period24h },
    { id: "7D", label: t.period7d },
    { id: "30D", label: t.period30d },
    { id: "90D", label: t.period90d },
  ]

  const metricLabel =
    metric === "equity"
      ? t.seriesEquity
      : metric === "dailyPnl"
        ? t.seriesDaily
        : metric === "pnl"
          ? t.seriesPrimary
          : t.seriesPeriod

  const strokeToken = isNegative ? "var(--as-red)" : "var(--as-accent-fg)"

  return (
    <section
      aria-labelledby="as-pnl-report"
      className="flex flex-col gap-5 border-b border-(--as-line) bg-(--as-bg) px-6 py-6 max-md:px-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-4">
            <h2 id="as-pnl-report" className="text-base leading-6 font-medium whitespace-nowrap text-(--as-ink)">
              {t.chartTitle}
            </h2>
            <span className="flex items-center gap-2 text-xs leading-4 font-normal whitespace-nowrap text-(--as-muted)">
              <ColorChip color={strokeToken} className="size-2.5" />
              {metricLabel}
            </span>
          </div>

          <div className="flex items-baseline gap-2.5">
            <span
              ref={rollRef}
              className={cn(
                "cm-roll as-mono text-2xl leading-8 font-semibold tracking-tight",
                metric === "equity"
                  ? "text-(--as-ink)"
                  : headlineValue >= 0
                    ? "text-(--as-green)"
                    : "text-(--as-red)"
              )}
            >
              {fmtCurrency(headlineValue, metric !== "equity", hideEquity)}
            </span>
            {equityReturnPct !== null && points.length > 1 && (
              <span
                className={cn(
                  "as-mono rounded px-1.5 py-0.5 text-xs font-medium",
                  equityReturnPct >= 0
                    ? "bg-(--as-green)/10 text-(--as-green)"
                    : "bg-(--as-red)/10 text-(--as-red)"
                )}
              >
                {equityReturnPct >= 0 ? "+" : ""}
                {equityReturnPct.toFixed(2)}% ({timeframe})
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Chart metric"
            className="inline-flex h-8 items-center rounded-lg bg-(--as-sunken) p-0.5 shadow-(--as-shadow-control) max-md:h-10"
          >
            {(
              [
                ["periodPnl", t.metricPeriodPnl],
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
                  "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                  metric === id ? "bg-(--as-surface) text-(--as-ink) shadow-xs" : "text-(--as-muted) hover:text-(--as-ink)"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger render={<button type="button" className={controlClass} aria-label="Timeframe" />}>
              <Calendar className="size-4 text-(--as-subtle)" strokeWidth={1.5} />
              <span className="whitespace-nowrap">{timeframes.find((f) => f.id === timeframe)?.label}</span>
              <ChevronDown className="size-4 text-(--as-subtle)" strokeWidth={1.5} />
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
                  <DropdownMenuRadioItem key={tf.id} value={tf.id} closeOnClick className={menuItemClass}>
                    {tf.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Motion-orchestrated SVG chart */}
      <div className="max-md:-mx-4 max-md:overflow-x-auto max-md:overscroll-x-contain max-md:px-4 max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden">
        <div className="cm-chart relative w-full max-md:min-w-[640px]">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            role="img"
            aria-label={`${t.chartTitle} (${timeframe})`}
            className="cm-svg aspect-[920/300] w-full max-h-[320px] cursor-crosshair focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--as-accent-fg)"
          >
            <defs>
              <linearGradient id="as-pnl-area-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={strokeToken} stopOpacity="0.18" />
                <stop offset="75%" stopColor={strokeToken} stopOpacity="0.03" />
                <stop offset="100%" stopColor={strokeToken} stopOpacity="0" />
              </linearGradient>
            </defs>

            <g ref={yAxisRef} className="cm-axis" transform={`translate(${PLOT[0]}, 0)`} />
            <g ref={xAxisRef} className="cm-axis" transform={`translate(0, ${PLOT[3]})`} />

            <path ref={areaRef} className="cm-area" />
            <path ref={lineRef} className="cm-line" style={{ stroke: strokeToken }} />

            <line ref={guideRef} className="cm-guide" y1={PLOT[1]} y2={PLOT[3]} />
            <circle
              ref={dotRef}
              className="cm-dot"
              r={4.5}
              style={{ opacity: 0, fill: strokeToken }}
            />
          </svg>

          <div ref={tipRef} className="cm-tip" />
        </div>
      </div>
    </section>
  )
}
