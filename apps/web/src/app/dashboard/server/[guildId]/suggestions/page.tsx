"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LoadError, PageSpinner, StatusBanner } from "@/components/ui/status";
import { refusalText, sendDelete, sendJson } from "@/lib/client-fetch";
import { ROW_BUTTON_CLASS, ROW_SELECT_CLASS } from "@/lib/form-classes";
import { loadSuggestions } from "@/lib/page-loads";
import { STATUS_FILTERS, type StatusFilter } from "@/lib/suggestion-filters";
import { useFocusFallback } from "@/lib/use-focus-fallback";
import { canWriteScope, missingScopeNote } from "@/lib/viewer-scopes";
import { useViewerScopes } from "@/lib/use-viewer-scopes";

interface Suggestion {
  id: string;
  guildId: string;
  discordId: string;
  discordUsername: string;
  suggestion: string;
  status: string;
  createdAt: string;
}

// The status dropdown leaves out "archived" on purpose: archiving has its own button.
const STATUS_OPTIONS = ["pending", "approved", "rejected", "completed"] as const;

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-yellow-500/20 text-yellow-400",
  approved: "bg-dc-success/20 text-dc-success-text",
  rejected: "bg-dc-danger/20 text-dc-danger-text",
  completed: "bg-dc-accent/20 text-dc-accent-text",
  archived: "bg-dc-border text-dc-text-muted",
};

