// @vitest-environment jsdom
// The profile, leaderboard and sign-in pages.
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import OAuthPage from "@/app/oauth/page";
import ProfilePage from "@/app/dashboard/profile/page";
import LeaderboardPage from "@/app/dashboard/server/[guildId]/leaderboard/page";
import PublicLeaderboardPage from "@/app/leaderboard/[guildId]/page";
import { API, PROFILE, SETTINGS } from "./fixtures";
import { announced, expectNoAxeViolations, focused, held, mockApi, show } from "./helpers";

vi.mock("next/navigation", () => ({ useParams: () => ({ guildId: "222222222222222222" }), useSearchParams: () => new URLSearchParams(search.current) }));
const search = vi.hoisted(() => ({ current: "" }));

const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("profile page", () => {
  it("says when the description is too long for Discord's profile card", async () => {
    const requests = mockApi({ "GET /api/profile": { ...PROFILE, description: "x".repeat(1024) } });
    const user = show(<ProfilePage />);
    const description = await screen.findByLabelText("Description");
    expect(description.getAttribute("aria-invalid")).toBeNull();
    await user.type(description, "yz");
    expect(description.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Too long by 2 characters: a description can have 1,024.")).toBeTruthy();
    await user.click(screen.getAllByRole("button", { name: "Save Changes" })[0]!);
    expect(announced().at(-1)).toBe("The description is too long.");
    expect(requests).toEqual([]);
  });

  it("names every field, and shows the verified date as text", async () => {
    mockApi({ "GET /api/profile": PROFILE });
    show(<ProfilePage />);
    expect((await screen.findByLabelText<HTMLInputElement>("Name")).value).toBe("Sam");
    for (const name of ["Pronouns", "Major", "College", "Year", "Plan", "Description", "Co-op 1", "Month", "Day", "Year (optional)"]) {
      expect(screen.getByLabelText(name)).toBeTruthy();
    }
    expect(screen.getByText("on January 2, 2026").className).not.toContain("opacity-0");
    await expectNoAxeViolations();
  });

  it("saves from the bar and says so, and keeps the place after Remove birthday", async () => {
    mockApi({ "GET /api/profile": PROFILE, "PATCH /api/profile": (body: object) => ({ ...PROFILE, ...body }) });
    const user = show(<ProfilePage />);
    (await screen.findByRole("button", { name: "Remove birthday" })).focus();
    await user.keyboard("{Enter}");
    expect(focused()).toBe(screen.getByLabelText("Month"));
    const bar = within(screen.getByRole("region", { name: "Unsaved changes" }));
    bar.getByRole("button", { name: "Save Changes" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(focused().textContent).toBe("Your Profile"));
    expect(announced().slice(-2)).toEqual(["Saving", "Profile saved!"]);
  });

  it("sends only what changed here, and then shows what another tab saved", async () => {
    const stored = { ...PROFILE, isProfileDisabled: true, birthMonth: 7, birthDay: 8 }; // since this tab loaded
    const requests = mockApi({ "GET /api/profile": { ...PROFILE, birthMonth: null, birthDay: null }, "PATCH /api/profile": (body: object) => ({ ...stored, ...body }) });
    const user = show(<ProfilePage />);
    await user.type(await screen.findByLabelText("Major"), "CS");
    await user.click(screen.getAllByRole("button", { name: "Save Changes" })[0]!);
    await waitFor(() => expect(screen.getByRole("switch", { name: "Hide my profile" }).getAttribute("aria-checked")).toBe("true"));
    expect(requests.map((r) => r.body)).toEqual([{ major: "CS" }]);
    expect(screen.getByLabelText<HTMLSelectElement>("Month").value).toBe("7");
    expect(screen.getByLabelText<HTMLSelectElement>("Day").value).toBe("8");
    expect(screen.queryByText(/you have unsaved changes/)).toBeNull();
  });

  it("saves other changes beside a stored description over the limit, and checks it once it is edited", async () => {
    const long = { ...PROFILE, description: "x".repeat(1100) };
    const requests = mockApi({ "GET /api/profile": long, "PATCH /api/profile": (body: object) => ({ ...long, ...body }) });
    const user = show(<ProfilePage />);
    await user.click(await screen.findByRole("switch", { name: "Hide my profile" }));
    const save = screen.getAllByRole("button", { name: "Save Changes" })[0]!;
    await user.click(save);
    await waitFor(() => expect(announced().at(-1)).toBe("Profile saved!"));
    expect(requests.map((r) => r.body)).toEqual([{ isProfileDisabled: true }]);
    await user.type(screen.getByLabelText("Description"), "y");
    expect(screen.getByText("Too long by 77 characters: a description can have 1,024.")).toBeTruthy();
    await user.click(save);
    expect(announced().at(-1)).toBe("The description is too long.");
    expect(requests).toHaveLength(1);
  });

  it("keeps edits made while a save runs as unsaved edits", async () => {
    const save = held();
    const requests = mockApi({ "GET /api/profile": PROFILE, "PATCH /api/profile": () => save.answer });
    const user = show(<ProfilePage />);
    await user.type(await screen.findByLabelText("Major"), "CS");
    await user.click(screen.getAllByRole("button", { name: "Save Changes" })[0]!);
    await user.type(screen.getByLabelText("Pronouns"), "they");
    await user.selectOptions(screen.getByLabelText("Day"), "9");
    save.send({ ...PROFILE, major: "CS", isProfileDisabled: true, birthYear: 2004 });
    await waitFor(() => expect(screen.getByRole("switch", { name: "Hide my profile" }).getAttribute("aria-checked")).toBe("true"));
    expect(screen.getByLabelText<HTMLInputElement>("Pronouns").value).toBe("they");
    expect(screen.getByLabelText<HTMLSelectElement>("Day").value).toBe("9");
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Save Changes" })).toHaveLength(2));
    await user.click(screen.getAllByRole("button", { name: "Save Changes" })[0]!);
    expect(requests.at(-1)!.body).toEqual({ pronouns: "they", birthMonth: 5, birthDay: 9, birthYear: null }); // the birthday as this tab shows it
  });
});

describe("birthday fields", () => {
  const options = (name: string) => within(screen.getByRole("combobox", { name })).getAllByRole("option").map((o) => [(o as HTMLOptionElement).value, o.textContent]);

  it("offers the months by name and as many days as the picked month can have", async () => {
    mockApi({ "GET /api/profile": PROFILE });
    const user = show(<ProfilePage />);
    const month = await screen.findByRole("combobox", { name: "Month" });
    const names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    expect(options("Month")).toEqual([["", "Not set"], ...names.map((name, i) => [String(i + 1), name])]);
    const days: number[] = [];
    for (const name of names) {
      await user.selectOptions(month, name);
      days.push(options("Day").length - 1);
    }
    expect(days).toEqual([31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
  });
});

describe("hiding the profile", () => {
  it("saves the switch, says what it hides, and keeps the fields there to edit", async () => {
    const requests = mockApi({ "GET /api/profile": PROFILE, "PATCH /api/profile": (body: object) => ({ ...PROFILE, ...body }) });
    const user = show(<ProfilePage />);
    const hide = await screen.findByRole("switch", { name: "Hide my profile" });
    expect(hide.getAttribute("aria-checked")).toBe("false");
    const text = document.getElementById(hide.getAttribute("aria-describedby")!)!.textContent;
    expect(text).toContain("/whois shows none of it to anyone");
    expect(text).toContain("It doesn't hide your birthday");
    await user.click(hide);
    expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Sam");
    await user.click(screen.getAllByRole("button", { name: "Save Changes" })[0]!);
    await waitFor(() => expect(announced()).toContain("Profile saved!"));
    expect(requests).toEqual([{ method: "PATCH", url: "/api/profile", body: { isProfileDisabled: true } }]);
    expect(hide.getAttribute("aria-checked")).toBe("true");
    await expectNoAxeViolations();
  });
});

describe("leaderboard page", () => {
  it("cuts a long name short so level and XP stay visible, and keeps the whole name", async () => {
    const name = "W".repeat(32);
    mockApi({ [`GET ${API}`]: SETTINGS, [`GET ${API}/leaderboard?offset=0&limit=11`]: [{ discordId: "1", displayName: name, avatarUrl: null, totalXp: 1, level: 1, messageCount: 1, xpMessageCount: 1 }] });
    show(<LeaderboardPage />);
    const cell = await screen.findByText(name);
    expect(cell.className).toContain("truncate");
    expect(cell.title).toBe(name);
    expect(screen.getAllByRole("columnheader").map((h) => h.getAttribute("scope"))).toEqual(Array(6).fill("col"));
    await expectNoAxeViolations();
  });

  it("says Rank for a page with one row", async () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({ discordId: String(i), displayName: `user${i}`, avatarUrl: null, totalXp: 100 - i, level: 1, messageCount: 1, xpMessageCount: 1 }));
    mockApi({ [`GET ${API}`]: SETTINGS, [`GET ${API}/leaderboard?offset=0&limit=11`]: rows, [`GET ${API}/leaderboard?offset=10&limit=11`]: rows.slice(0, 1) });
    const user = show(<LeaderboardPage />);
    await user.click(await screen.findByRole("button", { name: "Next →" }));
    await waitFor(() => expect(announced()).toContain("Rank 11"));
  });

  it("keeps the focus on the pager while a page loads, and says which ranks are shown", async () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({ discordId: String(i), displayName: `user${i}`, avatarUrl: null, totalXp: 100 - i, level: 1, messageCount: 1, xpMessageCount: 1 }));
    mockApi({ [`GET ${API}`]: SETTINGS, [`GET ${API}/leaderboard?offset=0&limit=11`]: rows, [`GET ${API}/leaderboard?offset=10&limit=11`]: rows.slice(0, 2) });
    const user = show(<LeaderboardPage />);
    (await screen.findByRole("button", { name: "Next →" })).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(announced()).toContain("Ranks 11 to 12"));
    expect(screen.getByText("Ranks 11–12")).toBeTruthy();
    expect(focused()).toBe(button("Next →"));
    expect(focused().getAttribute("aria-disabled")).toBe("true");
    await expectNoAxeViolations();
  });
});

