import * as React from "react"
import * as PopoverPrimitive from "@radix-ui/react-popover"

import { cn } from "@/lib/utils"
import { usePortalContainer } from "@/provider/portal"

function Popover({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />
}

function PopoverTrigger({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverContent({
  container,
  className,
  style,
  align = "center",
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content> & Pick<React.ComponentProps<typeof PopoverPrimitive.Portal>, "container">) {
  const contextContainer = usePortalContainer()
  const portalContainer = container === undefined ? contextContainer : container
  const boundary = portalContainer?.nodeType === 1 ? portalContainer as Element : undefined
  return (
    <PopoverPrimitive.Portal container={portalContainer}>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        {...(boundary ? { collisionBoundary: boundary, collisionPadding: 8 } : {})}
        style={boundary ? {
          maxWidth: 'var(--radix-popover-content-available-width)',
          maxHeight: 'var(--radix-popover-content-available-height)',
          overflowY: 'auto',
          ...style,
        } : style}
        className={cn(
          "octo-popover-surface bg-popover text-popover-foreground z-80 w-72 origin-(--radix-popover-content-transform-origin) rounded-md border p-4 shadow-md outline-hidden",
          className
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  )
}

function PopoverAnchor({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />
}

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor }
