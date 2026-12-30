"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "./button";
import { announce } from "@/lib/announce";
import type { PageMessage } from "@/lib/feature-list";

/** Has screen readers say a page message when it appears: errors at once, successes after what is being read. */
export function useAnnouncedMessage(message: PageMessage): void {
  useEffect(() => {
    if (message) announce(message.text, message.type === "error" ? "assertive" : "polite");
  }, [message]);
}

/** Says that a save has started. How it went is a page message. */
export function useAnnouncedSaving(saving: boolean): void {
  useEffect(() => { if (saving) announce("Saving"); }, [saving]);
}

/** The result of an action, in a coloured box, read out when it appears. Pass the same object while the message stays. */
export function StatusBanner({ message, onDismiss }: { message: PageMessage; onDismiss?: () => void }) {
  useAnnouncedMessage(message);
  // A row's switch can be far below the banner, so an error comes into view
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (message?.type === "error") ref.current?.scrollIntoView({ block: "nearest" }); }, [message]);
  if (!message) return null;
  return (
    <div
      ref={ref}
      className={`px-4 py-3 rounded-lg mb-6 text-sm ${
        message.type === "success"
          ? "bg-dc-success/10 border border-dc-success/30 text-dc-success-text"
          : "bg-dc-danger/10 border border-dc-danger/30 text-dc-danger-text"
      }`}
    >
      {message.text}
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="block min-h-6 mt-1 text-xs text-dc-text-muted hover:text-dc-text-secondary cursor-pointer">
          Dismiss
        </button>
      )}
    </div>
  );
}

/** The whole-page loading state. */
export function PageSpinner() {
  useEffect(() => announce("Loading"), []);
  return (
    <div className="flex items-center justify-center h-64">
      <Spinner />
      <span className="sr-only">Loading</span>
    </div>
  );
}

/** The turning ring by itself, for a place that says in words what is going on. */
export function Spinner({ size = "w-6 h-6" }: { size?: string }) {
  return <div className={`${size} border-2 border-dc-accent border-t-transparent rounded-full animate-spin`} aria-hidden />;
}

/** Why a page could not load, and a button that tries again. */
export function LoadError({ text, onRetry }: { text: string; onRetry: () => void }) {
  useEffect(() => announce(text, "assertive"), [text]);
  return (
    <div>
      <p className="text-dc-danger-text mb-4">{text}</p>
      <Button variant="secondary" onClick={onRetry}>Try again</Button>
    </div>
  );
}

/** Says that Discord's data for the server is missing, so the page doesn't look like an empty server. */
export function MissingDiscordData({ what, onRetry }: { what: "channels" | "channels and roles"; onRetry: () => void | Promise<void> }) {
  const [trying, setTrying] = useState(false);
  async function handleRetry() {
    setTrying(true);
    await onRetry();
    setTrying(false);
  }
  return (
    <div className="mb-5 flex gap-3 px-4 py-3 rounded-lg border border-dc-warning/30 bg-dc-warning/10 text-sm">
      <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 text-dc-warning" fill="currentColor" aria-hidden>
        <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0ZM12 8a1 1 0 0 1 1 1v4a1 1 0 1 1-2 0V9a1 1 0 0 1 1-1Zm0 8.5a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5Z" />
      </svg>
      <div className="text-dc-text-secondary">
        <p className="font-medium text-dc-text-primary">DragonBot can&apos;t see this server&apos;s {what}</p>
        <p className="mt-0.5 mb-3">
          {what === "channels"
            ? "Channel names can't be shown or picked."
            : "Channel and role names can't be shown or picked, and channel or role changes won't be saved."}{" "}
          Check that DragonBot is still in the server and has the View Channels permission.
        </p>
        <Button variant="secondary" onClick={handleRetry} inactive={trying}>{trying ? "Trying again..." : "Try again"}</Button>
      </div>
    </div>
  );
}
