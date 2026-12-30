// Asks before leaving a page with unsaved edits. The page marks itself with useUnsavedChanges
// (lib/use-unsaved-changes.ts); one page at a time can hold edits, so the mark is module state.
// No React here: the rules are unit-tested.

const LEAVE_QUESTION = "You have unsaved changes. Leave without saving?";

let unsaved = false;

/** Marks whether the open page holds unsaved edits. */
export function setUnsavedChanges(value: boolean): void {
  unsaved = value;
}

/** Whether leaving is fine: nothing is unsaved, or the user agrees to lose it. */
export function confirmLeave(): boolean {
  return !unsaved || window.confirm(LEAVE_QUESTION);
}

/** Whether `url` is this page: a new hash or query doesn't leave it. */
function isThisPage(url: string): boolean {
  return new URL(url).pathname === window.location.pathname;
}

/** Closing the tab, reloading, or going to another site: the browser asks in its own words. */
function onBeforeUnload(e: Event): void {
  if (unsaved) e.preventDefault();
}

/** A click on a link to another page of the dashboard. next/link does nothing when the click is already prevented. */
function onClick(e: MouseEvent): void {
  if (!unsaved || e.button !== 0) return;
  // These open the link elsewhere, and this page stays
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const link = (e.target as Element).closest<HTMLAnchorElement>("a[href]");
  if (!link || link.target === "_blank" || link.origin !== window.location.origin || isThisPage(link.href)) return;
  if (!confirmLeave()) e.preventDefault();
}

/** The parts of the Navigation API's navigate event used here; TypeScript's DOM types don't have it yet. */
interface NavigateEvent extends Event {
  navigationType: string;
  destination: { url: string; sameDocument: boolean };
}

/** Back and Forward between dashboard pages, which load without a beforeunload. Only browsers with the Navigation API. */
function onNavigate(e: Event): void {
  const { navigationType, destination } = e as NavigateEvent;
  if (!unsaved || !e.cancelable || navigationType !== "traverse" || !destination.sameDocument || isThisPage(destination.url)) return;
  if (!confirmLeave()) e.preventDefault();
}

/** Watches every way out of the page. Returns the function that stops it. */
export function guardLeaving(): () => void {
  const navigation = (window as { navigation?: EventTarget }).navigation;
  window.addEventListener("beforeunload", onBeforeUnload);
  document.addEventListener("click", onClick, { capture: true });
  navigation?.addEventListener("navigate", onNavigate);
  return () => {
    window.removeEventListener("beforeunload", onBeforeUnload);
    document.removeEventListener("click", onClick, { capture: true });
    navigation?.removeEventListener("navigate", onNavigate);
  };
}
