import type { CSSProperties } from "react"
import { cn } from "@/lib/utils"

export const ASSET = (name: string) => `/figma/${name}`

export function FigmaImg({
  name,
  size = 14,
  width,
  height,
  className,
  alt = "",
  style,
}: {
  name: string
  size?: number
  width?: number
  height?: number
  className?: string
  alt?: string
  style?: CSSProperties
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={ASSET(name)}
      alt={alt}
      aria-hidden={alt ? undefined : true}
      width={width ?? size}
      height={height ?? size}
      draggable={false}
      className={cn("block max-w-none shrink-0 select-none", className)}
      style={style}
    />
  )
}

export function ColorChip({
  color,
  className,
}: {
  color: string
  className?: string
}) {
  return (
    <span
      aria-hidden
      className={cn("inline-block shrink-0 rounded-[3px]", className)}
      style={{ backgroundColor: color }}
    />
  )
}

export function VRule({ className }: { className?: string }) {
  return <span aria-hidden className={cn("h-4 w-px shrink-0 bg-(--as-line)", className)} />
}

export const controlClass = cn(
  "inline-flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-(--as-surface) px-3 max-md:h-10 max-md:px-3 text-sm leading-none font-medium text-(--as-muted) shadow-(--as-shadow-control) outline-none select-none",
  "transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
  "[@media(hover:hover)]:hover:bg-(--as-sunken) [@media(hover:hover)]:hover:text-(--as-ink) active:bg-(--as-hover) data-popup-open:bg-(--as-sunken)",
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--as-accent-fg)"
)

export const popupClass =
  "as-popup rounded-xl bg-(--as-surface) p-1 text-sm text-(--as-ink) shadow-(--as-shadow-popup) ring-0"

export const menuItemClass =
  "cursor-pointer rounded-lg px-2.5 py-2 max-md:py-2.5 text-sm font-normal text-(--as-muted) focus:bg-(--as-sunken) focus:text-(--as-ink)"
