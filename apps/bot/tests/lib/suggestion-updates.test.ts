import { describe, expect, it, vi } from "vitest";
import { DiscordAPIError, EmbedBuilder, RESTJSONErrorCodes, type Client } from "discord.js";
import type { Logger } from "pino";
import { SuggestionUpdates } from "../../src/lib/suggestion-updates.js";
import type { GuildService } from "../../src/services/guild.service.js";
import type { SuggestionService } from "../../src/services/suggestion.service.js";

const GUILD = "222222222222222222";
const AUTHOR = "333333333333333333";
const ID = "123e4567-e89b-12d3-a456-426614174000";
const TEXT = "Open the lab on Sundays";

const discordError = (code: number, message = "refused") =>
  new DiscordAPIError({ code, message }, code, 403, "POST", "https://discord.com/api", {
    files: undefined,
    body: { embeds: [{ description: TEXT }] },
  });

/** The staff post /suggest makes, as Discord returns it. */
function staffPost(id: string, authorId = "bot", status = "Pending") {
  const embed = new EmbedBuilder()
    .setTitle("New Suggestion")
    .setDescription(TEXT)
    .addFields({ name: "From", value: `<@${AUTHOR}>`, inline: true }, { name: "Status", value: status, inline: true })
    .setFooter({ text: `ID: ${id}` });
  return { author: { id: authorId }, embeds: [embed.data], edit: vi.fn(async (_content: unknown) => undefined) };
}

function setup(opts: { status?: string; posts?: ReturnType<typeof staffPost>[]; channelGuildId?: string; modNotes?: string | null } = {}) {
  const row = { id: ID, guildId: GUILD, discordId: AUTHOR, suggestion: TEXT, status: opts.status ?? "approved" };
  const findInGuild = vi.fn(async (guildId: string, id: string) => (guildId === GUILD && id === ID ? { ...row } : null));
  const send = vi.fn(async (_message: unknown) => undefined);
  const fetchMember = vi.fn(async (_options: unknown) => ({ send }));
  const fetchMessages = vi.fn(async (_options: unknown) => new Map((opts.posts ?? []).map((post, i) => [String(i), post])));
  const guilds = new Map([[GUILD, { id: GUILD, name: "Dragon *Den*", members: { fetch: fetchMember } }]]);
  const client = {
    user: { id: "bot" },
    guilds: { cache: guilds },
    channels: {
      fetch: vi.fn(async () => ({
        guildId: opts.channelGuildId ?? GUILD,
        isDMBased: () => false,
        isTextBased: () => true,
        messages: { fetch: fetchMessages },
      })),
    },
  } as unknown as Client;
  const guildService = { getSettings: vi.fn(async () => ({ modNotesChannelId: opts.modNotes === undefined ? "c1" : opts.modNotes })) };
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const logger = { child: () => log } as unknown as Logger;
  const updates = new SuggestionUpdates(
    client,
    { findInGuild } as unknown as SuggestionService,
    guildService as unknown as GuildService,
    logger,
  );
  /** The text of the DMs sent so far. */
  const dms = () => send.mock.calls.map(([message]) => (message as { embeds: EmbedBuilder[] }).embeds[0]!.data.description!);
  return { updates, row, findInGuild, send, fetchMember, fetchMessages, guilds, log, dms };
}

