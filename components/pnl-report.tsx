"use client"

import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { cn } from "@/lib/utils"
import { BREAKPOINTS, useMediaQuery } from "@/lib/use-media-query"
import {
  axis,
  bars,
  crosshair,
  domain,
  scale,
  series,
  type AxisApi,
  type ChartScale,
  type CrosshairApi,
  type SeriesApi,
} from "@/lib/chart-motion"
import type { DashboardPayload, PnlPoint, VenueId } from "@/lib/types"
import { VENUE_META } from "@/lib/venues"
import { useLocale, usePrivacy } from "./providers"

const DESKTOP_GEOM = {
  viewW: 1040,
  viewH: 290,
  pad: { l: 64, r: 18, t: 18, b: 28 },
  xaMin: 92,
} as const

const MOBILE_GEOM = {
  viewW: 360,
  viewH: 210,
  pad: { l: 42, r: 10, t: 14, b: 24 },
  xaMin: 68,
} as const

const SVG_NS = "http://www.w3.org/2000/svg"

type Timeframe = "24H" | "7D" | "30D" | "90D"
type MetricMode = "periodPnl" | "pnl" | "dailyPnl" | "equity"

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
  return `${sign}$${abs.toFixed(0)}`
}

const fmtTimestamp = (pt: PnlPoint, tf: Timeframe, locale: "en" | "id") => {
  if (tf === "24H" || tf === "7D") {
    const label = new Date(pt.timestamp).toLocaleString(locale === "id" ? "id-ID" : "en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "UTC",
    })
    return `${label} UTC`
  }
  return pt.fullDate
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

