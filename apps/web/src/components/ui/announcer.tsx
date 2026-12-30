"use client";

import { useSyncExternalStore } from "react";
import { getAnnouncements, subscribeToAnnouncements, type Announcement, type Urgency } from "@/lib/announce";

const NONE: Announcement[] = [];
const URGENCIES: Urgency[] = ["polite", "assertive"];

/**
 * The page's live regions: always mounted, never visible. Text added to them is read out by screen
 * readers. Components call announce() from lib/announce.ts instead of adding their own region.
 */
export function Announcer() {
  const announcements = useSyncExternalStore(subscribeToAnnouncements, getAnnouncements, () => NONE);
  return (
    <div className="sr-only">
      {URGENCIES.map((urgency) => (
        <div key={urgency} aria-live={urgency}>
          {announcements.filter((a) => a.urgency === urgency).map((a) => <p key={a.id}>{a.text}</p>)}
        </div>
      ))}
    </div>
  );
}
