// @vitest-environment jsdom
// Which channels each picker offers: the types DragonBot posts in, and only text channels for the honeypot.
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SettingsPage from "@/app/dashboard/server/[guildId]/page";
import SchedulesPage from "@/app/dashboard/server/[guildId]/schedules/page";
import YouTubePage from "@/app/dashboard/server/[guildId]/youtube/page";
import { API, SCHEDULE, SETTINGS } from "./fixtures";
import { mockApi, show } from "./helpers";

vi.mock("next/navigation", () => ({ useParams: () => ({ guildId: "222222222222222222" }) }));

const idOf = { text: "300000000000000001", announcement: "300000000000000002", voice: "300000000000000003" };
const CHANNELS = [
  { id: idOf.text, name: "general", type: "text" },
  { id: idOf.announcement, name: "news", type: "announcement" },
  { id: idOf.voice, name: "Lounge", type: "voice" },
  ...["category", "forum", "other"].map((type, i) => ({ id: `30000000000000001${i}`, name: `a ${type}`, type })),
];
const SAVED = { ...SETTINGS, welcomeChannelId: null, xpExcludedChannelIds: [] as string[] };
const api = (settings: object = SAVED) => ({
  [`GET ${API}`]: settings, [`GET ${API}/discord`]: { channels: CHANNELS, roles: [] }, [`GET ${API}/schedules`]: [SCHEDULE], [`GET ${API}/youtube`]: [],
});

beforeEach(() => { window.history.replaceState(null, "", "/"); });

/** Opens the picker and returns the channels it lists. */
async function choicesOf(user: ReturnType<typeof show>, opener: string | RegExp): Promise<string[]> {
  await user.click(await screen.findByRole("button", { name: opener }));
  return within(screen.getByRole("listbox")).getAllByRole("option").map((o) => o.textContent!);
}

describe("the channels a picker offers", () => {
  it.each([
    ["welcome", "Welcome channel None"], ["intro-gate", "Intro channel None"], ["logging", "Log channel None"], ["moderation", "Mod notes channel None"],
    ["xp", "Level-up announcement channel None"], ["xp", "Add channel"], ["birthdays", "Announcement channel None"],
  ])("settings, %s panel, %s: text and announcement channels", async (panel, opener) => {
    mockApi(api());
    window.history.replaceState(null, "", `#${panel}`);
    expect(await choicesOf(show(<SettingsPage />), opener)).toEqual(["general", "news"]);
  });

  it("settings, honeypot: text channels only", async () => {
    mockApi(api());
    window.history.replaceState(null, "", "#honeypot");
    expect(await choicesOf(show(<SettingsPage />), "Honeypot channel None")).toEqual(["general"]);
  });

  it("schedules: text and announcement channels", async () => {
    mockApi(api());
    const user = show(<SchedulesPage />);
    await user.click(await screen.findByRole("button", { name: "+ New Schedule" }));
    expect(await choicesOf(user, "Channel Select a channel")).toEqual(["general", "news"]);
  });

  it("YouTube: text and announcement channels", async () => {
    mockApi(api());
    const user = show(<YouTubePage />);
    await user.click(await screen.findByRole("button", { name: "+ Add Channel" }));
    expect(await choicesOf(user, "Notification channel Select a channel")).toEqual(["general", "news"]);
  });
});

describe("a saved channel", () => {
  it("that is an announcement channel shows by name", async () => {
    mockApi(api({ ...SAVED, welcomeChannelId: idOf.announcement }));
    window.history.replaceState(null, "", "#welcome");
    show(<SettingsPage />);
    expect(await screen.findByRole("button", { name: "Welcome channel news" })).toBeTruthy();
  });

  it("that a picker doesn't offer stays shown, and a save leaves it alone", async () => {
    const requests = mockApi({ ...api({ ...SAVED, welcomeChannelId: idOf.voice }), [`PATCH ${API}`]: (body: object) => ({ ...SAVED, ...body }) });
    window.history.replaceState(null, "", "#welcome");
    const user = show(<SettingsPage />);
    expect(await screen.findByRole("button", { name: `Welcome channel Unknown channel (${idOf.voice})` })).toBeTruthy();
    await user.click(screen.getByRole("switch", { name: "Enable DM welcome" }));
    await user.click(screen.getByRole("button", { name: "Save Changes" }));
    await screen.findByText("Settings saved!");
    expect(requests).toHaveLength(1);
    expect((requests[0]!.body as { welcomeChannelId?: string }).welcomeChannelId ?? idOf.voice).toBe(idOf.voice);
  });
});
