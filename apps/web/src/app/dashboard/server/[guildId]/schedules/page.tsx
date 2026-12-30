"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { ScheduleFields, type ScheduleDraft } from "@/components/schedule-fields";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { RowActions, editButtonId } from "@/components/ui/row-actions";
import { LoadError, MissingDiscordData, PageSpinner, StatusBanner, useAnnouncedSaving } from "@/components/ui/status";
import type { DiscordChannel } from "@/lib/guild-settings";
import { cronToHuman } from "@/lib/cron-text";
import { ROW_BUTTON_CLASS } from "@/lib/form-classes";
import { scheduleMessageTooLong } from "@/lib/text-limits";
import { useFocusFallback } from "@/lib/use-focus-fallback";
import { canWriteScope, missingScopeNote } from "@/lib/viewer-scopes";
import { useViewerScopes } from "@/lib/use-viewer-scopes";
import {
  createFeatureItem,
  deleteFeatureItem,
  loadFeatureList,
  saveFeatureItemEdit,
  toggleFeatureItem,
  type FeatureList,
  type PageMessage,
} from "@/lib/feature-list";

interface Schedule {
  id: string;
  guildId: string;
  channelId: string;
  message: string;
  cronExpression: string;
  timezone: string;
  isEnabled: boolean;
  isEmbed: boolean;
  embedColor: string | null;
  embedTitle: string | null;
  lastRunAt: string | null;
  createdBy: string;
}

const NEW_SCHEDULE: ScheduleDraft = {
  channelId: "",
  message: "",
  cronExpression: "0 9 * * *",
  timezone: "America/New_York",
  isEmbed: false,
  embedTitle: null,
  embedColor: "#5865f2",
};
const RELOAD_HINT: PageMessage = { type: "success", text: "DragonBot usually picks up a change within seconds, and otherwise within 4 hours." };
const NEW_BUTTON_ID = "new-schedule";

