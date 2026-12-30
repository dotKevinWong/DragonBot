"use client";

import { useEffect } from "react";
import { announce } from "@/lib/announce";
import type { PageMessage } from "@/lib/feature-list";
import { useAnnouncedMessage, useAnnouncedSaving } from "./status";

/** How long a success note stays. Errors stay until the next action. */
const SUCCESS_MS = 3000;

/**
 * Discord's unsaved-changes bar, which also shows how the save went. It is under the mobile menu
 * (dashboard/layout.tsx), and the page needs room for it below its content (pb-28).
 */
export function SaveBar({ dirty, saving, message, onSave, onReset, onMessageEnd }: {
  dirty: boolean;
  saving: boolean;
  message: PageMessage;
  onSave: () => void;
  onReset: () => void;
  onMessageEnd: () => void;
}) {
  useAnnouncedMessage(message);
  useAnnouncedSaving(saving);
  useEffect(() => { if (dirty) announce("You have unsaved changes"); }, [dirty]);
  useEffect(() => {
    if (message?.type !== "success") return;
    const t = setTimeout(onMessageEnd, SUCCESS_MS);
    return () => clearTimeout(t);
    // Not onMessageEnd: a new function on each render would restart the time
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message]);

  if (!dirty && !message) return null;
  const isError = message?.type === "error";
  return (
    <div className="fixed bottom-4 left-4 right-4 md:left-[calc(312px+2rem)] md:right-8 z-40 flex justify-center pointer-events-none">
      <section
        aria-label="Unsaved changes"
        className={`pointer-events-auto w-full max-w-[760px] flex items-center gap-1 sm:gap-3 rounded-lg px-4 py-2.5 shadow-2xl shadow-black/60 ${
          isError ? "bg-dc-danger-fill" : dirty ? "bg-dc-bar" : "bg-dc-success-fill"
        }`}
      >
        <span className="text-sm font-medium text-white flex-1 min-w-0">
          {isError ? message.text : dirty ? (
            <>
              <span className="sm:hidden">Unsaved changes</span>
              <span className="hidden sm:inline">Careful — you have unsaved changes!</span>
            </>
          ) : message?.text}
        </span>
        {dirty && (
          <>
            <button type="button" onClick={() => { onReset(); announce("Changes undone"); }} className="text-sm font-medium text-white hover:underline cursor-pointer px-2 h-8">
              Reset
            </button>
            <button
              type="button"
              onClick={saving ? undefined : onSave}
              aria-disabled={saving || undefined}
              className="px-3 sm:px-4 h-8 shrink-0 bg-dc-success-fill hover:bg-dc-success-fill-hover aria-disabled:opacity-60 text-white text-sm font-medium rounded-md transition-colors cursor-pointer aria-disabled:cursor-not-allowed"
            >
              {saving ? "Saving..." : "Save Changes"}
            </button>
          </>
        )}
      </section>
    </div>
  );
}
