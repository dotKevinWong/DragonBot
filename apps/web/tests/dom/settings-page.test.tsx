// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SettingsPage from "@/app/dashboard/server/[guildId]/page";
import { SETTINGS_PANELS } from "@/components/settings/panels";
import { API, DISCORD, SETTINGS } from "./fixtures";
import { announced, expectNoAxeViolations, focused, held, mockApi, show } from "./helpers";

vi.mock("next/navigation", () => ({ useParams: () => ({ guildId: "222222222222222222" }) }));
beforeEach(() => { window.history.replaceState(null, "", "/"); });

const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("settings page", () => {
  const replies = { [`GET ${API}`]: SETTINGS, [`GET ${API}/discord`]: DISCORD };

  it.each(SETTINGS_PANELS.map((p) => p.id))("the %s panel has no unnamed or misused control", async (id) => {
    mockApi(replies);
    window.history.replaceState(null, "", `#${id}`);
    show(<SettingsPage />);
    await screen.findByRole("heading", { level: 1 });
    await expectNoAxeViolations();
  });

  it("says in the nav which features are on and which have unsaved changes", async () => {
    mockApi(replies);
    const user = show(<SettingsPage />);
    expect(await screen.findByRole("button", { name: "Welcome Messages, on" })).toBeTruthy();
    expect(button("Birthdays, off")).toBeTruthy();
    await user.click(button("Birthdays, off"));
    await user.click(screen.getByRole("switch", { name: "Enable birthday announcements" }));
    expect(button("Birthdays, unsaved changes, on")).toBeTruthy();
    expect(screen.getByRole("option", { name: "Birthdays (unsaved)" })).toBeTruthy();
  });

  it("shows a stored birthday timezone that isn't in the list", async () => {
    mockApi({ ...replies, [`GET ${API}`]: { ...SETTINGS, birthdayTimezone: "Asia/Kolkata" } });
    window.history.replaceState(null, "", "#birthdays");
    show(<SettingsPage />);
    expect((await screen.findByLabelText<HTMLSelectElement>("Timezone")).value).toBe("Asia/Kolkata");
  });

  it("puts the focus on the panel's heading after a save, and on Save after a failed one", async () => {
    let fail = true;
    const requests = mockApi({ ...replies, [`PATCH ${API}`]: (body: object) => ({ ...SETTINGS, ...body }) });
    const api = fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) =>
      init?.method === "PATCH" && fail ? Response.json({ error: "Not now." }, { status: 500 }) : api(url, init));
    window.history.replaceState(null, "", "#xp");
    const user = show(<SettingsPage />);
    const field = await screen.findByLabelText("Min XP per message");
    await user.clear(field);
    await user.type(field, "20");
    button("Save Changes").focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(announced()).toContain("Not now."));
    expect(focused()).toBe(button("Save Changes"));
    fail = false;
    await user.keyboard("{Enter}");
    await waitFor(() => expect(focused().textContent).toBe("XP & Levels"));
    expect(requests.map((r) => r.body)).toEqual([{ xpMin: 20 }]);
  });

  it("keeps edits made while a save runs as unsaved edits, and shows the rest as stored", async () => {
    const save = held();
    const requests = mockApi({ ...replies, [`PATCH ${API}`]: () => save.answer });
    window.history.replaceState(null, "", "#xp");
    const user = show(<SettingsPage />);
    const min = await screen.findByLabelText<HTMLInputElement>("Min XP per message");
    const max = screen.getByLabelText<HTMLInputElement>("Max XP per message");
    await user.clear(min);
    await user.type(min, "20");
    await user.click(button("Save Changes"));
    await user.clear(max);
    await user.type(max, "40");
    const { viewerScopes: _scopes, ...row } = SETTINGS;
    save.send({ ...row, xpMin: 20, xpCooldownSeconds: 90 }); // another admin changed the cooldown
    await waitFor(() => expect(announced()).toContain("Settings saved!"));
    expect([min.value, max.value]).toEqual(["20", "40"]);
    expect(screen.getByDisplayValue("90")).toBeTruthy();
    await user.click(button("Save Changes"));
    expect(requests.map((r) => r.body)).toEqual([{ xpMin: 20 }, { xpMax: 40 }]);
  });

  it("says why the honeypot can't be turned on yet", async () => {
    mockApi(replies);
    window.history.replaceState(null, "", "#honeypot");
    const user = show(<SettingsPage />);
    await user.click(await screen.findByRole("switch", { name: "Enable channel trap" }));
    expect(announced().at(-1)).toBe("Pick a channel first.");
  });

  it("shows what the intro checks do as text", async () => {
    mockApi(replies);
    window.history.replaceState(null, "", "#intro-gate");
    show(<SettingsPage />);
    expect(await screen.findByRole("spinbutton", { name: "Unique word ratio %", description: /Minimum percentage of words that must be unique/ })).toBeTruthy();
  });
});
