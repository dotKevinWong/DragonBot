import { describe, expect, it, vi } from "vitest";
import type { ChatInputCommandInteraction } from "discord.js";
import leaderboard from "../../src/commands/leaderboard.js";
import rank from "../../src/commands/rank.js";
import type { BotContext } from "../../src/types/context.js";

// Pins what /rank and /leaderboard write, above all the progress bars' glyphs, length and rounding.

type Embed = { data: { description?: string; footer?: { text: string } } };

function setup(xp: object, { isXpEnabled = true, isLeaderboardPublic = true, page = null as number | null } = {}) {
  const editReply = vi.fn(async (_arg: { embeds: Embed[]; components?: { toJSON(): unknown }[] }) => undefined);
  const user = { id: "u1", displayName: "Ana", displayAvatarURL: () => "https://example.com/a.png" };
  const interaction = {
    guildId: "g1",
    guild: { name: "Guild", iconURL: () => null },
    user,
    client: { users: { fetch: vi.fn(async (id: string) => { if (id === "gone") throw new Error("Unknown User"); return { displayName: `name-${id}` }; }) } },
    options: { getUser: () => null, getInteger: () => page },
    editReply,
  } as unknown as ChatInputCommandInteraction;
  const ctx = {
    config: { WEBAPP_URL: "https://example.com" },
    services: { guild: { getSettings: async () => ({ isXpEnabled, isLeaderboardPublic }) }, xp },
  } as unknown as BotContext;
  const embed = () => editReply.mock.calls[0]![0].embeds[0]!.data;
  const buttons = () => editReply.mock.calls[0]![0].components!.map((row) => row.toJSON());
  return { interaction, ctx, embed, buttons };
}

const rankInfo = (currentLevelXp: number, requiredLevelXp: number) => ({
  totalXp: 1234, level: 3, rank: 2, totalUsers: 9, messageCount: 1500, xpMessageCount: 20, currentLevelXp, requiredLevelXp,
});

describe("/rank", () => {
  it.each([
    [0, 295, "▱▱▱▱▱▱▱▱▱▱▱▱", 0],
    [36, 295, "▰▱▱▱▱▱▱▱▱▱▱▱", 12],
    // 61 of 295 is 2.48 twelfths, but the bar is drawn from the rounded 21%
    [61, 295, "▰▰▰▱▱▱▱▱▱▱▱▱", 21],
    [37, 295, "▰▰▱▱▱▱▱▱▱▱▱▱", 13],
    [148, 295, "▰▰▰▰▰▰▱▱▱▱▱▱", 50],
    [294, 295, "▰▰▰▰▰▰▰▰▰▰▰▰", 100],
    [5, 0, "▱▱▱▱▱▱▱▱▱▱▱▱", 0],
  ])("%i of %i XP", async (current, required, bar, percent) => {
    const s = setup({ getRank: () => rankInfo(current, required) });
    await rank.execute(s.interaction, s.ctx);
    expect(s.embed().description).toBe(
      `**RANK #2**  ·  **LEVEL 3**\n\n${bar}  ${percent}% to Level 4\n${current} / ${required} XP  ·  1,500 messages`,
    );
  });

  it("says when there is no XP yet, or XP is off", async () => {
    const none = setup({ getRank: () => null });
    await rank.execute(none.interaction, none.ctx);
    expect(none.embed().description).toBe("You haven't earned any XP yet.");
    const off = setup({}, { isXpEnabled: false });
    await rank.execute(off.interaction, off.ctx);
    expect(off.embed().description).toBe("XP is not enabled in this server.");
  });
});

describe("/leaderboard", () => {
  // Level 1 starts at 155 XP, and level 2 needs 220 more
  const entry = (discordId: string, position: number, totalXp: number) => ({ discordId, rank: position, totalXp, level: 1, messageCount: 1000, xpMessageCount: 5 });
  const line = (heading: string, xp: number, bar: string, current: number) =>
    `${heading} | 1,000 Messages (5 earned XP) | ${xp} XP | Level 1\n${bar} ${current}/220 to Lvl 2`;

  it("lists the page with a bar for each member, and the caller's rank below", async () => {
    const s = setup({
      getLeaderboard: () => [entry("a", 1, 374), entry("gone", 2, 265), entry("c", 3, 169), entry("d", 4, 155)],
      getRank: () => rankInfo(1, 2),
    });
    await leaderboard.execute(s.interaction, s.ctx);
    expect(s.embed().description!.split("\n\n")).toEqual([
      line("🥇\n**name-a**", 374, "▰▰▰▰▰▰▰▰", 219),
      line("🥈\n**gone**", 265, "▰▰▰▰▱▱▱▱", 110),
      line("🥉\n**name-c**", 169, "▰▱▱▱▱▱▱▱", 14),
      line("**4**\n**name-d**", 155, "▱▱▱▱▱▱▱▱", 0),
    ]);
    expect(s.embed().footer!.text).toBe("Your rank: #2 · Level 3 · 1,234 XP · Page 1/1");
  });

  it("links to the web page only when that page is public", async () => {
    const xp = { getLeaderboard: () => [entry("a", 1, 200)], getRank: () => null };
    const open = setup(xp);
    await leaderboard.execute(open.interaction, open.ctx);
    expect(open.buttons()).toMatchObject([{ components: [{ label: "View Full Leaderboard", url: "https://example.com/leaderboard/g1" }] }]);
    const closed = setup(xp, { isLeaderboardPublic: false });
    await leaderboard.execute(closed.interaction, closed.ctx);
    expect(closed.buttons()).toEqual([]);
    expect(closed.embed().description).toContain("name-a");
  });

  it("says when a page doesn't exist, and when there is nothing to list", async () => {
    const far = setup({ getLeaderboard: () => [entry("a", 1, 200)] }, { page: 2 });
    await leaderboard.execute(far.interaction, far.ctx);
    expect(far.embed().description).toBe("Page 2 doesn't exist. There are only 1 page.");
    const empty = setup({ getLeaderboard: () => [] });
    await leaderboard.execute(empty.interaction, empty.ctx);
    expect(empty.embed().description).toBe("No one has earned XP yet.");
  });
});
