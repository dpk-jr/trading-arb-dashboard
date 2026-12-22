import type { CSSProperties, ReactNode } from "react"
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

export function MaskIcon({ name, size = 14, className }: { name: string; size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("as-mask", className)}
      style={{ width: size, height: size, "--as-icon": `url(${ASSET(name)})` } as CSSProperties}
    />
  )
}

export function PersonAvatar({ color }: { color: string }) {
  return (
    <span className="relative size-4 shrink-0 overflow-hidden rounded-full" style={{ background: color }}>
      <FigmaImg name="avatar.svg" size={16} className="absolute inset-0" />
    </span>
  )
}

export function ColorChip({
  color,
  className,
  children,
}: {
  color: string
  className?: string
  children?: ReactNode
}) {
  return (
    <span
      aria-hidden
      className={cn("as-chip inline-flex shrink-0 items-center justify-center overflow-hidden", className)}
      style={{ "--as-chip-color": color } as CSSProperties}
    >
      {children}
    </span>
  )
}

export function VRule({ className }: { className?: string }) {
  return <span aria-hidden className={cn("h-3 w-px shrink-0 bg-(--as-line)", className)} />
}

export const controlClass = cn(
  "inline-flex h-[30px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-(--as-surface) px-2.5 max-md:h-10 max-md:px-3 text-sm leading-none font-medium text-(--as-muted) shadow-(--as-shadow-control) outline-none select-none",
  "transition-[background-color,box-shadow,color] duration-[120ms] ease-[cubic-bezier(0.23,1,0.32,1)]",
  "[@media(hover:hover)]:hover:bg-(--as-sunken) [@media(hover:hover)]:hover:text-(--as-ink) active:bg-(--as-hover) data-popup-open:bg-(--as-sunken)",
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgba(12,128,118,0.5)]"
)

export const popupClass =
  "as-popup rounded-xl bg-(--as-surface) p-1 text-sm text-(--as-ink) shadow-(--as-shadow-popup) ring-0"

export const menuItemClass =
  "cursor-pointer rounded-md px-2 py-1.5 max-md:py-2.5 text-sm font-medium text-(--as-muted) focus:bg-(--as-sunken) focus:text-(--as-ink)"
