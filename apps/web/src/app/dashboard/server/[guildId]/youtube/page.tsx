"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { SubscriptionFields } from "@/components/subscription-fields";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/field";
import { RowActions, editButtonId } from "@/components/ui/row-actions";
import { LoadError, MissingDiscordData, PageSpinner, StatusBanner, useAnnouncedSaving } from "@/components/ui/status";
import { Switch } from "@/components/ui/toggle";
import { announce } from "@/lib/announce";
import { ROW_BUTTON_CLASS, TEXT_INPUT_CLASS } from "@/lib/form-classes";
import type { DiscordChannel } from "@/lib/guild-settings";
import { refusalText, sendJson } from "@/lib/client-fetch";
import {
  createFeatureItem,
  deleteFeatureItem,
  loadFeatureList,
  saveFeatureItemEdit,
  toggleFeatureItem,
  type FeatureList,
} from "@/lib/feature-list";
import { useFocusFallback } from "@/lib/use-focus-fallback";
import { canWriteScope, missingScopeNote } from "@/lib/viewer-scopes";

interface Subscription {
  id: string;
  guildId: string;
  youtubeChannelId: string;
  youtubeChannelName: string | null;
  notifyChannelId: string;
  customMessage: string | null;
  lastVideoId: string | null;
  isEnabled: boolean;
}

const NEW_BUTTON_ID = "new-subscription";
const MODULE_HINT_ID = "youtube-module-hint";

