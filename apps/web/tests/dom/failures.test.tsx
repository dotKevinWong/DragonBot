// @vitest-environment jsdom
// What the pages show when a request fails: never an empty list or a feature that looks off.
import { screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DashboardError from "@/app/dashboard/error";
import DashboardLayout from "@/app/dashboard/layout";
import ProfilePage from "@/app/dashboard/profile/page";
import LeaderboardPage from "@/app/dashboard/server/[guildId]/leaderboard/page";
import SettingsPage from "@/app/dashboard/server/[guildId]/page";
import SchedulesPage from "@/app/dashboard/server/[guildId]/schedules/page";
import SuggestionsPage from "@/app/dashboard/server/[guildId]/suggestions/page";
import YouTubePage from "@/app/dashboard/server/[guildId]/youtube/page";
import PublicLeaderboardPage from "@/app/leaderboard/[guildId]/page";
import { API, DISCORD, PROFILE, SCHEDULE, SETTINGS, SUB, SUGGESTIONS } from "./fixtures";
import { announced, expectNoAxeViolations, focused, mockApi, show } from "./helpers";

vi.mock("next/navigation", () => ({ useParams: () => ({ guildId: "222222222222222222" }), usePathname: () => "/dashboard/profile" }));
beforeEach(() => { window.history.replaceState(null, "", "/"); });

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const row = { discordId: "1", displayName: "amy", avatarUrl: null, totalXp: 5, level: 1, messageCount: 1, xpMessageCount: 1 };
const REPLIES: Record<string, unknown> = {
  [`GET ${API}`]: SETTINGS,
  [`GET ${API}/discord`]: DISCORD,
  [`GET ${API}/schedules`]: [SCHEDULE],
  [`GET ${API}/youtube`]: [SUB],
  [`GET ${API}/suggestions`]: SUGGESTIONS,
  [`GET ${API}/leaderboard?offset=0&limit=11`]: [row],
  "GET /api/leaderboard/222222222222222222?offset=0&limit=11": { guildName: "Test Guild", entries: [row] },
  "GET /api/profile": PROFILE,
};
const failure = (status: number) => () => Response.json({ error: "x", code: "X" }, { status });
const offline = () => { throw new TypeError("Failed to fetch"); };

describe.each([
  ["settings", SettingsPage, `GET ${API}`, "Verification"],
  ["schedules", SchedulesPage, `GET ${API}/schedules`, "Scheduled Messages"],
  ["YouTube list", YouTubePage, `GET ${API}/youtube`, "YouTube Notifications"],
  ["YouTube on/off", YouTubePage, `GET ${API}`, "YouTube Notifications"],
  ["suggestions", SuggestionsPage, `GET ${API}/suggestions`, "Suggestions"],
  ["leaderboard", LeaderboardPage, `GET ${API}/leaderboard?offset=0&limit=11`, "Leaderboard"],
  ["public leaderboard", PublicLeaderboardPage, "GET /api/leaderboard/222222222222222222?offset=0&limit=11", "Leaderboard"],
  ["profile", ProfilePage, "GET /api/profile", "Your Profile"],
])("a failed %s load", (_name, page, request, heading) => {
  it.each([["404", failure(404)], ["429", failure(429)], ["500", failure(500)], ["network error", offline]])("%s: says so, and loads on Try again", async (_status, reply) => {
    const replies = { ...REPLIES, [request]: reply as unknown };
    mockApi(replies);
    const user = show(createElement(page));
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(document.body.textContent).toMatch(/Failed to load|There is no leaderboard here/);
    expect(screen.queryAllByRole("switch")).toEqual([]);
    expect(document.body.textContent).not.toMatch(/No .* yet|Unverified/);
    replies[request] = REPLIES[request];
    retry.focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("heading", { level: 1, name: heading });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Try again" })).toBeNull());
    await waitFor(() => expect(focused().textContent).toBe(heading));
  });
});

describe("channels that can't be loaded", () => {
  it.each([["schedules", SchedulesPage], ["YouTube", YouTubePage]])("the %s page says so and tries again", async (_name, page) => {
    const replies = { ...REPLIES, [`GET ${API}/discord`]: failure(500) as unknown };
    mockApi(replies);
    const user = show(createElement(page));
    await screen.findByText("DragonBot can't see this server's channels");
    await expectNoAxeViolations();
    replies[`GET ${API}/discord`] = DISCORD;
    await user.click(button("Try again"));
    await screen.findByText(/#general/);
    expect(screen.queryByText("DragonBot can't see this server's channels")).toBeNull();
  });

  it("the settings page tries again without losing edits", async () => {
    const replies = { ...REPLIES, [`GET ${API}/discord`]: failure(500) as unknown };
    mockApi(replies);
    const user = show(<SettingsPage />);
    await user.click(await screen.findByRole("switch", { name: /ban sync|verif/i }).catch(() => screen.getAllByRole("switch")[0]!));
    expect(button("Save Changes")).toBeTruthy();
    replies[`GET ${API}/discord`] = DISCORD;
    await user.click(button("Try again"));
    await waitFor(() => expect(screen.queryByText("DragonBot can't see this server's channels and roles")).toBeNull());
    expect(button("Save Changes")).toBeTruthy();
  });
});

describe("the server list", () => {
  it("says that it couldn't load instead of that there are no servers", async () => {
    const guild = { guildId: "222222222222222222", guildName: "Test Guild", iconUrl: null, isAdmin: true };
    const replies: Record<string, unknown> = { "GET /api/guilds": failure(429), "GET /api/auth": {} };
    mockApi(replies);
    const user = show(<DashboardLayout>page</DashboardLayout>);
    await screen.findByText("Your servers couldn't be loaded.");
    expect(document.body.textContent).not.toContain("No servers yet");
    replies["GET /api/guilds"] = [guild];
    await user.click(button("Try again"));
    expect(await screen.findByRole("link", { name: "Test Guild" })).toBeTruthy();
    expect(screen.queryByText("Your servers couldn't be loaded.")).toBeNull();
  });
});

describe("a page that breaks", () => {
  it("offers to try again", async () => {
    const reset = vi.fn();
    const user = show(<DashboardError reset={reset} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Something went wrong");
    await user.click(button("Try again"));
    expect(reset).toHaveBeenCalledOnce();
  });
});

describe("a change that fails", () => {
  const FAILURES: [string, () => unknown, RegExp | null][] = [
    ["error with a reason", () => Response.json({ error: "Not now." }, { status: 403 }), /^Not now\.$/],
    ["error without JSON", () => new Response("<html>", { status: 502 }), null],
    ["network error", offline, null],
  ];

  describe.each(FAILURES)("%s", (_name, fail, reason) => {
    const says = async (fallback: string) => {
      const text = reason ?? fallback;
      expect(await screen.findByText(text, { ignore: "[aria-live] *" })).toBeTruthy();
      expect(announced().at(-1)).toMatch(text);
    };

    it("schedules: on/off, delete, edit and create", async () => {
      mockApi({ ...REPLIES, [`PATCH ${API}/schedules/s1`]: fail, [`DELETE ${API}/schedules/s1`]: fail, [`POST ${API}/schedules`]: fail });
      const user = show(<SchedulesPage />);
      await user.click(await screen.findByRole("switch", { name: /^Enable schedule/ }));
      await says("Failed to update.");
      expect(screen.getByRole("switch", { name: /^Enable schedule/, checked: true })).toBeTruthy();
      await user.click(button(/^Delete schedule/));
      await user.click(button("Delete"));
      await says("Failed to delete.");
      expect(screen.queryByRole("alertdialog")).toBeNull();
      await user.click(button(/^Edit/));
      await user.click(button("Save Changes"));
      await says("Failed to update.");
      expect(button("Save Changes")).toBeTruthy(); // not "Saving..."
      await user.click(button("Cancel"));
      await user.click(button("+ New Schedule"));
      await user.type(screen.getByLabelText("Message"), "Hi");
      button("Channel Select a channel").focus();
      await user.keyboard("{Enter}general{Enter}");
      await user.click(button("Create Schedule"));
      await says("Failed to create.");
      expect(button("Create Schedule")).toBeTruthy();
    });

    it("YouTube: the module switch, on/off and remove", async () => {
      mockApi({ ...REPLIES, [`PATCH ${API}`]: fail, [`PATCH ${API}/youtube/y1`]: fail, [`DELETE ${API}/youtube/y1`]: fail });
      const user = show(<YouTubePage />);
      const module = await screen.findByRole("switch", { name: "Enable YouTube notifications" });
      await user.click(module);
      await says("Failed to update YouTube notifications.");
      expect(module.getAttribute("aria-disabled")).toBeNull();
      await user.click(screen.getByRole("switch", { name: "Enable notifications for Chan" }));
      await says("Failed to update.");
      await user.click(button("Delete notifications for Chan"));
      await user.click(button("Remove"));
      await says("Failed to delete.");
    });

    it("suggestions: status and archive", async () => {
      mockApi({ ...REPLIES, [`PATCH ${API}/suggestions/g1`]: fail, [`DELETE ${API}/suggestions/g1`]: fail });
      const user = show(<SuggestionsPage />);
      await user.selectOptions(await screen.findByRole("combobox", { name: "Status of amy's suggestion" }), "approved");
      await says("Failed to update status.");
      await user.click(button("Archive amy's suggestion"));
      await user.click(button("Archive"));
      await says("Failed to archive the suggestion.");
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("profile: save", async () => {
      mockApi({ ...REPLIES, "PATCH /api/profile": fail });
      const user = show(<ProfilePage />);
      await user.type(await screen.findByLabelText("Major"), "CS");
      const bar = within(screen.getByRole("region", { name: "Unsaved changes" }));
      await user.click(bar.getByRole("button", { name: "Save Changes" }));
      await says("Failed to save.");
      expect(bar.getByRole("button", { name: "Save Changes" })).toBeTruthy();
    });
  });

  it("goes away when the next try works", async () => {
    const replies = { ...REPLIES, [`PATCH ${API}/schedules/s1`]: failure(500) as unknown };
    mockApi(replies);
    const user = show(<SchedulesPage />);
    await user.click(await screen.findByRole("switch", { name: /^Enable schedule/ }));
    await screen.findByText("x", { ignore: "[aria-live] *" });
    replies[`PATCH ${API}/schedules/s1`] = { ...SCHEDULE, isEnabled: false };
    await user.click(screen.getByRole("switch", { name: /^Enable schedule/ }));
    await screen.findByText("Paused");
    expect(screen.queryByText("x", { ignore: "[aria-live] *" })).toBeNull();
  });
});
