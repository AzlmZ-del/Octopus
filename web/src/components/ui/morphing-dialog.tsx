import React, {
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  motion,
  AnimatePresence,
  MotionConfig,
  useIsPresent,
  Transition,
  Variant,
} from 'motion/react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { XIcon } from 'lucide-react';
import useClickOutside from '@/hooks/useClickOutside';
import { usePortalContainer } from '@/provider/portal';

export type MorphingDialogContextType = {
  isOpen: boolean;
  setIsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  uniqueId: string;
  triggerRef: React.RefObject<HTMLDivElement>;
};

const MorphingDialogContext =
  React.createContext<MorphingDialogContextType | null>(null);

function useMorphingDialog() {
  const context = useContext(MorphingDialogContext);
  if (!context) {
    throw new Error(
      'useMorphingDialog must be used within a MorphingDialogProvider'
    );
  }
  return context;
}

export type MorphingDialogProviderProps = {
  children: React.ReactNode;
  transition?: Transition;
};

function MorphingDialogProvider({
  children,
  transition,
}: MorphingDialogProviderProps) {
  const [isOpen, setIsOpen] = useState(false);
  const uniqueId = useId();
  const triggerRef = useRef<HTMLDivElement>(null!);

  const contextValue = useMemo(
    () => ({
      isOpen,
      setIsOpen,
      uniqueId,
      triggerRef,
    }),
    [isOpen, uniqueId]
  );

  return (
    <MorphingDialogContext.Provider value={contextValue}>
      <MotionConfig transition={transition}>{children}</MotionConfig>
    </MorphingDialogContext.Provider>
  );
}

export type MorphingDialogProps = {
  children: React.ReactNode;
  transition?: Transition;
};

function MorphingDialog({ children, transition }: MorphingDialogProps) {
  return (
    <MorphingDialogProvider>
      <MotionConfig transition={transition}>{children}</MotionConfig>
    </MorphingDialogProvider>
  );
}

export type MorphingDialogTriggerProps = {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  triggerRef?: React.RefObject<HTMLDivElement> | null;
};

function MorphingDialogTrigger({
  children,
  className,
  style,
  triggerRef: triggerRefProp,
}: MorphingDialogTriggerProps) {
  const { setIsOpen, isOpen, uniqueId, triggerRef } = useMorphingDialog();

  const handleClick = useCallback(() => {
    setIsOpen(!isOpen);
  }, [isOpen, setIsOpen]);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        setIsOpen(!isOpen);
      }
    },
    [isOpen, setIsOpen]
  );

  // Important: when dialog is open, framer-motion shared-layout can temporarily
  // "flash" the trigger back into its original position during internal re-layouts.
  // To make this robust, we render a non-motion placeholder (still in layout flow)
  // instead of the motion trigger while open.
  if (isOpen) {
    return (
      <div
        ref={triggerRefProp ?? triggerRef}
        className={cn('relative', className)}
        style={{ ...style, visibility: 'hidden', pointerEvents: 'none' }}
        aria-hidden
      >
        {children}
      </div>
    );
  }

  return (
    <motion.div
      ref={triggerRefProp ?? triggerRef}
      layoutId={`dialog-${uniqueId}`}
      className={cn('relative cursor-pointer', className)}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      style={style}
      aria-haspopup='dialog'
      aria-expanded={isOpen}
      aria-controls={`motion-ui-morphing-dialog-content-${uniqueId}`}
      aria-label={`Open dialog ${uniqueId}`}
      role='button'
      tabIndex={0}
    >
      {children}
    </motion.div>
  );
}

export type MorphingDialogContentProps = {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  dismissOnClickOutside?: boolean;
};

