import { useLayoutEffect, useRef } from "react";

/**
 * Keeps the keyboard user's place. When the control that had the focus is removed from the page (a closed
 * editor, a deleted row, the save bar), the browser drops the focus to the top of the page; this puts it on
 * the element `find` returns instead, or once it returns one: a page that loads again has no heading
 * for a while. The page doesn't scroll for it.
 */
export function useFocusFallback(find: () => HTMLElement | null): void {
  const last = useRef<Element | null>(null);

  useLayoutEffect(() => {
    const onFocus = (e: FocusEvent) => { last.current = e.target as Element; };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, []);

  // After every render: the only moment a control can have been removed
  useLayoutEffect(() => {
    if (!last.current || last.current.isConnected) return;
    const target = document.activeElement === document.body ? find() : null;
    if (!target && document.activeElement === document.body) return; // still looking
    last.current = null;
    target?.focus({ preventScroll: true });
  });
}
