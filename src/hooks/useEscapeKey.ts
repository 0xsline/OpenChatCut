import { useEffect, useRef } from 'react';

/**
 * Escape closes the thing on top. Several dialogs only offered their × or an
 * overlay click, so the one key every desktop user reaches for did nothing.
 *
 * The handler is held in a ref so a caller need not memoize it, and the
 * listener sits on window so it fires whether or not focus is inside the
 * dialog. Pass `active: false` while something nested owns Escape (a key
 * capture, a confirm step) so the outer dialog does not swallow it.
 */
export function useEscapeKey(handler: () => void, active = true): void {
  const ref = useRef(handler);
  useEffect(() => { ref.current = handler; });
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      ref.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);
}