function MorphingDialogContent({
  children,
  className,
  style,
  dismissOnClickOutside = true,
}: MorphingDialogContentProps) {
  const { setIsOpen, isOpen, uniqueId } = useMorphingDialog();
  const portalContainer = usePortalContainer();
  const present = useIsPresent();
  const keyboardClosed = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null!);
  const firstFocusableElementRef = useRef<HTMLElement | null>(null);
  const lastFocusableElementRef = useRef<HTMLElement | null>(null);

  const overlaySelector = '[role="listbox"]:not([data-state="closed"]), [data-slot="select-content"]:not([data-state="closed"]), [data-slot="popover-content"]:not([data-state="closed"])';
  const getScope = () => portalContainer ?? containerRef.current?.getRootNode() as Document | ShadowRoot | undefined;

  const handleKeyDown = useCallback((event: KeyboardEvent | React.KeyboardEvent<HTMLDivElement>) => {
    if (!isOpen || !present || keyboardClosed.current || event.defaultPrevented) return;
    if (event.key === 'Escape') {
      if (getScope()?.querySelector(overlaySelector)) return;
      event.preventDefault();
      event.stopPropagation();
      keyboardClosed.current = true;
      containerRef.current?.setAttribute('data-octo-dialog-state', 'closed');
      setIsOpen(false);
    }
    if (event.key === 'Tab') {
      const first = firstFocusableElementRef.current, last = lastFocusableElementRef.current;
      if (!first || !last) return;
      const root = containerRef.current?.getRootNode() as Document | ShadowRoot | undefined;
      const focused = root?.activeElement ?? containerRef.current?.ownerDocument.activeElement;
      if (event.shiftKey ? focused === first : focused === last) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
  }, [isOpen, present, portalContainer, setIsOpen]);

  useEffect(() => {
    if (!isOpen || !present) return;
    const owner = containerRef.current?.ownerDocument;
    const fallback = (event: KeyboardEvent) => {
      const boundary = portalContainer ?? containerRef.current;
      const path = event.composedPath();
      if (boundary && !path.includes(boundary) && !path.some(node => 'nodeType' in node && boundary.contains(node as Node))) return;
      handleKeyDown(event);
    };
    owner?.addEventListener('keydown', fallback);
    return () => owner?.removeEventListener('keydown', fallback);
  }, [isOpen, present, portalContainer, handleKeyDown]);

  useEffect(() => {
    if (!isOpen || !present) return;
    keyboardClosed.current = false;
    const focusableElements = containerRef.current?.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    firstFocusableElementRef.current = focusableElements?.[0] ?? null;
    lastFocusableElementRef.current = focusableElements?.[focusableElements.length - 1] ?? null;
    // Avoid opening the software keyboard on touch devices or a tooltip on initial focus.
    if (containerRef.current?.ownerDocument.defaultView?.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      const initial = Array.from(focusableElements ?? []).find(node => !node.closest('[data-slot="tooltip-trigger"]')) ?? firstFocusableElementRef.current;
      initial?.focus();
    }
  }, [isOpen, present]);

  useClickOutside(
    containerRef,
    () => {
      if (isOpen && present && !keyboardClosed.current && dismissOnClickOutside) {
        setIsOpen(false);
      }
    },
    (event) => {
      const path = event.composedPath();
      const insideOverlay = path.some(node =>
        typeof (node as Element).closest === 'function' && (node as Element).closest(overlaySelector)
      );
      return insideOverlay || !!getScope()?.querySelector(overlaySelector);
    }
  );

  return (
    <motion.div
      ref={containerRef}
      layoutId={`dialog-${uniqueId}`}
      data-octo-dialog-state={isOpen && present ? 'open' : 'closed'}
      onKeyDown={handleKeyDown}
      className={cn('m-auto overflow-hidden', className)}
      style={style}
      role='dialog'
      aria-modal='true'
      aria-labelledby={`motion-ui-morphing-dialog-title-${uniqueId}`}
      aria-describedby={`motion-ui-morphing-dialog-description-${uniqueId}`}
    >
      {children}
    </motion.div>
  );
}

export type MorphingDialogContainerProps = {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
};

