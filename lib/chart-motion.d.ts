export interface ChartScale {
  (v: number): number
  invert(p: number): number
  domain: [number, number]
  range: [number, number]
  k: number
  b: number
}

export interface SeriesOptions {
  x: ChartScale
  y: ChartScale
  area?: SVGPathElement | null
  dot?: SVGGraphicsElement | null
  curve?: "monotone" | "linear"
  base?: number
  morph?: number
  fade?: number
}

export interface SeriesApi {
  update(
    next: Array<[number, number]>,
    opts?: { x?: ChartScale; y?: ChartScale; duration?: number }
  ): Animation[]
  readonly data: Array<[number, number]>
  readonly x: ChartScale
  readonly y: ChartScale
  destroy(): void
}

export interface AxisOptions {
  scale: ChartScale
  orient: "left" | "right" | "top" | "bottom"
  count?: number
  time?: boolean
  format?: ((v: number) => string) | null
  grid?: number
  min?: number
  inset?: number
  utc?: boolean
  timeZone?: string
  tzOffsetMin?: number | null
  values?: number[]
  duration?: number
}

export interface AxisApi {
  update(
    nextScale: ChartScale,
    opts?: { duration?: number; timeZone?: string; tzOffsetMin?: number | null }
  ): Animation[]
}

export interface CrosshairOptions {
  count: () => number
  at(i: number): { x: number; ys: number[] } | null
  guide?: SVGLineElement | null
  dots?: SVGGraphicsElement[]
  tip?: HTMLElement | null
  render?: (i: number, tip: HTMLElement) => void
  plot: [number, number, number, number]
  gap?: number
  touchPin?: boolean
  onMove?: (i: number | null) => void
  say?: (i: number) => string
}

export interface CrosshairApi {
  show(i: number): void
  hide(opts?: { grace?: number }): void
  refresh(): void
  destroy(): void
}

export interface LegendOptions {
  onChange?: (activeKeys: Set<string>, toggledKey?: string, on?: boolean) => void
  selector?: string
}

export interface BarItem {
  el: SVGElement | HTMLElement
  value: number
  x?: number
  width?: number
}

export declare const EASE: string
export declare const OUT: string
export declare const IN: string
export declare const LINEAR: string
export declare const T: {
  morph: number
  rescale: number
  enter: number
  exit: number
  follow: number
  tip: number
  roll: number
  live: number
}

export declare function reduced(): boolean
export declare function scale(domain: [number, number], range: [number, number]): ChartScale
export declare function domain(
  values: number[],
  opts?: { current?: [number, number]; zero?: boolean; count?: number; keep?: number; pad?: number }
): [number, number]
export declare function ticks(min: number, max: number, count?: number): number[]
export declare function timeTicks(min: number, max: number, count?: number): number[]
export declare function timeFormat(min: number, max: number, utc?: boolean): (ms: number) => string
export declare function linePath(pts: Array<[number, number]>, curve?: "monotone" | "linear"): string
export declare function areaPath(
  pts: Array<[number, number]>,
  y0: number,
  curve?: "monotone" | "linear"
): string
export declare function barPath(
  x: number,
  y: number,
  w: number,
  h: number,
  opts?: { r?: number; orient?: "x" | "y" }
): string
export declare function series(path: SVGPathElement, opts: SeriesOptions): SeriesApi
export declare function bars(
  items: BarItem[],
  opts: {
    scale: ChartScale
    orient?: "x" | "y"
    base?: number
    band?: number
    r?: number
    duration?: number
    easing?: string
    stagger?: number
    maxStagger?: number
  }
): Animation[]
export declare function axis(g: SVGGElement, opts: AxisOptions): AxisApi
export declare function roll(
  el: HTMLElement,
  text: string | number,
  opts?: { duration?: number }
): void
export declare function crosshair(svg: SVGSVGElement, opts: CrosshairOptions): CrosshairApi
export declare function legend(
  root: HTMLElement,
  opts?: LegendOptions
): { keys(): Set<string>; destroy(): void }
export declare function toggle(el: SVGElement | HTMLElement, on: boolean, opts?: { duration?: number }): void
export declare function announce(text: string): void