export default function SchedulesPage() {
  const params = useParams();
  const guildId = params.guildId as string;
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [channels, setChannels] = useState<DiscordChannel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // New schedule form
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(NEW_SCHEDULE);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editData, setEditData] = useState<Partial<Schedule>>({});
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [showReloadHint, setShowReloadHint] = useState(false);
  const [attempt, setAttempt] = useState(0); // Try again loads once more
  const retry = () => { setError(null); setLoading(true); setAttempt((n) => n + 1); };
  const canWrite = canWriteScope(useViewerScopes(guildId), "schedules");

  // Where the focus goes when the open form or editor closes; otherwise the page's heading
  const headingRef = useRef<HTMLHeadingElement>(null);
  const openedBy = useRef("");
  useFocusFallback(() => document.getElementById(openedBy.current) ?? headingRef.current);
  useAnnouncedSaving(saving);

  useEffect(() => {
    loadFeatureList({ guildId, resource: "schedules", setItems: setSchedules, setChannels, setError, setLoading });
  }, [guildId, attempt]);

  const list: FeatureList<Schedule> = {
    basePath: `/api/server/${guildId}/schedules`,
    items: schedules,
    setItems: setSchedules,
    setSaving,
    setMessage,
    onChanged: () => setShowReloadHint(true),
  };

  async function handleCreate() {
    await createFeatureItem(
      list,
      {
        channelId: form.channelId,
        message: form.message,
        cronExpression: form.cronExpression,
        timezone: form.timezone,
        isEmbed: form.isEmbed,
        embedTitle: form.isEmbed ? form.embedTitle : null,
        embedColor: form.isEmbed ? form.embedColor : null,
      },
      "Schedule created!",
      () => {
        setShowForm(false);
        setForm((f) => ({ ...f, message: "", embedTitle: null }));
      },
    );
  }

  async function handleToggle(id: string, currentlyEnabled: boolean) {
    await toggleFeatureItem(list, id, currentlyEnabled);
  }

  function startEdit(s: Schedule) {
    openedBy.current = editButtonId(s.id);
    setEditingId(s.id);
    setEditData({
      channelId: s.channelId,
      message: s.message,
      cronExpression: s.cronExpression,
      timezone: s.timezone,
      isEmbed: s.isEmbed,
      embedTitle: s.embedTitle,
      embedColor: s.embedColor,
    });
  }

  async function handleSaveEdit() {
    await saveFeatureItemEdit(list, editingId, editData, "Schedule updated!", () => {
      setEditingId(null);
      setEditData({});
    });
  }

  async function handleDelete(id: string) {
    await deleteFeatureItem(list, id, "Schedule deleted.", () => setDeleteConfirmId(null));
  }


  if (loading) return <PageSpinner />;
  if (error) return <LoadError text={error} onRetry={retry} />;

  return (
    <div className="max-w-2xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold">Scheduled Messages</h1>
          <p className="text-dc-text-muted text-sm mt-0.5">Automated messages sent on a schedule</p>
        </div>
        {canWrite && (
          <Button id={NEW_BUTTON_ID} onClick={() => { openedBy.current = NEW_BUTTON_ID; setShowForm(!showForm); }}>
            {showForm ? "Cancel" : "+ New Schedule"}
          </Button>
        )}
      </div>

      {!canWrite && <p className="text-dc-text-muted text-sm mb-6">{missingScopeNote("schedules")}</p>}

      {channels.length === 0 && <MissingDiscordData what="channels" onRetry={retry} />}

      <StatusBanner message={message} />
      {showReloadHint && <StatusBanner message={RELOAD_HINT} onDismiss={() => { openedBy.current = ""; setShowReloadHint(false); }} />}

      {/* New schedule form */}
      {showForm && canWrite && (
        <div className="bg-dc-bg-secondary border border-dc-border rounded-lg p-5 mb-6">
          <h2 className="text-sm font-semibold text-dc-text-primary mb-4">New Scheduled Message</h2>
          <div className="space-y-5">
            <ScheduleFields value={form} onChange={(patch) => setForm((f) => ({ ...f, ...patch }))} channels={channels} />
            <div className="flex justify-end">
              <Button variant="success" onClick={handleCreate} disabled={!form.channelId || !form.message || scheduleMessageTooLong(form) !== null} inactive={saving}>
                {saving ? "Creating..." : "Create Schedule"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Schedule list */}
      {schedules.length === 0 && !(showForm && canWrite) && (
        <div className="bg-dc-bg-secondary border border-dc-border rounded-lg p-8 text-center">
          <p className="text-dc-text-muted">No scheduled messages yet.</p>
          {canWrite && <p className="text-dc-text-muted text-sm mt-1">Click &quot;+ New Schedule&quot; to create one.</p>}
        </div>
      )}

      {schedules.map((s, idx) => {
        const channelName = channels.find((c) => c.id === s.channelId)?.name ?? s.channelId;
        const isEditing = canWrite && editingId === s.id;

        if (isEditing) {
          return (
            <div key={s.id} className="bg-dc-bg-secondary border border-dc-accent rounded-lg p-5 mb-3">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-dc-text-primary">Editing Schedule #{idx + 1}</h2>
                <button type="button" onClick={() => { setEditingId(null); setEditData({}); }} className={`${ROW_BUTTON_CLASS} hover:text-dc-text-secondary`}>Cancel</button>
              </div>
              <div className="space-y-5">
                <ScheduleFields value={editData} onChange={(patch) => setEditData((d) => ({ ...d, ...patch }))} channels={channels} />
                <div className="flex justify-end">
                  <Button variant="success" onClick={handleSaveEdit} disabled={scheduleMessageTooLong(editData) !== null} inactive={saving}>{saving ? "Saving..." : "Save Changes"}</Button>
                </div>
              </div>
            </div>
          );
        }

        return (
          <div key={s.id} className="bg-dc-bg-secondary border border-dc-border rounded-lg p-4 mb-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1">
                  <span className="text-xs text-dc-text-muted">#{idx + 1}</span>
                  <span className="text-sm font-medium text-dc-text-primary truncate">#{channelName}</span>
                  <span className={`text-xs px-1.5 py-0.5 rounded ${s.isEnabled ? "bg-dc-success/20 text-dc-success-text" : "bg-dc-border text-dc-text-muted"}`}>
                    {s.isEnabled ? "Active" : "Paused"}
                  </span>
                  {s.isEmbed && <span className="text-xs px-1.5 py-0.5 rounded bg-dc-accent/20 text-dc-accent-text">Embed</span>}
                </div>
                <p className="text-sm text-dc-text-secondary truncate">{s.message}</p>
                <p className="text-xs text-dc-text-muted mt-1">
                  {cronToHuman(s.cronExpression)} &middot; {s.timezone}
                  {s.lastRunAt && ` · Last: ${new Date(s.lastRunAt).toLocaleString()}`}
                </p>
              </div>
              {canWrite && (
                <RowActions
                  rowId={s.id}
                  name={`schedule ${idx + 1} for #${channelName}`}
                  isEnabled={s.isEnabled}
                  onEdit={() => startEdit(s)}
                  onToggle={() => handleToggle(s.id, s.isEnabled)}
                  onDelete={() => { openedBy.current = ""; setDeleteConfirmId(s.id); }}
                />
              )}
            </div>
          </div>
        );
      })}

      {deleteConfirmId !== null && canWrite && (
        <ConfirmDialog title="Delete Schedule" confirmLabel="Delete" onConfirm={() => handleDelete(deleteConfirmId)} onCancel={() => setDeleteConfirmId(null)}>
          Are you sure you want to delete this schedule? This action cannot be undone.
        </ConfirmDialog>
      )}
    </div>
  );
}