function MorphingDialogContainer({ children }: MorphingDialogContainerProps) {
  const { isOpen, uniqueId } = useMorphingDialog();
  const portalContainer = usePortalContainer();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    // Schedule state update for next tick to avoid synchronous update warning
    const timer = setTimeout(() => setMounted(true), 0);
    return () => {
      clearTimeout(timer);
      setMounted(false);
    };
  }, []);

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence initial={false} mode='sync'>
      {isOpen && (
        <>
          <motion.div
            key={`backdrop-${uniqueId}`}
            className={cn(portalContainer ? 'absolute' : 'fixed', 'octo-dialog-backdrop inset-0 h-full w-full bg-white/40 backdrop-blur-xs dark:bg-black/40 z-50')}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          {/* 居中不能用 items-center: 子项比容器高时, flex 居中会让它向上下两侧等量溢出,
              顶部被顶出视口且滚不回来 —— 移动端弹窗比可视区高的情形(软键盘弹出、地址栏占位)
              正好落在这个形态上, 表现就是"上半部分被顶了上去"。
              改成容器自己可滚动 + 子项 m-auto: 放得下时仍然居中, 放不下时顶部可达。
              m-auto 落在子项上(见 MorphingDialogContent), 这里不再需要 items-center。 */}
          <div className={cn(portalContainer ? 'absolute' : 'fixed', 'octo-dialog-wrap inset-0 z-50 flex overflow-y-auto overscroll-contain p-4')}>
            {children}
          </div>
        </>
      )}
    </AnimatePresence>,
    portalContainer ?? document.body
  );
}

export type MorphingDialogTitleProps = {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
};

function MorphingDialogTitle({
  children,
  className,
  style,
}: MorphingDialogTitleProps) {
  const { uniqueId } = useMorphingDialog();

  return (
    <motion.div
      layoutId={`dialog-title-container-${uniqueId}`}
      className={className}
      style={style}
      layout
    >
      {children}
    </motion.div>
  );
}

export type MorphingDialogSubtitleProps = {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
};

function MorphingDialogSubtitle({
  children,
  className,
  style,
}: MorphingDialogSubtitleProps) {
  const { uniqueId } = useMorphingDialog();

  return (
    <motion.div
      layoutId={`dialog-subtitle-container-${uniqueId}`}
      className={className}
      style={style}
    >
      {children}
    </motion.div>
  );
}

export type MorphingDialogDescriptionProps = {
  children: React.ReactNode;
  className?: string;
  disableLayoutAnimation?: boolean;
  variants?: {
    initial: Variant;
    animate: Variant;
    exit: Variant;
  };
};

function MorphingDialogDescription({
  children,
  className,
  variants,
  disableLayoutAnimation,
}: MorphingDialogDescriptionProps) {
  const { uniqueId } = useMorphingDialog();

  return (
    <motion.div
      key={`dialog-description-${uniqueId}`}
      layoutId={
        disableLayoutAnimation
          ? undefined
          : `dialog-description-content-${uniqueId}`
      }
      variants={variants}
      className={className}
      initial='initial'
      animate='animate'
      exit='exit'
      id={`dialog-description-${uniqueId}`}
    >
      {children}
    </motion.div>
  );
}

export type MorphingDialogImageProps = {
  src: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
};

function MorphingDialogImage({
  src,
  alt,
  className,
  style,
}: MorphingDialogImageProps) {
  const { uniqueId } = useMorphingDialog();

  return (
    <motion.img
      src={src}
      alt={alt}
      className={cn(className)}
      layoutId={`dialog-img-${uniqueId}`}
      style={style}
    />
  );
}

export type MorphingDialogCloseProps = {
  children?: React.ReactNode;
  className?: string;
  variants?: {
    initial: Variant;
    animate: Variant;
    exit: Variant;
  };
};

function MorphingDialogClose({
  children,
  className,
  variants,
}: MorphingDialogCloseProps) {
  const { setIsOpen, uniqueId } = useMorphingDialog();

  const handleClose = useCallback(() => {
    setIsOpen(false);
  }, [setIsOpen]);

  return (
    <motion.button
      onClick={handleClose}
      type='button'
      aria-label='Close dialog'
      key={`dialog-close-${uniqueId}`}
      className={cn('absolute top-6 right-6', className)}
      initial='initial'
      animate='animate'
      exit='exit'
      variants={variants}
    >
      {children || <XIcon size={24} />}
    </motion.button>
  );
}

export {
  MorphingDialog,
  MorphingDialogTrigger,
  MorphingDialogContainer,
  MorphingDialogContent,
  MorphingDialogClose,
  MorphingDialogTitle,
  MorphingDialogSubtitle,
  MorphingDialogDescription,
  MorphingDialogImage,
  useMorphingDialog,
};