describe("public leaderboard page", () => {
  const url = "GET /api/leaderboard/222222222222222222?offset=0&limit=11";

  it("shows rows that come without Discord IDs", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const row = { avatarUrl: null, totalXp: 5, level: 1, messageCount: 1, xpMessageCount: 1 };
    mockApi({ [url]: { guildName: "Test Guild", entries: [{ ...row, displayName: "Ana" }, { ...row, displayName: "Bo" }] } });
    show(<PublicLeaderboardPage />);
    expect(await screen.findByText("Bo")).toBeTruthy();
    expect(consoleError).not.toHaveBeenCalled(); // React names rows without a key here
    consoleError.mockRestore();
  });

  it("says what a 404 can mean", async () => {
    mockApi({});
    show(<PublicLeaderboardPage />);
    expect(await screen.findByText("There is no leaderboard here. The link may be wrong, XP may be off in this server, or its leaderboard isn't public.")).toBeTruthy();
  });

  it("asks for the next page, and names the server", async () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({ displayName: `user${i}`, avatarUrl: null, totalXp: 100 - i, level: 1, messageCount: 1, xpMessageCount: 1 }));
    mockApi({ [url]: { guildName: "Test Guild", entries: rows }, [url.replace("offset=0", "offset=10")]: { guildName: "Test Guild", entries: rows.slice(10) } });
    const user = show(<PublicLeaderboardPage />);
    await screen.findByText("Test Guild");
    expect(screen.queryByText("user10")).toBeNull(); // the eleventh row only says there is another page
    await user.click(button("Next →"));
    expect(await screen.findByText("user10")).toBeTruthy();
    expect(within(screen.getByRole("main")).getByText("Rank 11")).toBeTruthy();
    expect(button("Next →").getAttribute("aria-disabled")).toBe("true");
  });

  it.each([
    ["an error response", () => new Response("{}", { status: 500 })],
    ["a network error", () => { throw new TypeError("Failed to fetch"); }],
    ["a body that isn't JSON", () => new Response("<html>")],
  ])("shows %s, and Try again loads once more", async (_name, fail) => {
    const replies: Record<string, unknown> = { [url]: fail };
    mockApi(replies);
    const user = show(<PublicLeaderboardPage />);
    const main = within(screen.getByRole("main"));
    expect(await main.findByText("Failed to load leaderboard.")).toBeTruthy();
    replies[url] = { guildName: "Test Guild", entries: [] };
    await user.click(button("Try again"));
    expect(await main.findByText("No XP data yet.")).toBeTruthy();
    expect(main.queryByText("Failed to load leaderboard.")).toBeNull();
  });
});

