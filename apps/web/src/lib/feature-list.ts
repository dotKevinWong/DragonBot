// Load and create/update/delete helpers shared by the schedules and YouTube dashboard pages,
// which manage a list of rows under /api/server/[guildId]/<resource>. The pages pass their
// state setters in (requests and order of updates pinned by tests/lib/feature-pages.test.ts). A
// change that fails always sets an error message; none of them rejects. Messages that differ per
// page are parameters. No React import: plain functions, called from handlers.
import type { DiscordChannel } from "@/lib/guild-settings";
import { getSameOrigin, redirectIfUnauthorized, refusalText, sendDelete, sendJson } from "@/lib/client-fetch";

export type PageMessage = { type: "success" | "error"; text: string } | null;

/** Text and announcement channels: those DragonBot posts in. Decides what the pickers offer, through channelOptions. */
export function filterTextChannels(channels: DiscordChannel[]): DiscordChannel[] {
  return channels.filter((c) => c.type === "text" || c.type === "announcement");
}

export interface FeatureListLoad<T> {
  guildId: string;
  /** The path segment after /api/server/[guildId]/, e.g. "schedules". */
  resource: string;
  setItems: (items: T[]) => void;
  setChannels: (channels: DiscordChannel[]) => void;
  setError: (error: string) => void;
  setLoading: (loading: boolean) => void;
  /** A third GET fired with the other two and read last (the YouTube page reads its guild settings). */
  extra?: { url: string; onData: (data: any) => void }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/**
 * Fetches the list, the guild's Discord channels and the optional extra URL in parallel.
 * A 401 on the list redirects to "/" with loading left on; a 403 shows "No permission.". Any other
 * failure of the list or the extra URL, a network error or a bad JSON body shows "Failed to load.", so the
 * page never shows an empty list or a switch that looks off. Without the channels the page still
 * works, so that failure leaves them empty, and the page says so. Returns nothing (call it from an effect).
 */
export function loadFeatureList<T>(opts: FeatureListLoad<T>): void {
  const { guildId, resource, setItems, setChannels, setError, setLoading, extra } = opts;
  Promise.all([
    getSameOrigin(`/api/server/${guildId}/${resource}`),
    getSameOrigin(`/api/server/${guildId}/discord`),
    ...(extra ? [getSameOrigin(extra.url)] : []),
  ]).then(async ([listRes, discordRes, extraRes]) => {
    if (redirectIfUnauthorized(listRes)) return;
    if (listRes.status === 403) { setError("No permission."); setLoading(false); return; }
    if (!listRes.ok || (extraRes && !extraRes.ok)) { setError("Failed to load."); setLoading(false); return; }
    setItems(await listRes.json());
    if (discordRes.ok) {
      const data = await discordRes.json();
      setChannels(data.channels ?? []);
    }
    if (extra) extra.onData(await extraRes!.json());
    setLoading(false);
  }).catch(() => { setError("Failed to load."); setLoading(false); });
}

/**
 * The list a page manages and the setters its handlers share. The handlers read `items` as it was
 * when the page rendered (not a functional update), as the page code did.
 */
export interface FeatureList<T extends { id: string }> {
  /** The list endpoint, e.g. `/api/server/${guildId}/schedules`; a row is `${basePath}/${id}`. */
  basePath: string;
  items: T[];
  setItems: (items: T[]) => void;
  setSaving: (saving: boolean) => void;
  setMessage: (message: PageMessage) => void;
  /** Called last after every successful change (schedules shows its reload hint); never on failure. */
  onChanged?: () => void;
}

/**
 * Sends a change and handles a success with `onOk`, then calls onChanged. A refusal shows the body's
 * error or `failText`; a network error shows `failText`. An older message goes away first.
 */
async function change<T extends { id: string }>(
  list: FeatureList<T>,
  send: () => Promise<Response>,
  onOk: (res: Response) => Promise<void> | void,
  failText: string,
): Promise<void> {
  list.setMessage(null);
  try {
    const res = await send();
    if (res.ok) {
      await onOk(res);
      list.onChanged?.();
    } else {
      list.setMessage({ type: "error", text: await refusalText(res, failText) });
    }
  } catch {
    list.setMessage({ type: "error", text: failText });
  }
}

/** POSTs a new row. On success appends it, runs `resetForm` and shows `successText`. */
export async function createFeatureItem<T extends { id: string }>(
  list: FeatureList<T>,
  body: unknown,
  successText: string,
  resetForm: () => void,
): Promise<void> {
  list.setSaving(true);
  await change(list, () => sendJson(list.basePath, "POST", body), async (res) => {
    const created = await res.json();
    list.setItems([...list.items, created]);
    resetForm();
    list.setMessage({ type: "success", text: successText });
  }, "Failed to create.");
  list.setSaving(false);
}

/** PATCHes { isEnabled: !currentlyEnabled }. On success swaps in the returned row. */
export async function toggleFeatureItem<T extends { id: string }>(
  list: FeatureList<T>,
  id: string,
  currentlyEnabled: boolean,
): Promise<void> {
  await change(list, () => sendJson(`${list.basePath}/${id}`, "PATCH", { isEnabled: !currentlyEnabled }), async (res) => {
    const updated = await res.json();
    list.setItems(list.items.map((s) => (s.id === id ? updated : s)));
  }, "Failed to update.");
}

/**
 * PATCHes the edited fields of the open row (does nothing if none is open). On success swaps in
 * the returned row, runs `closeEditor` and shows `successText`.
 */
export async function saveFeatureItemEdit<T extends { id: string }>(
  list: FeatureList<T>,
  editingId: string | null,
  editData: Partial<T>,
  successText: string,
  closeEditor: () => void,
): Promise<void> {
  if (editingId === null) return;
  list.setSaving(true);
  await change(list, () => sendJson(`${list.basePath}/${editingId}`, "PATCH", editData), async (res) => {
    const updated = await res.json();
    list.setItems(list.items.map((s) => (s.id === editingId ? updated : s)));
    closeEditor();
    list.setMessage({ type: "success", text: successText });
  }, "Failed to update.");
  list.setSaving(false);
}

/** DELETEs a row. On success removes it and shows `successText`. `closeConfirm` runs either way. */
export async function deleteFeatureItem<T extends { id: string }>(
  list: FeatureList<T>,
  id: string,
  successText: string,
  closeConfirm: () => void,
): Promise<void> {
  await change(list, () => sendDelete(`${list.basePath}/${id}`), () => {
    list.setItems(list.items.filter((s) => s.id !== id));
    list.setMessage({ type: "success", text: successText });
  }, "Failed to delete.");
  closeConfirm();
}
