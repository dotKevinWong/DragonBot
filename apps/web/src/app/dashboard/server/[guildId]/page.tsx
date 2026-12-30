"use client";

import { useEffect, useState, useMemo, useRef } from "react";
import { useParams } from "next/navigation";
import type { GuildSettings, DiscordChannel, DiscordRole } from "@/lib/guild-settings";
import { withNewerEdits } from "@/lib/saved-row";
import { buildSettingsPatch, settingChanged } from "@/lib/settings-patch";
import { announce } from "@/lib/announce";
import { getSameOrigin, redirectIfUnauthorized, sendJson } from "@/lib/client-fetch";
import { SELECT_CLASS } from "@/lib/form-classes";
import { useFocusFallback } from "@/lib/use-focus-fallback";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { missingFieldScope, missingScopeNote } from "@/lib/viewer-scopes";
import { ReadOnlyPanel } from "@/components/ui/read-only";
import { SaveBar } from "@/components/ui/save-bar";
import { LoadError, MissingDiscordData, PageSpinner } from "@/components/ui/status";
import { SETTINGS_GROUPS, SETTINGS_PANELS, type SettingsPanelDef } from "@/components/settings/panels";

const DEFAULT_PANEL = SETTINGS_PANELS[0]!.id;

function panelFromHash(): string {
  if (typeof window === "undefined") return DEFAULT_PANEL;
  const id = window.location.hash.slice(1);
  return SETTINGS_PANELS.some((p) => p.id === id) ? id : DEFAULT_PANEL;
}