export function PnlReport({
  data,
  selectedVenue = "all",
}: {
  data: DashboardPayload
  selectedVenue?: VenueId | "all"
}) {
  const { locale, t } = useLocale()
  const { hideEquity } = usePrivacy()
  const isDesktopChart = useMediaQuery(BREAKPOINTS.md, true)
  const geom = isDesktopChart ? DESKTOP_GEOM : MOBILE_GEOM
  const viewW = geom.viewW
  const viewH = geom.viewH
  const xaMin = geom.xaMin
  const plot0 = geom.pad.l
  const plot1 = geom.pad.t
  const plot2 = geom.viewW - geom.pad.r
  const plot3 = geom.viewH - geom.pad.b
  const plotW = plot2 - plot0

  const [timeframe, setTimeframe] = useState<Timeframe>("30D")
  const [metric, setMetric] = useState<MetricMode>("periodPnl")
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  const [dragRange, setDragRange] = useState<{ start: number; end: number } | null>(null)

  const seriesSource = useMemo(() => {
    if (selectedVenue !== "all" && data.venuePnlSeries?.[selectedVenue]) {
      return data.venuePnlSeries[selectedVenue]!
    }
    return data.pnlSeries
  }, [data.pnlSeries, data.venuePnlSeries, selectedVenue])

  const points: PnlPoint[] = useMemo(() => seriesSource[timeframe] ?? [], [seriesSource, timeframe])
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

  const zeroPct = useMemo(() => {
    if (values.length === 0 || metric === "equity") return 100
    const dom = domain(values, { zero: true, count: 5, pad: 0.08 })
    const s = scale(dom, [plot3, plot1])
    const y0 = Math.min(Math.max(s(0), plot1), plot3)
    return ((y0 - plot1) / (plot3 - plot1)) * 100
  }, [values, metric, plot1, plot3])

  const { peakPnl, maxDrawdown, winRate } = useMemo(() => {
    if (points.length === 0) return { peakPnl: 0, maxDrawdown: 0, winRate: 0 }
    let runningPeak = -Infinity
    let maxDd = 0
    let peakPeriod = -Infinity
    let wins = 0
    let activeSteps = 0

    for (let i = 0; i < points.length; i++) {
      const periodVal = points[i].pnl - basePnl
      if (periodVal > peakPeriod) peakPeriod = periodVal
      if (points[i].pnl > runningPeak) runningPeak = points[i].pnl
      const dd = runningPeak - points[i].pnl
      if (dd > maxDd) maxDd = dd
      if (i > 0 || points.length === 1) {
        if (points[i].dailyPnl > 0.005) {
          wins++
          activeSteps++
        } else if (points[i].dailyPnl < -0.005) {
          activeSteps++
        }
      }
    }

    return {
      peakPnl: Number.isFinite(peakPeriod) ? peakPeriod : 0,
      maxDrawdown: -maxDd,
      winRate: activeSteps > 0 ? (wins / activeSteps) * 100 : 0,
    }
  }, [points, basePnl])

  const hidePrimary = hideEquity && metric === "equity"

  const activeRange = useMemo(
    () =>
      dragRange && dragRange.start !== dragRange.end
        ? {
            lo: Math.min(dragRange.start, dragRange.end),
            hi: Math.max(dragRange.start, dragRange.end),
          }
        : null,
    [dragRange]
  )

  const defaultValue = metric === "dailyPnl" ? values.reduce((s, v) => s + v, 0) : (values.at(-1) ?? 0)
  const scrubbedValue =
    activeRange && points[activeRange.lo] && points[activeRange.hi]
      ? (values[activeRange.hi] ?? 0) - (values[activeRange.lo] ?? 0)
      : hoverIdx !== null && values[hoverIdx] !== undefined
        ? values[hoverIdx]
        : defaultValue

  const headlinePct = useMemo(() => {
    if (points.length < 2) return null
    if (activeRange && points[activeRange.lo] && points[activeRange.hi]) {
      const eqStart = points[activeRange.lo].equity
      const delta = (values[activeRange.hi] ?? 0) - (values[activeRange.lo] ?? 0)
      return eqStart > 0 ? (delta / eqStart) * 100 : null
    }
    const idx = hoverIdx !== null ? hoverIdx : points.length - 1
    if (metric === "dailyPnl") return null
    if (baseEquity <= 0) return null
    const val = values[idx] ?? 0
    const baseVal = metric === "equity" ? (values[0] ?? 0) : metric === "pnl" ? basePnl : 0
    return ((val - baseVal) / baseEquity) * 100
  }, [points, activeRange, hoverIdx, metric, values, baseEquity, basePnl])

  const activeTimestampLabel = useMemo(() => {
    if (activeRange && points[activeRange.lo] && points[activeRange.hi]) {
      return `${fmtTimestamp(points[activeRange.lo], timeframe, locale)} → ${fmtTimestamp(points[activeRange.hi], timeframe, locale)}`
    }
    if (hoverIdx !== null && points[hoverIdx]) {
      return fmtTimestamp(points[hoverIdx], timeframe, locale)
    }
    return null
  }, [activeRange, hoverIdx, points, timeframe, locale])

  const isNegative = metric !== "equity" && scrubbedValue < -0.005

  const svgRef = useRef<SVGSVGElement | null>(null)
  const yAxisRef = useRef<SVGGElement | null>(null)
  const xAxisRef = useRef<SVGGElement | null>(null)
  const areaRef = useRef<SVGPathElement | null>(null)
  const lineRef = useRef<SVGPathElement | null>(null)
  const endDotRef = useRef<SVGCircleElement | null>(null)
  const barsGroupRef = useRef<SVGGElement | null>(null)
  const barElsRef = useRef<SVGPathElement[]>([])
  const guideRef = useRef<SVGLineElement | null>(null)
  const dotRef = useRef<SVGCircleElement | null>(null)
  const tipRef = useRef<HTMLDivElement | null>(null)
  const gradRef = useRef<SVGLinearGradientElement | null>(null)

  const ctrlRef = useRef<{
    x: ChartScale
    y: ChartScale
    xa: AxisApi
    ya: AxisApi
    main: SeriesApi
    ch: CrosshairApi
    lastKey: string
    lastSig: string
    dragAnchor: number | null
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

  const xOfIndex = (idx: number, pts: PnlPoint[], sx: ChartScale, mode: MetricMode) => {
    if (mode === "dailyPnl") {
      const n = Math.max(pts.length, 1)
      const step = plotW / n
      return plot0 + step * (idx + 0.5)
    }
    return sx(pts[idx]?.timestamp ?? 0)
  }

  useLayoutEffect(() => {
    const svg = svgRef.current
    const yg = yAxisRef.current
    const xg = xAxisRef.current
    const pathEl = lineRef.current
    const areaEl = areaRef.current
    const endDotEl = endDotRef.current
    const guideEl = guideRef.current
    const dotEl = dotRef.current
    const tipEl = tipRef.current

    if (!svg || !yg || !xg || !pathEl || !areaEl || !endDotEl || !guideEl || !dotEl || !tipEl) {
      return
    }

    yg.replaceChildren()
    xg.replaceChildren()
    barsGroupRef.current?.replaceChildren()
    barElsRef.current = []

    const plotTuple: [number, number, number, number] = [plot0, plot1, plot2, plot3]
    const initX = scale([0, 1], [plot0, plot2])
    const initY = scale([0, 100], [plot3, plot1])

    const ya = axis(yg, {
      scale: initY,
      orient: "left",
      count: 5,
      grid: plotW,
      format: (v) => fmtAxisUsd(v, liveRef.current.hideEquity && liveRef.current.metric === "equity"),
      duration: 0,
    })

    const xa = axis(xg, {
      scale: initX,
      orient: "bottom",
      time: true,
      utc: true,
      min: xaMin,
      duration: 0,
    })

    const main = series(pathEl, {
      x: initX,
      y: initY,
      area: areaEl,
      dot: endDotEl,
      curve: "monotone",
    })

    const ch = crosshair(svg, {
      count: () => liveRef.current.points.length,
      plot: plotTuple,
      guide: guideEl,
      dots: [dotEl],
      tip: tipEl,
      touchPin: true,
      at(i) {
        const cur = ctrlRef.current
        const st = liveRef.current
        if (!cur || i < 0 || i >= st.points.length) return null
        const step = plotW / Math.max(st.points.length, 1)
        const px = st.metric === "dailyPnl" ? plot0 + step * (i + 0.5) : cur.x(st.points[i]?.timestamp ?? 0)
        return {
          x: px,
          ys: [cur.y(st.values[i] ?? 0)],
        }
      },
      onMove(idx) {
        setHoverIdx(idx)
        const cur = ctrlRef.current
        if (cur && cur.dragAnchor !== null && idx !== null) {
          setDragRange({ start: cur.dragAnchor, end: idx })
        }
      },
      render(i, tip) {
        const st = liveRef.current
        const pt = st.points[i]
        if (!pt) return
        const val = st.values[i] ?? 0
        const maskPrimary = st.hideEquity && st.metric === "equity"

        const header = document.createElement("div")
        header.className = "mb-1.5 border-b border-(--as-line) pb-1 text-[11px] font-medium text-(--as-muted)"
        header.textContent = fmtTimestamp(pt, st.timeframe, st.locale)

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
            : val > 0.005
              ? "text-(--as-green)"
              : val < -0.005
                ? "text-(--as-red)"
                : "text-(--as-ink)"

        rows.push(makeRow(primaryLabel, fmtCurrency(val, st.metric !== "equity", maskPrimary), tone))

        if (st.metric !== "pnl") {
          const cumTone = pt.pnl > 0.005 ? "text-(--as-green)" : pt.pnl < -0.005 ? "text-(--as-red)" : "text-(--as-muted)"
          rows.push(makeRow(st.t.calCumPnl, fmtCurrency(pt.pnl, true, false), cumTone))
        }

        if (st.metric !== "dailyPnl") {
          const stepTone =
            pt.dailyPnl > 0.005 ? "text-(--as-green)" : pt.dailyPnl < -0.005 ? "text-(--as-red)" : "text-(--as-muted)"
          rows.push(
            makeRow(
              st.timeframe === "24H" || st.timeframe === "7D" ? "Δ Step" : st.t.seriesDaily,
              fmtCurrency(pt.dailyPnl, true, false),
              stepTone
            )
          )
        }

        if (st.metric !== "equity") {
          rows.push(makeRow(st.t.colEquity, fmtCurrency(pt.equity, false, st.hideEquity), "text-(--as-muted)"))
        }

        tip.replaceChildren(...rows)
      },
      say(i) {
        const st = liveRef.current
        const pt = st.points[i]
        if (!pt) return ""
        const mask = st.hideEquity && st.metric === "equity"
        return `${pt.fullDate}: ${fmtCurrency(st.values[i] ?? 0, st.metric !== "equity", mask)}`
      },
    })

    const getClientIdx = (clientX: number): number | null => {
      const cur = ctrlRef.current
      const pts = liveRef.current.points
      if (!cur || pts.length === 0) return null
      const r = svg.getBoundingClientRect()
      if (r.width <= 0) return null
      let sx = ((clientX - r.left) / r.width) * viewW
      const ctm = svg.getScreenCTM?.()
      if (ctm && svg.createSVGPoint) {
        try {
          const pt = svg.createSVGPoint()
          pt.x = clientX
          pt.y = r.top + r.height / 2
          sx = pt.matrixTransform(ctm.inverse()).x
        } catch {}
      }
      if (sx < plot0 - 8 || sx > plot2 + 8) return null
      let best = 0
      let bestDist = Infinity
      for (let i = 0; i < pts.length; i++) {
        const d = Math.abs(xOfIndex(i, pts, cur.x, liveRef.current.metric) - sx)
        if (d < bestDist) {
          bestDist = d
          best = i
        }
      }
      return best
    }

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") return
      if (e.button !== 0 && e.pointerType === "mouse") return
      const idx = getClientIdx(e.clientX)
      if (idx === null || !ctrlRef.current) return
      ctrlRef.current.dragAnchor = idx
      setDragRange({ start: idx, end: idx })
    }

    const endDrag = () => {
      if (ctrlRef.current) ctrlRef.current.dragAnchor = null
      setDragRange(null)
    }

    const onLeave = (e: PointerEvent) => {
      if (e.pointerType === "touch") return
      setHoverIdx(null)
      endDrag()
    }

    const onKeyClear = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setHoverIdx(null)
        endDrag()
      }
    }

    svg.addEventListener("pointerdown", onDown)
    window.addEventListener("pointerup", endDrag)
    window.addEventListener("pointercancel", endDrag)
    svg.addEventListener("pointerleave", onLeave)
    svg.addEventListener("keydown", onKeyClear)

    ctrlRef.current = {
      x: initX,
      y: initY,
      xa,
      ya,
      main,
      ch,
      lastKey: "",
      lastSig: "",
      dragAnchor: null,
    }

    return () => {
      svg.removeEventListener("pointerdown", onDown)
      window.removeEventListener("pointerup", endDrag)
      window.removeEventListener("pointercancel", endDrag)
      svg.removeEventListener("pointerleave", onLeave)
      svg.removeEventListener("keydown", onKeyClear)
      ch.destroy()
      main.destroy()
      ctrlRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewW, viewH, plot0, plot1, plot2, plot3, plotW, xaMin])

  useLayoutEffect(() => {
    const cur = ctrlRef.current
    const barsGroup = barsGroupRef.current
    if (!cur || !barsGroup) return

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
      barsGroup.replaceChildren()
      barElsRef.current = []
      if (lineRef.current) lineRef.current.setAttribute("d", "")
      if (areaRef.current) areaRef.current.setAttribute("d", "")
      return
    }

    const t0 = points[0].timestamp
    const t1 = points[count - 1].timestamp
    const modeKey = `${selectedVenue}|${timeframe}|${metric}|${viewW}`
    const modeChanged = cur.lastKey !== modeKey

    const vMin = Math.min(...values)
    const vMax = Math.max(...values)
    const dataSig = `${modeKey}|${count}|${t0}|${t1}|${(values.at(-1) ?? 0).toFixed(2)}|${vMin.toFixed(2)}|${vMax.toFixed(2)}|${hideEquity ? 1 : 0}`
    if (cur.lastSig === dataSig) {
      return
    }

    const duration = modeChanged && cur.lastKey !== "" ? 420 : 0
    const spanT = t1 - t0
    const nextX = scale(
      spanT > 0 ? [t0, t1] : [t0 - 3_600_000, t0 + 3_600_000],
      [plot0, plot2]
    )

    const nextDom = domain(values, {
      current: modeChanged ? undefined : cur.y.domain,
      zero: metric !== "equity",
      count: 5,
      keep: metric === "equity" ? 0.25 : 0.35,
      pad: 0.08,
    })
    const nextY = scale(nextDom, [plot3, plot1])

    cur.x = nextX
    cur.y = nextY
    cur.lastKey = modeKey
    cur.lastSig = dataSig

    cur.ya.update(nextY, { duration })
    cur.xa.update(nextX, { duration })

    if (metric !== "equity" && gradRef.current) {
      const y0 = Math.min(Math.max(nextY(0), plot1), plot3)
      const pct = ((y0 - plot1) / (plot3 - plot1)) * 100
      const stops = gradRef.current.querySelectorAll("stop")
      if (stops.length >= 5) {
        stops[1].setAttribute("offset", `${Math.max(0, pct - 1)}%`)
        stops[2].setAttribute("offset", `${pct}%`)
        stops[3].setAttribute("offset", `${Math.min(100, pct + 1)}%`)
      }
    }

    if (metric === "dailyPnl") {
      if (lineRef.current) lineRef.current.style.opacity = "0"
      if (areaRef.current) areaRef.current.style.opacity = "0"
      if (endDotRef.current) endDotRef.current.style.opacity = "0"
      barsGroup.style.opacity = "1"

      while (barElsRef.current.length < count) {
        const p = document.createElementNS(SVG_NS, "path")
        p.setAttribute("class", "cm-bar")
        barsGroup.appendChild(p)
        barElsRef.current.push(p)
      }
      while (barElsRef.current.length > count) {
        const extra = barElsRef.current.pop()
        extra?.remove()
      }

      const slotW = plotW / count
      const barW = Math.min(18, Math.max(3, slotW * 0.62))
      const items = values.map((val, idx) => {
        const el = barElsRef.current[idx]
        const cx = plot0 + slotW * (idx + 0.5)
        el.setAttribute("fill", val >= 0 ? "var(--as-green)" : "var(--as-red)")
        el.setAttribute("fill-opacity", "0.9")
        return {
          el,
          value: val,
          x: cx - barW / 2,
          width: barW,
        }
      })

      bars(items, {
        scale: nextY,
        base: nextY(0),
        r: 3,
        duration,
      })
    } else {
      barsGroup.style.opacity = "0"
      if (lineRef.current) lineRef.current.style.opacity = "1"
      if (areaRef.current) areaRef.current.style.opacity = "1"
      if (endDotRef.current) endDotRef.current.style.opacity = "1"

      const primaryPairs: Array<[number, number]> = points.map((p, i) => [p.timestamp, values[i] ?? 0])
      cur.main.update(primaryPairs, { x: nextX, y: nextY, duration })
    }

    cur.ch.refresh()
  }, [points, values, metric, timeframe, selectedVenue, hideEquity, locale, t, viewW, plot0, plot1, plot2, plot3, plotW])

  // Subtle bar dimming while hovering in Daily PnL bar mode
  useLayoutEffect(() => {
    if (metric !== "dailyPnl") return
    barElsRef.current.forEach((el, idx) => {
      el.setAttribute("fill-opacity", hoverIdx === null || hoverIdx === idx ? "0.9" : "0.32")
    })
  }, [hoverIdx, metric])

  const timeframes: Timeframe[] = ["24H", "7D", "30D", "90D"]
  const strokeToken = isNegative ? "var(--as-red)" : "var(--as-accent-fg)"

  const dragBox = useMemo(() => {
    if (!activeRange || points.length === 0) return null
    const n = points.length
    if (!points[activeRange.lo] || !points[activeRange.hi]) return null
    const t0 = points[0].timestamp
    const t1 = points[n - 1].timestamp
    const span = t1 - t0 || 1
    const calcX = (idx: number) =>
      metric === "dailyPnl"
        ? plot0 + (plotW / n) * (idx + 0.5)
        : plot0 + ((points[idx].timestamp - t0) / span) * plotW
    const xA = calcX(activeRange.lo)
    const xB = calcX(activeRange.hi)
    return {
      x: Math.min(xA, xB),
      width: Math.max(2, Math.abs(xB - xA)),
    }
  }, [activeRange, points, metric, plot0, plotW])

  return (
    <section
      aria-labelledby="as-pnl-report"
      className="flex flex-col gap-4 border-b border-(--as-line) bg-(--as-bg) px-6 py-6 max-md:px-4"
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex h-7 min-w-0 flex-1 flex-nowrap items-center gap-2.5 overflow-hidden">
            <h2 id="as-pnl-report" className="shrink-0 text-base leading-6 font-medium whitespace-nowrap text-(--as-ink)">
              {t.chartTitle}
            </h2>
            {selectedVenue !== "all" && (
              <span className="shrink-0 rounded-md bg-(--as-sunken) px-2 py-0.5 text-xs font-medium whitespace-nowrap text-(--as-muted)">
                {VENUE_META[selectedVenue].label}
              </span>
            )}
            <span className="as-mono min-w-0 truncate text-xs text-(--as-subtle) max-md:hidden">
              {activeTimestampLabel ?? ""}
            </span>
          </div>

          <div className="flex w-full shrink-0 flex-wrap items-center gap-2 lg:w-auto">
            <div
              role="group"
              aria-label="Chart metric"
              className="inline-grid h-8 items-center rounded-lg bg-(--as-sunken) p-0.5 shadow-(--as-shadow-control) max-md:grid max-md:h-10 max-md:w-full max-md:grid-cols-4 md:inline-flex"
            >
              {(
                [
                  ["periodPnl", t.metricPeriodPnl],
                  ["pnl", t.metricCumPnl],
                  ["dailyPnl", t.metricDailyPnl],
                  ["equity", t.metricEquity],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMetric(id)}
                  className={cn(
                    "cursor-pointer truncate rounded-md px-2.5 py-1 text-center text-xs font-medium whitespace-nowrap transition-colors max-md:h-9 max-md:px-1",
                    metric === id ? "bg-(--as-surface) text-(--as-ink) shadow-xs" : "text-(--as-muted) hover:text-(--as-ink)"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <div
              role="group"
              aria-label="Timeframe"
              className="inline-grid h-8 items-center rounded-lg bg-(--as-sunken) p-0.5 shadow-(--as-shadow-control) max-md:grid max-md:h-10 max-md:w-full max-md:grid-cols-4 md:inline-flex"
            >
              {timeframes.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={cn(
                    "as-mono cursor-pointer rounded-md px-2.5 py-1 text-center text-xs font-medium whitespace-nowrap transition-colors max-md:h-9 max-md:px-1",
                    timeframe === tf
                      ? "bg-(--as-surface) text-(--as-ink) shadow-xs"
                      : "text-(--as-muted) hover:text-(--as-ink)"
                  )}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex h-8 flex-nowrap items-baseline justify-between gap-3 overflow-hidden md:justify-start">
          <span
            className={cn(
              "as-mono shrink-0 text-2xl leading-8 font-semibold tracking-tight whitespace-nowrap",
              metric === "equity"
                ? "text-(--as-ink)"
                : scrubbedValue >= 0
                  ? "text-(--as-green)"
                  : "text-(--as-red)"
            )}
          >
            {fmtCurrency(scrubbedValue, metric !== "equity", hidePrimary)}
          </span>

          {headlinePct !== null && (
            <span
              className={cn(
                "as-mono shrink-0 rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap",
                headlinePct >= 0
                  ? "bg-(--as-green)/10 text-(--as-green)"
                  : "bg-(--as-red)/10 text-(--as-red)"
              )}
            >
              {headlinePct >= 0 ? "+" : ""}
              {headlinePct.toFixed(2)}%
            </span>
          )}

          {points.length > 0 && (
            <div className="flex min-w-0 items-center gap-3 overflow-hidden text-xs whitespace-nowrap text-(--as-subtle) max-md:hidden">
              <span className="shrink-0">
                {t.statPeak}{" "}
                <strong className="as-mono font-medium text-(--as-ink)">
                  {fmtCurrency(peakPnl, true, false)}
                </strong>
              </span>
              <span className="shrink-0">
                {t.statMaxDd}{" "}
                <strong className="as-mono font-medium text-(--as-red)">
                  {fmtCurrency(maxDrawdown, true, false)}
                </strong>
              </span>
              <span className="shrink-0">
                {t.statWinRate}{" "}
                <strong className="as-mono font-medium text-(--as-ink)">{winRate.toFixed(0)}%</strong>
              </span>
            </div>
          )}
        </div>

        {/* Dedicated Touch Readout Strip on Mobile (keeps numbers clearly readable above finger) */}
        <div className="flex h-7 items-center justify-between gap-2 rounded-lg bg-(--as-sunken) px-2.5 text-[11px] md:hidden">
          {hoverIdx !== null && points[hoverIdx] ? (
            <>
              <div className="flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap">
                <span className="as-mono shrink-0 font-medium text-(--as-ink)">
                  {fmtTimestamp(points[hoverIdx], timeframe, locale)}
                </span>
                <span
                  className={cn(
                    "as-mono truncate",
                    points[hoverIdx].dailyPnl >= 0 ? "text-(--as-green)" : "text-(--as-red)"
                  )}
                >
                  {timeframe === "24H" || timeframe === "7D" ? "Δ" : t.seriesDaily}:{" "}
                  {fmtCurrency(points[hoverIdx].dailyPnl, true, false)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => ctrlRef.current?.ch.hide({ grace: 0 })}
                className="shrink-0 cursor-pointer rounded bg-(--as-surface) px-2 py-0.5 text-[11px] font-medium text-(--as-accent-fg) shadow-xs"
              >
                {t.clearInspect}
              </button>
            </>
          ) : (
            <>
              <span className="truncate text-(--as-subtle)">{t.touchInspectHint}</span>
              {points.at(-1) && (
                <span className="as-mono shrink-0 text-(--as-subtle)">
                  {fmtTimestamp(points.at(-1)!, timeframe, locale)}
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {/* Motion-orchestrated interactive SVG chart — fits 100% cleanly on both mobile & desktop */}
      <div className="cm-chart relative w-full select-none">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${viewW} ${viewH}`}
          role="img"
          aria-label={`${t.chartTitle} (${timeframe})`}
          className={cn(
            "cm-svg w-full cursor-crosshair focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--as-accent-fg)",
            isDesktopChart ? "aspect-[1040/290]" : "aspect-[360/210]"
          )}
        >
          <defs>
            <clipPath id="as-pnl-plot-clip">
              <rect x={plot0} y={plot1 - 8} width={plotW + 6} height={plot3 - plot1 + 16} />
            </clipPath>
            <linearGradient
              ref={gradRef}
              id="as-pnl-area-grad"
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1={plot1}
              x2="0"
              y2={plot3}
            >
              {metric === "equity" ? (
                <>
                  <stop offset="0%" stopColor="var(--as-accent-fg)" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="var(--as-accent-fg)" stopOpacity="0.01" />
                </>
              ) : (
                <>
                  <stop offset="0%" stopColor="var(--as-green)" stopOpacity="0.22" />
                  <stop offset={`${Math.max(0, zeroPct - 1)}%`} stopColor="var(--as-green)" stopOpacity="0.03" />
                  <stop offset={`${zeroPct}%`} stopColor="var(--as-green)" stopOpacity="0" />
                  <stop offset={`${Math.min(100, zeroPct + 1)}%`} stopColor="var(--as-red)" stopOpacity="0.03" />
                  <stop offset="100%" stopColor="var(--as-red)" stopOpacity="0.18" />
                </>
              )}
            </linearGradient>
          </defs>

          <g ref={yAxisRef} className="cm-axis" transform={`translate(${plot0}, 0)`} />
          <g ref={xAxisRef} className="cm-axis" transform={`translate(0, ${plot3})`} />

          <g clipPath="url(#as-pnl-plot-clip)">
            {dragBox && (
              <rect
                x={dragBox.x}
                y={plot1}
                width={dragBox.width}
                height={plot3 - plot1}
                className="cm-range"
              />
            )}

            <g ref={barsGroupRef} />
            <path ref={areaRef} className="cm-area" />
            <path ref={lineRef} className="cm-line" style={{ stroke: strokeToken }} />
            <circle ref={endDotRef} className="cm-end-dot" r={isDesktopChart ? 3.5 : 3} style={{ fill: strokeToken }} />

            <line ref={guideRef} className="cm-guide" y1={plot1} y2={plot3} />
            <circle
              ref={dotRef}
              className="cm-dot"
              r={isDesktopChart ? 4.5 : 4}
              style={{ opacity: 0, fill: strokeToken }}
            />
          </g>
        </svg>

        {points.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-(--as-subtle)">
            {t.emptyTitle}
          </div>
        )}

        <div ref={tipRef} className="cm-tip" />
      </div>

      {points.length > 0 && (
        <div className="grid grid-cols-3 divide-x divide-(--as-line) rounded-lg bg-(--as-sunken) py-2 text-center text-[11px] md:hidden">
          <div className="flex flex-col gap-0.5 px-2">
            <span className="text-(--as-subtle)">{t.statPeak}</span>
            <strong className="as-mono font-medium text-(--as-ink)">{fmtCurrency(peakPnl, true, false)}</strong>
          </div>
          <div className="flex flex-col gap-0.5 px-2">
            <span className="text-(--as-subtle)">{t.statMaxDd}</span>
            <strong className="as-mono font-medium text-(--as-red)">{fmtCurrency(maxDrawdown, true, false)}</strong>
          </div>
          <div className="flex flex-col gap-0.5 px-2">
            <span className="text-(--as-subtle)">{t.statWinRate}</span>
            <strong className="as-mono font-medium text-(--as-ink)">{winRate.toFixed(0)}%</strong>
          </div>
        </div>
      )}
    </section>
  )
}