describe("the author's DM", () => {
  it.each([
    ["approved", "Good news: it's been approved."],
    ["rejected", "It's not going ahead this time. Thank you for sharing the idea; you're welcome to suggest more."],
    ["completed", "It's done! Thank you for helping to improve the server."],
  ])("%s: names the server, quotes the suggestion and says the outcome", async (status, outcome) => {
    const { updates, dms } = setup({ status });
    await updates.handle(GUILD, ID);
    expect(dms()).toEqual([`There's news about your suggestion in **Dragon \\*Den\\***:\n> ${TEXT}\n\n${outcome}`]);
  });

  it.each(["pending", "archived"])("sends nothing for %s", async (status) => {
    const { updates, send } = setup({ status });
    await updates.handle(GUILD, ID);
    expect(send).not.toHaveBeenCalled();
  });

  it("quotes only the start, on one line, with formatting shown as text", async () => {
    const { updates, row, dms } = setup();
    row.suggestion = `**a**\n# b <@123> @everyone ${"x".repeat(4000)}`;
    await updates.handle(GUILD, ID);
    const quote = dms()[0]!.split("\n")[1]!;
    expect(quote.startsWith("> \\*\\*a\\*\\* \\# b <\u200b@123")).toBe(true);
    expect(quote.length).toBeLessThan(250);
  });

  it("goes only in an embed, which pings nobody", async () => {
    const { updates, send } = setup();
    await updates.handle(GUILD, ID);
    expect(Object.keys(send.mock.calls[0]![0] as object)).toEqual(["embeds"]);
  });

  it("does nothing for a suggestion that isn't in that server, or a server DragonBot isn't in", async () => {
    const other = setup();
    await other.updates.handle("444444444444444444", ID);
    const left = setup();
    left.guilds.clear();
    await left.updates.handle(GUILD, ID);
    for (const s of [other, left]) {
      expect(s.send).not.toHaveBeenCalled();
      expect(s.log.warn).not.toHaveBeenCalled();
    }
  });

  it("sends nothing, and logs no problem, when the author has left the server", async () => {
    const { updates, send, fetchMember, log } = setup();
    fetchMember.mockRejectedValueOnce(discordError(RESTJSONErrorCodes.UnknownMember));
    await updates.handle(GUILD, ID);
    expect(fetchMember).toHaveBeenCalledWith({ user: AUTHOR, force: true });
    expect(send).not.toHaveBeenCalled();
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("ignores closed DMs, and still updates the staff post", async () => {
    const post = staffPost(ID);
    const { updates, send, log } = setup({ posts: [post] });
    send.mockRejectedValueOnce(discordError(RESTJSONErrorCodes.CannotSendMessagesToThisUser));
    await updates.handle(GUILD, ID);
    expect(log.warn).not.toHaveBeenCalled();
    expect(post.edit).toHaveBeenCalledTimes(1);
  });

  it("logs any other failure without the suggestion's text", async () => {
    const post = staffPost(ID);
    const { updates, send, log } = setup({ posts: [post] });
    send.mockRejectedValueOnce(discordError(0, "Discord is down"));
    post.edit.mockRejectedValueOnce(discordError(0, "Discord is down"));
    await updates.handle(GUILD, ID);
    expect(log.warn).toHaveBeenCalledTimes(2);
    for (const [fields] of log.warn.mock.calls) {
      expect(fields).toEqual({ guildId: GUILD, suggestionId: ID, error: expect.stringContaining("Discord is down") });
      expect(JSON.stringify(fields)).not.toContain(TEXT);
    }
  });

  it("logs a failed read, and handles the next request", async () => {
    const { updates, findInGuild, send, log } = setup();
    const err = new Error("db down");
    findInGuild.mockRejectedValueOnce(err);
    await updates.handle(GUILD, ID);
    expect(log.error).toHaveBeenCalledWith({ err, guildId: GUILD, suggestionId: ID }, "Handling a suggestion's new status failed");
    await updates.handle(GUILD, ID);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("one DM for each change", () => {
  it("a repeated request sends no second DM, whether it comes later, at the same time or in capitals", async () => {
    const { updates, send } = setup();
    await Promise.all([updates.handle(GUILD, ID), updates.handle(GUILD, ID), updates.handle(GUILD, ID.toUpperCase())]);
    await updates.handle(GUILD, ID);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("two changes read after the second one give one DM, with the status that stands", async () => {
    const { updates, row, dms } = setup({ status: "approved" });
    row.status = "rejected";
    await Promise.all([updates.handle(GUILD, ID), updates.handle(GUILD, ID)]);
    expect(dms()).toHaveLength(1);
    expect(dms()[0]).toContain("not going ahead");
  });

  it("handles one suggestion's requests in turn, so an old status can't arrive last", async () => {
    const { updates, row, findInGuild, dms } = setup({ status: "approved" });
    let release = (): void => {};
    findInGuild.mockImplementationOnce(async () => {
      const read = { ...row };
      await new Promise<void>((resolve) => { release = resolve; });
      return read;
    });
    const first = updates.handle(GUILD, ID);
    await vi.waitFor(() => expect(findInGuild).toHaveBeenCalledTimes(1));
    row.status = "completed";
    const second = updates.handle(GUILD, ID);
    await new Promise((resolve) => setImmediate(resolve));
    release();
    await Promise.all([first, second]);
    expect(dms().map((text) => text.split("\n").at(-1))).toEqual([expect.stringContaining("approved"), expect.stringContaining("done")]);
  });

  it("sends again when the suggestion was set back and then approved again", async () => {
    const { updates, row, send } = setup({ status: "approved" });
    await updates.handle(GUILD, ID);
    row.status = "pending";
    await updates.handle(GUILD, ID);
    row.status = "approved";
    await updates.handle(GUILD, ID);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("is sent at most five times a day for one suggestion, while the staff post keeps following", async () => {
    vi.useFakeTimers();
    try {
      const post = staffPost(ID);
      const { updates, row, send } = setup({ posts: [post] });
      const change = async (status: string): Promise<void> => {
        row.status = status;
        await updates.handle(GUILD, ID);
      };
      for (let i = 0; i < 4; i++) {
        await change("approved");
        await change("rejected");
      }
      expect(send).toHaveBeenCalledTimes(5);
      expect(post.edit).toHaveBeenCalledTimes(8);
      vi.advanceTimersByTime(24 * 60 * 60 * 1000 + 1);
      await change("completed");
      expect(send).toHaveBeenCalledTimes(6);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the staff post", () => {
  it("gets the new status, and keeps the rest", async () => {
    const post = staffPost(ID);
    const { updates, fetchMessages } = setup({ status: "rejected", posts: [staffPost("another"), post] });
    await updates.handle(GUILD, ID);
    expect(fetchMessages).toHaveBeenCalledWith({ limit: 100, cache: false });
    const { embeds } = post.edit.mock.calls[0]![0] as { embeds: EmbedBuilder[] };
    expect(embeds[0]!.toJSON()).toEqual({
      ...post.embeds[0],
      fields: [{ name: "From", value: `<@${AUTHOR}>`, inline: true }, { name: "Status", value: "Rejected", inline: true }],
    });
  });

  it.each(["pending", "archived"])("is updated for %s too", async (status) => {
    const post = staffPost(ID, "bot", "Approved");
    await setup({ status, posts: [post] }).updates.handle(GUILD, ID);
    expect(post.edit).toHaveBeenCalledTimes(1);
  });

  it("is updated when the author has left", async () => {
    const post = staffPost(ID);
    const { updates, fetchMember } = setup({ posts: [post] });
    fetchMember.mockRejectedValueOnce(discordError(RESTJSONErrorCodes.UnknownMember));
    await updates.handle(GUILD, ID);
    expect(post.edit).toHaveBeenCalledTimes(1);
  });

  it("is left alone when it's another suggestion's or another account's, or already shows the status", async () => {
    const posts = [staffPost("another"), staffPost(ID, "someone"), staffPost(ID, "bot", "Approved")];
    const { updates, log } = setup({ posts });
    await updates.handle(GUILD, ID);
    for (const post of posts) expect(post.edit).not.toHaveBeenCalled();
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("is looked for only in a mod notes channel of the same server", async () => {
    const elsewhere = setup({ channelGuildId: "444444444444444444", posts: [staffPost(ID)] });
    await elsewhere.updates.handle(GUILD, ID);
    expect(elsewhere.fetchMessages).not.toHaveBeenCalled();
    const none = setup({ modNotes: null });
    await none.updates.handle(GUILD, ID);
    expect(none.fetchMessages).not.toHaveBeenCalled();
    expect(none.log.warn).not.toHaveBeenCalled();
  });
});
