import { RefObject, useEffect } from 'react';

function useClickOutside<T extends HTMLElement>(
  ref: RefObject<T>,
  handler: (event: PointerEvent | TouchEvent) => void,
  shouldIgnore?: (event: PointerEvent | TouchEvent) => boolean
): void {
  useEffect(() => {
    const ownerDocument = ref.current?.ownerDocument;
    if (!ownerDocument) return;
    const handleClickOutside = (event: PointerEvent | TouchEvent) => {
      if (shouldIgnore?.(event)) {
        return;
      }
      if (!ref.current || event.composedPath?.().includes(ref.current) || ref.current.contains(event.target as Node)) {
        return;
      }

      handler(event);
    };

    ownerDocument.addEventListener('pointerdown', handleClickOutside, true);
    ownerDocument.addEventListener('touchstart', handleClickOutside, true);

    return () => {
      ownerDocument.removeEventListener('pointerdown', handleClickOutside, true);
      ownerDocument.removeEventListener('touchstart', handleClickOutside, true);
    };
  }, [ref, handler, shouldIgnore]);
}

export default useClickOutside;