describe("sign-in page", () => {
  const TOKEN = "a".repeat(64);
  const account = { discord_id: "1", username: "sam", display_name: "Sam", avatar_url: null };

  it("names the account and signs in only on a press", async () => {
    search.current = `token=${TOKEN}`;
    let answered = 0;
    const requests = mockApi({
      "POST /api/auth": (body: { preview?: boolean }) => {
        answered++;
        return body.preview ? account : Response.json({ error: "Too late." }, { status: 401 });
      },
    });
    const user = show(<OAuthPage />);
    const signIn = await screen.findByRole("button", { name: "Sign in" });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Sign in as Sam?");
    expect(screen.getByText("sam")).toBeTruthy();
    expect(focused()).toBe(signIn);
    await waitFor(() => expect(announced()).toContain("Sign in as Sam?")); // said in an effect, after the button shows
    expect(requests.map((r) => r.body)).toEqual([{ token: TOKEN, preview: true }]);
    await expectNoAxeViolations({ wholePage: true });
    await user.keyboard("{Enter}");
    await screen.findByText("Too late.");
    expect(requests.map((r) => r.body)).toEqual([{ token: TOKEN, preview: true }, { token: TOKEN }]);
    expect(answered).toBe(2);
  });

  it("says why a link doesn't work", async () => {
    search.current = `token=${TOKEN}`;
    mockApi({ "POST /api/auth": Response.json({ error: "Invalid or expired token." }, { status: 401 }) });
    show(<OAuthPage />);
    expect(await screen.findByText("Invalid or expired token.")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Authentication Failed");
  });

  it("says why signing in failed", async () => {
    search.current = "";
    show(<OAuthPage />);
    await waitFor(() => expect(announced()).toContain("Authentication failed. No token provided."));
  });
});
