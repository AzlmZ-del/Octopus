import * as React from "react"
import { Tooltip as TooltipPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"
import { usePortalContainer } from "@/provider/portal"

// TooltipProvider 统一配置应用内 Tooltip 的打开延迟。
function TooltipProvider({
  delayDuration = 0,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  )
}

// Tooltip 管理单个提示浮层的打开状态。
function Tooltip({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

// TooltipTrigger 声明提示浮层对应的触发元素。
function TooltipTrigger({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

// TooltipContent 在 Portal 中渲染带箭头的提示浮层。
function TooltipContent({
  container,
  className,
  sideOffset = 0,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content> & Pick<React.ComponentProps<typeof TooltipPrimitive.Portal>, "container">) {
  const contextContainer = usePortalContainer()
  return (
    <TooltipPrimitive.Portal container={container === undefined ? contextContainer : container}>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          "z-50 w-fit origin-(--radix-tooltip-content-transform-origin) animate-in rounded-md border border-border bg-card px-3 py-1.5 text-xs text-balance text-card-foreground shadow-md fade-in-0 zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95",
          className
        )}
        {...props}
      >
        {children}
        {/* Arrow matches the reference build: card fill with a border-colored outline. */}
        <TooltipPrimitive.Arrow asChild width={14} height={7}>
          <svg width={14} height={7} viewBox="0 0 14 7" preserveAspectRatio="none" style={{ overflow: "visible" }}>
            <polygon points="0.5,-1 13.5,-1 13.5,0.5 7,6.75 0.5,0.5" fill="var(--card)" />
            <polyline points="0.5,0.5 7,6.75 13.5,0.5" fill="none" stroke="var(--border)" strokeWidth={1.15} strokeLinejoin="round" />
          </svg>
        </TooltipPrimitive.Arrow>
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
