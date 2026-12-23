"use client"

import type { ReactElement, ReactNode } from "react"
import { Dialog } from "@base-ui/react/dialog"
import { Drawer } from "@base-ui/react/drawer"
import { X } from "lucide-react"
import { cn } from "@/lib/utils"
import { BREAKPOINTS, useMediaQuery } from "@/lib/use-media-query"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { popupClass } from "./primitives"

export function useIsPhone() {
  return !useMediaQuery(BREAKPOINTS.md, true)
}

type SheetProps = {
  title: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  trigger?: ReactElement
  footer?: ReactNode
  action?: ReactNode
  children: ReactNode
}

export function BottomSheet({ title, open, onOpenChange, trigger, footer, action, children }: SheetProps) {
  return (
    <Drawer.Root open={open} onOpenChange={(o) => onOpenChange?.(o)}>
      {trigger && <Drawer.Trigger render={trigger} />}
      <Drawer.Portal>
        <Drawer.Backdrop
          className={cn(
            "fixed inset-0 z-[60] min-h-dvh bg-(--bg-overlay)",
            "opacity-[calc(1-var(--drawer-swipe-progress))] transition-opacity duration-[400ms] ease-drawer",
            "data-swiping:duration-0 data-starting-style:opacity-0 data-ending-style:opacity-0"
          )}
        />
        <Drawer.Viewport className="fixed inset-0 z-[60] flex items-end justify-center">
          <Drawer.Popup
            className={cn(
              "as-popup flex max-h-[85dvh] w-full flex-col rounded-t-2xl bg-(--as-surface) text-sm text-(--as-ink) outline-none",
              "shadow-(--as-shadow-popup)",
              "[transform:translateY(var(--drawer-swipe-movement-y))] transition-transform duration-[400ms] ease-drawer",
              "data-swiping:select-none data-starting-style:[transform:translateY(100%)] data-ending-style:[transform:translateY(100%)]",
              "data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)]"
            )}
          >
            <div aria-hidden className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-(--as-line)" />
            <div className="flex shrink-0 items-center justify-between gap-3 px-4 pt-2 pb-1">
              <Drawer.Title className="text-base leading-10 font-semibold tracking-[-0.32px] text-(--as-ink)">{title}</Drawer.Title>
              {action}
            </div>
            <Drawer.Content className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[calc(12px+env(safe-area-inset-bottom,0px))]">
              {children}
            </Drawer.Content>
            {footer && (
              <div className="flex shrink-0 gap-2 border-t border-(--as-line) px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom,0px))]">
                {footer}
              </div>
            )}
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  )
}

export const SheetClose = Drawer.Close

export function AdaptiveModal({
  title,
  description,
  open,
  onOpenChange,
  footer,
  children,
}: {
  title: string
  description?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  footer?: ReactNode
  children: ReactNode
}) {
  const phone = useIsPhone()

  if (phone) {
    return (
      <BottomSheet title={title} open={open} onOpenChange={onOpenChange} footer={footer}>
        <div className="px-2 pb-2">
          {description && <p className="mb-3 text-xs text-(--as-muted)">{description}</p>}
          {children}
        </div>
      </BottomSheet>
    )
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[60] bg-(--bg-overlay) transition-opacity duration-200 data-starting-style:opacity-0 data-ending-style:opacity-0" />
        <Dialog.Viewport className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <Dialog.Popup
            className={cn(
              popupClass,
              "w-full max-w-[440px] p-5 outline-none transition-[transform,opacity] duration-200",
              "data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0"
            )}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <Dialog.Title className="text-base font-semibold text-(--as-ink)">{title}</Dialog.Title>
                {description && (
                  <Dialog.Description className="mt-1 text-xs text-(--as-muted)">{description}</Dialog.Description>
                )}
              </div>
              <Dialog.Close
                aria-label="Close"
                className="-m-1 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-(--as-subtle) hover:bg-(--as-sunken) hover:text-(--as-ink)"
              >
                <X className="size-4" strokeWidth={1.5} />
              </Dialog.Close>
            </div>
            <div>{children}</div>
            {footer && <div className="mt-5 flex items-center justify-end gap-2 border-t border-(--as-line) pt-4">{footer}</div>}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function AdaptivePopover({
  title,
  trigger,
  tooltip,
  open,
  onOpenChange,
  align = "end",
  className,
  action,
  children,
}: {
  title: string
  trigger: ReactElement
  tooltip?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  align?: "start" | "center" | "end"
  className?: string
  action?: ReactNode
  children: ReactNode | ((phone: boolean) => ReactNode)
}) {
  const phone = useIsPhone()
  const content = typeof children === "function" ? children(phone) : children

  if (phone) {
    return (
      <BottomSheet title={title} open={open} onOpenChange={onOpenChange} trigger={trigger} action={action}>
        {content}
      </BottomSheet>
    )
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      {tooltip ? (
        <Tooltip>
          <TooltipTrigger render={<PopoverTrigger render={trigger} />} />
          <TooltipContent side="bottom" className="as-popup">
            {tooltip}
          </TooltipContent>
        </Tooltip>
      ) : (
        <PopoverTrigger render={trigger} />
      )}
      <PopoverContent align={align} sideOffset={8} className={cn(popupClass, className)}>
        {content}
      </PopoverContent>
    </Popover>
  )
}
