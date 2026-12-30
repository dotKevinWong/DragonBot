// @vitest-environment jsdom
// The whole request behind the changes that the other page tests look at only by their body: a JSON body with its
// content type, and the session cookie.
import { screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import DashboardLayout from "@/app/dashboard/layout";
import SettingsPage from "@/app/dashboard/server/[guildId]/page";
import YouTubePage from "@/app/dashboard/server/[guildId]/youtube/page";
import { API, DISCORD, SETTINGS, SUB } from "./fixtures";
import { mockApi, show } from "./helpers";

vi.mock("next/navigation", () => ({ useParams: () => ({ guildId: "222222222222222222" }), usePathname: () => "/dashboard/profile" }));

/** Answers like mockApi, and returns the arguments of every fetch that isn't a GET. */
function mockApiAndRecord(replies: Record<string, unknown>): unknown[][] {
  mockApi(replies);
  const api = fetch;
  const changes: unknown[][] = [];
  vi.stubGlobal("fetch", (...args: Parameters<typeof fetch>) => {
    if (args[1]?.method) changes.push(args);
    return api(...args);
  });
  return changes;
}

const json = (method: string, body: unknown) => ({
  method, credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

it("saves the settings", async () => {
  const changes = mockApiAndRecord({ [`GET ${API}`]: SETTINGS, [`GET ${API}/discord`]: DISCORD, [`PATCH ${API}`]: { ...SETTINGS, isBanSyncEnabled: true } });
  window.history.replaceState(null, "", "#moderation");
  const user = show(<SettingsPage />);
  await user.click(await screen.findByRole("switch", { name: "Cross-server ban sync" }));
  await user.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(changes).toEqual([[API, json("PATCH", { isBanSyncEnabled: true })]]));
});

it("looks up a YouTube channel", async () => {
  const changes = mockApiAndRecord({ [`GET ${API}`]: SETTINGS, [`GET ${API}/discord`]: DISCORD, [`GET ${API}/youtube`]: [SUB] });
  const user = show(<YouTubePage />);
  await user.click(await screen.findByRole("button", { name: "+ Add Channel" }));
  await user.keyboard("  @drexel {Enter}");
  await waitFor(() => expect(changes).toEqual([[`${API}/youtube/resolve`, json("POST", { query: "@drexel" })]]));
});

it("logs out", async () => {
  const changes = mockApiAndRecord({ "GET /api/guilds": [], "GET /api/auth": { discord_id: "1", username: "sam", display_name: "Sam", avatar_url: null } });
  vi.spyOn(console, "error").mockImplementation(() => {}); // jsdom can't leave for "/"
  const user = show(<DashboardLayout>page</DashboardLayout>);
  await user.click((await screen.findAllByRole("button", { name: "Log out on all devices" }))[0]!);
  await waitFor(() => expect(changes).toEqual([["/api/auth", { method: "DELETE", credentials: "same-origin" }]]));
});