export default function YouTubePage() {
  const params = useParams();
  const guildId = params.guildId as string;
  const [subs, setSubs] = useState<Subscription[]>([]);
  const [channels, setChannels] = useState<DiscordChannel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [moduleEnabled, setModuleEnabled] = useState(false);
  const [togglingModule, setTogglingModule] = useState(false);
  // The caller's grants, read from the same guild settings response as the module flag
  const [viewerScopes, setViewerScopes] = useState<unknown>(undefined);
  const canWrite = canWriteScope(viewerScopes, "youtube");

  const [showForm, setShowForm] = useState(false);
  const [formSearch, setFormSearch] = useState("");
  const [formYtChannel, setFormYtChannel] = useState("");
  const [formYtName, setFormYtName] = useState("");
  const [formNotifyChannel, setFormNotifyChannel] = useState("");
  const [formCustomMessage, setFormCustomMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editData, setEditData] = useState<Partial<Subscription>>({});
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const [attempt, setAttempt] = useState(0); // Try again loads once more
  const retry = () => { setError(null); setLoading(true); setAttempt((n) => n + 1); };

  // Where the focus goes when the open form or editor closes; otherwise the page's heading
  const headingRef = useRef<HTMLHeadingElement>(null);
  const openedBy = useRef("");
  useFocusFallback(() => document.getElementById(openedBy.current) ?? headingRef.current);
  useAnnouncedSaving(saving);

  useEffect(() => {
    loadFeatureList({
      guildId,
      resource: "youtube",
      setItems: setSubs,
      setChannels,
      setError,
      setLoading,
      extra: {
        url: `/api/server/${guildId}`,
        onData: (guild) => {
          setModuleEnabled(Boolean(guild.isYoutubeEnabled));
          setViewerScopes(guild.viewerScopes);
        },
      },
    });
  }, [guildId, attempt]);

  const list: FeatureList<Subscription> = {
    basePath: `/api/server/${guildId}/youtube`,
    items: subs,
    setItems: setSubs,
    setSaving,
    setMessage,
  };

  async function handleResolve() {
    if (resolving || !formSearch.trim()) return;
    setResolving(true);
    setResolveError(null);
    try {
      const res = await sendJson(`/api/server/${guildId}/youtube/resolve`, "POST", { query: formSearch.trim() });
      if (res.ok) {
        const data = await res.json();
        setFormYtChannel(data.channelId);
        setFormYtName(data.channelName);
        announce(`Found ${data.channelName}`);
        setResolveError(null);
      } else {
        setResolveError(await refusalText(res, "Could not find channel."));
        setFormYtChannel("");
        setFormYtName("");
      }
    } catch {
      setResolveError("Failed to look up channel.");
    }
    setResolving(false);
  }

  async function handleCreate() {
    await createFeatureItem(
      list,
      {
        youtubeChannelId: formYtChannel.trim(),
        youtubeChannelName: formYtName.trim() || null,
        notifyChannelId: formNotifyChannel,
        customMessage: formCustomMessage.trim() || null,
      },
      "YouTube subscription added!",
      () => {
        setShowForm(false);
        setFormSearch("");
        setFormYtChannel("");
        setFormYtName("");
        setFormCustomMessage("");
      },
    );
  }

  async function handleModuleToggle() {
    setTogglingModule(true);
    setMessage(null);
    const failText = "Failed to update YouTube notifications.";
    try {
      const res = await sendJson(`/api/server/${guildId}`, "PATCH", { isYoutubeEnabled: !moduleEnabled });
      if (res.ok) {
        const guild = await res.json();
        setModuleEnabled(Boolean(guild.isYoutubeEnabled));
      } else {
        setMessage({ type: "error", text: await refusalText(res, failText) });
      }
    } catch {
      setMessage({ type: "error", text: failText });
    }
    setTogglingModule(false);
  }

  async function handleToggle(id: string, currentlyEnabled: boolean) {
    await toggleFeatureItem(list, id, currentlyEnabled);
  }

  function startEdit(s: Subscription) {
    openedBy.current = editButtonId(s.id);
    setEditingId(s.id);
    setEditData({
      notifyChannelId: s.notifyChannelId,
      youtubeChannelName: s.youtubeChannelName,
      customMessage: s.customMessage,
    });
  }

  async function handleSaveEdit() {
    await saveFeatureItemEdit(list, editingId, editData, "Subscription updated!", () => {
      setEditingId(null);
      setEditData({});
    });
  }

  async function handleDelete(id: string) {
    await deleteFeatureItem(list, id, "Subscription deleted.", () => setDeleteConfirmId(null));
  }


  if (loading) return <PageSpinner />;
  if (error) return <LoadError text={error} onRetry={retry} />;

  return (
    <div className="max-w-2xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold">YouTube Notifications</h1>
          <p className="text-dc-text-muted text-sm mt-0.5">Get notified when YouTube channels upload new videos</p>
        </div>
        {canWrite && (
          <Button id={NEW_BUTTON_ID} onClick={() => { openedBy.current = NEW_BUTTON_ID; setShowForm(!showForm); }}>
            {showForm ? "Cancel" : "+ Add Channel"}
          </Button>
        )}
      </div>

      {!canWrite && <p className="text-dc-text-muted text-sm mb-6">{missingScopeNote("youtube")}</p>}

      <div className="flex items-center justify-between gap-4 bg-dc-bg-secondary border border-dc-border rounded-lg px-5 py-4 mb-6">
        <div>
          <p className="text-sm font-medium text-dc-text-primary">Enable YouTube notifications</p>
          <p id={MODULE_HINT_ID} className="text-xs text-dc-text-muted mt-0.5">
            {moduleEnabled
              ? "New uploads are checked on startup and every 4 hours."
              : "Subscriptions below won't be checked until this is turned on."}
          </p>
        </div>
        <Switch
          label="Enable YouTube notifications"
          describedBy={MODULE_HINT_ID}
          checked={moduleEnabled}
          onChange={handleModuleToggle}
          disabled={!canWrite}
          busy={togglingModule}
        />
      </div>

      {channels.length === 0 && <MissingDiscordData what="channels" onRetry={retry} />}

      <StatusBanner message={message} />

      {showForm && canWrite && (
        <div className="bg-dc-bg-secondary border border-dc-border rounded-lg p-5 mb-6">
          <h2 className="text-sm font-semibold text-dc-text-primary mb-4">Add YouTube Channel</h2>
          <div className="space-y-5">
            <Field label="YouTube channel" error={resolveError}>
              {(control) => (
                <>
                  <div className="flex gap-2">
                    <input
                      {...control}
                      autoFocus
                      className={TEXT_INPUT_CLASS}
                      value={formSearch}
                      onChange={(e) => setFormSearch(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void handleResolve(); } }}
                      placeholder="Paste URL, @handle, or channel name"
                    />
                    <Button className="h-auto shrink-0" onClick={handleResolve} disabled={!formSearch.trim()} inactive={resolving}>
                      {resolving ? "Looking up..." : "Look up"}
                    </Button>
                  </div>
                  {formYtChannel && (
                    <div className="mt-2 px-3 py-2 bg-dc-bg-tertiary/50 border border-dc-border rounded-lg">
                      <p className="text-sm text-dc-text-primary font-medium">{formYtName || formYtChannel}</p>
                      <p className="text-xs text-dc-text-muted font-mono">{formYtChannel}</p>
                    </div>
                  )}
                </>
              )}
            </Field>
            <SubscriptionFields
              value={{ notifyChannelId: formNotifyChannel, customMessage: formCustomMessage }}
              onChange={(patch) => {
                if (patch.notifyChannelId !== undefined) setFormNotifyChannel(patch.notifyChannelId);
                if (patch.customMessage !== undefined) setFormCustomMessage(patch.customMessage ?? "");
              }}
              channels={channels}
            />
            <div className="flex justify-end">
              <Button variant="success" onClick={handleCreate} disabled={!formYtChannel || !formNotifyChannel} inactive={saving}>
                {saving ? "Adding..." : "Add Channel"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {subs.length === 0 && !(showForm && canWrite) && (
        <div className="bg-dc-bg-secondary border border-dc-border rounded-lg p-8 text-center">
          <p className="text-dc-text-muted">No YouTube subscriptions yet.</p>
          {canWrite && <p className="text-dc-text-muted text-sm mt-1">Click &quot;+ Add Channel&quot; to get started.</p>}
        </div>
      )}

      {subs.map((s) => {
        const channelName = channels.find((c) => c.id === s.notifyChannelId)?.name ?? s.notifyChannelId;
        const isEditing = canWrite && editingId === s.id;

        if (isEditing) {
          return (
            <div key={s.id} className="bg-dc-bg-secondary border border-dc-accent rounded-lg p-5 mb-3">
              <div className="flex items-center justify-between gap-3 mb-4">
                <h2 className="text-sm font-semibold text-dc-text-primary min-w-0 truncate">
                  Editing: {s.youtubeChannelName ?? s.youtubeChannelId}
                </h2>
                <button type="button" onClick={() => { setEditingId(null); setEditData({}); }} className={`${ROW_BUTTON_CLASS} hover:text-dc-text-secondary`}>Cancel</button>
              </div>
              <div className="space-y-5">
                <Field label="Channel name">
                  {(control) => (
                    <input
                      {...control}
                      autoFocus
                      className={TEXT_INPUT_CLASS}
                      value={editData.youtubeChannelName ?? ""}
                      onChange={(e) => setEditData({ ...editData, youtubeChannelName: e.target.value || null })}
                      placeholder="Display name"
                    />
                  )}
                </Field>
                <SubscriptionFields value={editData} onChange={(patch) => setEditData((d) => ({ ...d, ...patch }))} channels={channels} />
                <div className="flex justify-end">
                  <Button variant="success" onClick={handleSaveEdit} inactive={saving}>{saving ? "Saving..." : "Save Changes"}</Button>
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
                  <span className="text-sm font-medium text-dc-text-primary truncate" title={s.youtubeChannelName ?? undefined}>
                    {s.youtubeChannelName ?? s.youtubeChannelId}
                  </span>
                  <span className={`text-xs px-1.5 py-0.5 rounded ${s.isEnabled ? "bg-dc-success/20 text-dc-success-text" : "bg-dc-border text-dc-text-muted"}`}>
                    {s.isEnabled ? "Active" : "Paused"}
                  </span>
                </div>
                <p className="text-xs text-dc-text-muted break-words">Posting to #{channelName}</p>
                {s.customMessage && <p className="text-xs text-dc-text-muted mt-0.5 truncate">Template: {s.customMessage}</p>}
                {!s.youtubeChannelName && <p className="text-xs text-dc-text-muted mt-0.5 font-mono">{s.youtubeChannelId}</p>}
              </div>
              {canWrite && (
                <RowActions
                  rowId={s.id}
                  name={`notifications for ${s.youtubeChannelName ?? s.youtubeChannelId}`}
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
        <ConfirmDialog title="Remove Subscription" confirmLabel="Remove" onConfirm={() => handleDelete(deleteConfirmId)} onCancel={() => setDeleteConfirmId(null)}>
          Are you sure you want to remove this YouTube subscription? This action cannot be undone.
        </ConfirmDialog>
      )}
    </div>
  );
}