export default function SuggestionsPage() {
  const params = useParams();
  const guildId = params.guildId as string;
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0); // Try again loads once more
  const retry = () => { setError(null); setLoading(true); setAttempt((n) => n + 1); };
  const canWrite = canWriteScope(useViewerScopes(guildId), "suggestions");

  // Archiving, or a new status under a filter, takes the suggestion's card away
  const headingRef = useRef<HTMLHeadingElement>(null);
  useFocusFallback(() => headingRef.current);

  useEffect(() => {
    loadSuggestions({ guildId, setSuggestions, setError, setLoading });
  }, [guildId, attempt]);

  // Each suggestion's last change, so the next one to it can wait for the answer
  const lastChange = useRef(new Map<string, Promise<void>>());

  /** Makes a change to one suggestion after any change to it that is still running, so the last one made is the one stored. */
  function change(id: string, send: (url: string) => Promise<Response>, successText: string, failText: string): Promise<void> {
    const run = (lastChange.current.get(id) ?? Promise.resolve()).then(() => sendChange(id, send, successText, failText));
    lastChange.current.set(id, run);
    return run;
  }

  /** Sends a change to one suggestion and shows the result. */
  async function sendChange(id: string, send: (url: string) => Promise<Response>, successText: string, failText: string): Promise<void> {
    setMessage(null);
    try {
      const res = await send(`/api/server/${guildId}/suggestions/${id}`);
      if (res.ok) {
        const updated = await res.json();
        setSuggestions((current) => current.map((s) => (s.id === id ? updated : s)));
        setMessage({ type: "success", text: successText });
      } else {
        setMessage({ type: "error", text: await refusalText(res, failText) });
      }
    } catch {
      setMessage({ type: "error", text: failText });
    }
  }

  async function handleStatusChange(id: string, newStatus: string) {
    await change(id, (url) => sendJson(url, "PATCH", { status: newStatus }), `Suggestion marked as ${newStatus}.`, "Failed to update status.");
  }

  async function handleArchive(id: string) {
    await change(id, sendDelete, "Suggestion archived.", "Failed to archive the suggestion.");
    setDeleteConfirmId(null);
  }

  async function handleUnarchive(id: string) {
    await handleStatusChange(id, "pending");
  }

  const filtered = filter === "all"
    ? suggestions.filter((s) => s.status !== "archived")
    : suggestions.filter((s) => s.status === filter);
  const counts = {
    all: suggestions.filter((s) => s.status !== "archived").length,
    pending: suggestions.filter((s) => s.status === "pending").length,
    approved: suggestions.filter((s) => s.status === "approved").length,
    rejected: suggestions.filter((s) => s.status === "rejected").length,
    completed: suggestions.filter((s) => s.status === "completed").length,
    archived: suggestions.filter((s) => s.status === "archived").length,
  };

  if (loading) return <PageSpinner />;
  if (error) return <LoadError text={error} onRetry={retry} />;

  return (
    <div className="max-w-2xl">
      <div className="mb-6">
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold">Suggestions</h1>
        <p className="text-dc-text-muted text-sm mt-0.5">Review and manage feature suggestions from members</p>
        {canWrite && (
          <p className="text-dc-text-muted text-sm mt-0.5">
            Changing the status to approved, rejected or completed sends the student a message on Discord.
          </p>
        )}
      </div>

      {!canWrite && <p className="text-dc-text-muted text-sm mb-6">{missingScopeNote("suggestions")}</p>}

      <StatusBanner message={message} />

      {/* Filter buttons. The padding keeps the focus outline inside the scrolling row */}
      <div role="group" aria-label="Filter by status" className="flex gap-1 -m-1 p-1 mb-5 overflow-x-auto">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer capitalize whitespace-nowrap ${
              filter === f
                ? "bg-dc-accent text-white"
                : "bg-dc-bg-secondary text-dc-text-muted hover:text-dc-text-secondary"
            }`}
          >
            {f} ({counts[f]})
          </button>
        ))}
      </div>

      {/* Suggestion list */}
      {filtered.length === 0 && (
        <div className="bg-dc-bg-secondary border border-dc-border rounded-lg p-8 text-center">
          <p className="text-dc-text-muted">
            {filter === "all" ? "No suggestions yet." : `No ${filter} suggestions.`}
          </p>
          {filter === "all" && (
            <p className="text-dc-text-muted text-sm mt-1">Members can submit suggestions with the /suggest command.</p>
          )}
        </div>
      )}

      {filtered.map((s) => (
        <div key={s.id} className="bg-dc-bg-secondary border border-dc-border rounded-lg p-4 mb-3">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1.5">
                <span className="text-sm font-medium text-dc-text-primary truncate" title={s.discordUsername}>{s.discordUsername}</span>
                <span className={`text-xs px-1.5 py-0.5 rounded capitalize ${STATUS_COLORS[s.status] ?? "bg-dc-border text-dc-text-muted"}`}>
                  {s.status}
                </span>
              </div>
              <p className="text-sm text-dc-text-secondary whitespace-pre-wrap break-words">{s.suggestion}</p>
              <p className="text-xs text-dc-text-muted mt-2">
                {new Date(s.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}
              </p>
            </div>
            {canWrite && (
              <div className="flex items-center gap-1.5 shrink-0">
                {s.status === "archived" ? (
                  <button
                    type="button"
                    aria-label={`Unarchive ${s.discordUsername}'s suggestion`}
                    onClick={() => handleUnarchive(s.id)}
                    className={`${ROW_BUTTON_CLASS} hover:text-dc-accent-text`}
                  >
                    Unarchive
                  </button>
                ) : (
                  <>
                    <select
                      aria-label={`Status of ${s.discordUsername}'s suggestion`}
                      className={ROW_SELECT_CLASS}
                      value={s.status}
                      onChange={(e) => handleStatusChange(s.id, e.target.value)}
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>{opt.charAt(0).toUpperCase() + opt.slice(1)}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      aria-label={`Archive ${s.discordUsername}'s suggestion`}
                      onClick={() => setDeleteConfirmId(s.id)}
                      className={`${ROW_BUTTON_CLASS} hover:text-dc-danger-text`}
                    >
                      Archive
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      ))}

      {deleteConfirmId !== null && canWrite && (
        <ConfirmDialog title="Archive Suggestion" confirmLabel="Archive" undoable onConfirm={() => handleArchive(deleteConfirmId)} onCancel={() => setDeleteConfirmId(null)}>
          Are you sure you want to archive this suggestion? You can unarchive it later.
        </ConfirmDialog>
      )}
    </div>
  );
}
