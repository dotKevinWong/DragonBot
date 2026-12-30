// Messages for screen readers. Any client code calls announce(); the one live region that reads them
// out is components/ui/announcer.tsx, mounted once in app/layout.tsx. No React here.

/** "assertive" interrupts what is being read: for errors. */
export type Urgency = "polite" | "assertive";

export interface Announcement {
  id: number;
  text: string;
  urgency: Urgency;
}

/** Long enough for every screen reader to pick the text up, then it goes, so nobody reads it later as page content. */
const LIFETIME_MS = 5000;

let announcements: Announcement[] = [];
let nextId = 0;
const listeners = new Set<() => void>();

function set(next: Announcement[]): void {
  announcements = next;
  listeners.forEach((listener) => listener());
}

/** Has screen readers say `text`. The same text again is said again. */
export function announce(text: string, urgency: Urgency = "polite"): void {
  const added = { id: nextId++, text, urgency };
  set([...announcements, added]);
  setTimeout(() => set(announcements.filter((a) => a !== added)), LIFETIME_MS);
}

export function getAnnouncements(): Announcement[] {
  return announcements;
}

export function subscribeToAnnouncements(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