export default function ServerSettingsPage() {
  const params = useParams();
  const guildId = params.guildId as string;
  const [settings, setSettings] = useState<GuildSettings | null>(null);
  const [savedSettings, setSavedSettings] = useState<GuildSettings | null>(null);
  // The caller's scopes; panels they can't change are read-only
  const [viewerScopes, setViewerScopes] = useState<unknown>(undefined);
  const [channels, setChannels] = useState<DiscordChannel[]>([]);
  const [roles, setRoles] = useState<DiscordRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [hasDiscordData, setHasDiscordData] = useState(false);
  const [activeId, setActiveId] = useState(DEFAULT_PANEL);
  const [search, setSearch] = useState("");
  // Bumped by Reset so the open panel remounts and drops its local UI state
  const [resetCount, setResetCount] = useState(0);

  const [attempt, setAttempt] = useState(0); // Try again loads once more

  const isDirty = useMemo(() => {
    if (!settings || !savedSettings) return false;
    return JSON.stringify(settings) !== JSON.stringify(savedSettings);
  }, [settings, savedSettings]);
  useUnsavedChanges(isDirty);

  // Save and Reset take their own bar away; the focus goes to the open panel's heading
  const headingRef = useRef<HTMLHeadingElement>(null);
  useFocusFallback(() => headingRef.current);

  // The open panel follows the URL hash, so a panel can be linked and Back works
  useEffect(() => {
    setActiveId(panelFromHash());
    const onHash = () => setActiveId(panelFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  /** Whether the server's channels or roles came with it. */
  async function readDiscordData(res: Response): Promise<boolean> {
    if (!res.ok) return false;
    const discordData = await res.json();
    setChannels(discordData.channels ?? []);
    setRoles(discordData.roles ?? []);
    const hasData = (discordData.channels?.length ?? 0) > 0 || (discordData.roles?.length ?? 0) > 0;
    setHasDiscordData(hasData);
    return hasData;
  }

  useEffect(() => {
    Promise.all([
      getSameOrigin(`/api/server/${guildId}`),
      getSameOrigin(`/api/server/${guildId}/discord`),
    ])
      .then(async ([settingsRes, discordRes]) => {
        if (redirectIfUnauthorized(settingsRes)) return;
        if (settingsRes.status === 403) { setError("You don't have permission to manage this server."); setLoading(false); return; }
        if (!settingsRes.ok) { setError("Failed to load settings."); setLoading(false); return; }

        const settingsData = await settingsRes.json();
        setSettings(settingsData);
        setSavedSettings(settingsData);
        setViewerScopes(settingsData.viewerScopes);

        await readDiscordData(discordRes);
        setLoading(false);
      })
      .catch(() => { setError("Failed to load settings."); setLoading(false); });
  }, [guildId, attempt]);

  /** Tries again for the channels and roles only, so edits stay. */
  async function retryDiscordData() {
    const hasData = await getSameOrigin(`/api/server/${guildId}/discord`).then(readDiscordData).catch(() => false);
    if (!hasData) announce("The channels and roles still couldn't be loaded.", "assertive");
  }

  function update<K extends keyof GuildSettings>(key: K, value: GuildSettings[K]) {
    setSettings((s) => (s ? { ...s, [key]: value } : s));
  }

  function openPanel(id: string) {
    setActiveId(id);
    window.history.replaceState(null, "", `#${id}`);
    window.scrollTo({ top: 0 });
  }

  async function handleSave() {
    if (!settings) return;
    setSaving(true);
    setMessage(null);

    const updateFields = buildSettingsPatch(settings, savedSettings, hasDiscordData);

    try {
      const res = await sendJson(`/api/server/${guildId}`, "PATCH", updateFields);
      const data = await res.json();
      if (res.ok) {
        setSettings((current) => current && withNewerEdits(current, settings, data));
        setSavedSettings(data);
        setMessage({ type: "success", text: "Settings saved!" });
      } else {
        setMessage({ type: "error", text: data.error ?? "Failed to save settings." });
      }
    } catch {
      setMessage({ type: "error", text: "Failed to save settings." });
    }
    setSaving(false);
  }

  if (loading) return <PageSpinner />;
  if (error) return <LoadError text={error} onRetry={() => { setError(null); setLoading(true); setAttempt((n) => n + 1); }} />;
  if (!settings || !savedSettings) return <p className="text-dc-text-muted">No settings found.</p>;

  const active = SETTINGS_PANELS.find((p) => p.id === activeId) ?? SETTINGS_PANELS[0]!;
  const lacking = missingFieldScope(viewerScopes, active.fields);
  const ActivePanel = active.Component;
  const isPanelReadOnly = (p: SettingsPanelDef) => missingFieldScope(viewerScopes, p.fields) !== null;
  const isPanelDirty = (p: SettingsPanelDef) => p.fields.some((f) => settingChanged(settings, savedSettings, f));

  const panel = (
    <ActivePanel
      key={`${active.id}:${resetCount}`}
      settings={settings}
      update={lacking ? () => {} : update}
      channels={channels}
      roles={roles}
      hasDiscordData={hasDiscordData}
    />
  );

  const q = search.trim().toLowerCase();
  const visible = q
    ? SETTINGS_PANELS.filter((p) => `${p.label} ${p.description} ${p.keywords ?? ""}`.toLowerCase().includes(q))
    : SETTINGS_PANELS;

  return (
    <div className="flex flex-col lg:flex-row gap-6 lg:gap-10">
      {/* Panel nav: a sidebar on large screens, a dropdown below that */}
      <nav aria-label="Settings sections" className="lg:w-52 shrink-0">
        <div className="lg:sticky lg:top-8">
          <p className="text-xs text-dc-text-muted truncate mb-2 px-2.5">{settings.guildName ?? guildId}</p>
          <div className="lg:hidden">
            <select className={SELECT_CLASS} value={active.id} onChange={(e) => openPanel(e.target.value)} aria-label="Settings section">
              {SETTINGS_GROUPS.map((g) => (
                <optgroup key={g} label={g}>
                  {SETTINGS_PANELS.filter((p) => p.group === g).map((p) => (
                    <option key={p.id} value={p.id}>{p.label}{isPanelReadOnly(p) ? " (view only)" : ""}{isPanelDirty(p) ? " (unsaved)" : ""}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="hidden lg:block">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search settings"
              aria-label="Search settings"
              className="w-full mb-3 px-2.5 py-1.5 bg-dc-input border border-dc-field-border rounded-md text-sm text-dc-text-primary outline-none placeholder:text-dc-text-muted focus:border-dc-accent focus:ring-1 focus:ring-dc-accent"
            />
            {SETTINGS_GROUPS.map((g) => {
              const items = visible.filter((p) => p.group === g);
              if (items.length === 0) return null;
              return (
                <div key={g} className="mb-4">
                  <p className="px-2.5 mb-1 text-[11px] font-semibold uppercase tracking-wide text-dc-text-muted">{g}</p>
                  {items.map((p) => {
                    const selected = p.id === active.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => openPanel(p.id)}
                        aria-current={selected ? "page" : undefined}
                        className={`w-full flex items-center gap-2 px-2.5 py-1.5 mb-0.5 rounded-md text-sm text-left transition-colors cursor-pointer ${
                          selected ? "bg-dc-bg-modifier text-dc-text-primary" : "text-dc-text-secondary hover:bg-dc-bg-modifier/50 hover:text-dc-text-primary"
                        }`}
                      >
                        <span className="truncate">{p.label}</span>
                        <span className="ml-auto flex items-center gap-1.5">
                          {isPanelReadOnly(p) && (
                            <span role="img" aria-label="View only" title="View only">
                              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 text-dc-text-muted" fill="currentColor" aria-hidden>
                                <path d="M7 10V7a5 5 0 0 1 10 0v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8c0-1.1.9-2 2-2h1Zm2 0h6V7a3 3 0 0 0-6 0v3Z" />
                              </svg>
                            </span>
                          )}
                          {isPanelDirty(p) && (
                            <span title="Unsaved changes">
                              <span className="block w-2 h-2 rotate-45 bg-dc-warning" aria-hidden />
                              <span className="sr-only">, unsaved changes</span>
                            </span>
                          )}
                          {p.isOn && (
                            // A full dot or an empty ring, so the state doesn't rest on the colour
                            <span title={p.isOn(settings) ? "On" : "Off"}>
                              <span className={`block w-2 h-2 rounded-full ${p.isOn(settings) ? "bg-dc-success" : "border-[1.5px] border-dc-off"}`} aria-hidden />
                              <span className="sr-only">{p.isOn(settings) ? ", on" : ", off"}</span>
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
            {visible.length === 0 && <p className="px-2.5 text-sm text-dc-text-muted">No matching settings.</p>}
          </div>
        </div>
      </nav>

      <div className="flex-1 min-w-0 max-w-[760px] pb-28">
        {!hasDiscordData && <MissingDiscordData what="channels and roles" onRetry={retryDiscordData} />}

        <header className="mb-6">
          <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold text-dc-text-primary">{active.label}</h1>
          <p className="text-sm text-dc-text-muted mt-1">{active.description}</p>
        </header>

        {lacking ? <ReadOnlyPanel note={missingScopeNote(lacking)}>{panel}</ReadOnlyPanel> : panel}
      </div>

      <SaveBar
        dirty={isDirty}
        saving={saving}
        message={message}
        onSave={handleSave}
        onReset={() => { setSettings(savedSettings); setMessage(null); setResetCount((n) => n + 1); }}
        onMessageEnd={() => setMessage(null)}
      />
    </div>
  );
}
