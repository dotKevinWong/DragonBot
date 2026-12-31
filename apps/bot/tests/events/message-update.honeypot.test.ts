import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Collection, DiscordAPIError, PermissionsBitField, RESTJSONErrorCodes, type Message, type PartialMessage } from "discord.js";
import event from "../../src/events/message-update.js";
import { HoneypotService } from "../../src/services/honeypot.service.js";
import { RepeatSpamService } from "../../src/services/repeat-spam.service.js";
import type { BotContext } from "../../src/types/context.js";

const T0 = Date.UTC(2026, 11, 31, 14, 35, 0);
const HOUR = 3_600_000;
const INVITE = "discordapp.com/invite/spamclub";

const uncachedOld = { partial: true, content: null } as unknown as PartialMessage;

/** Real honeypot and repeated-message services; Discord, the settings and the log sink are fakes. */
function setup(options: { row?: Record<string, unknown>; logEdits?: boolean } = {}) {
  const row = {
    guildId: "g1",
    isRepeatSpamEnabled: true,
    repeatSpamChannelCount: 3,
    repeatSpamMatchMode: "ignore_case",
    verificationRoleId: "verified-role",
    isHoneypotEnabled: false,
    ...options.row,
  };
  const channels = new Collection(
    ["a", "b", "c", "d"].map((id) => [
      id,
      { id, isTextBased: () => true, messages: { cache: new Collection(), delete: vi.fn(async (_id: string) => {}) } },
    ]),
  );
  const guild = {
    id: "g1",
    members: { ban: vi.fn(async (_id: string, _options: unknown) => "u1"), fetch: vi.fn() },
    bans: {
      fetch: vi.fn(async () => {
        const code = RESTJSONErrorCodes.UnknownBan;
        throw new DiscordAPIError({ code, message: "Unknown Ban" }, code, 404, "GET", "/x", {});
      }),
      remove: vi.fn(async () => null),
    },
    channels: { cache: channels, fetch: vi.fn(async (id: string) => channels.get(id) ?? null) },
  };
  const logging = {
    shouldLog: vi.fn(async () => options.logEdits ?? false),
    sendLogEmbed: vi.fn(async () => {}),
    sendHoneypotEmbed: vi.fn(async () => {}),
    sendNotice: vi.fn(async () => {}),
  };
  const honeypot = new HoneypotService();
  const ctx = {
    logger: { info: vi.fn(), warn: vi.fn() },
    services: {
      honeypot,
      repeatSpam: new RepeatSpamService(),
      logging,
      guild: { getSettings: vi.fn(async () => row), getSettingsFresh: vi.fn(async () => row) },
    },
  } as unknown as BotContext;

  const message = (channelId: string, overrides: Record<string, unknown> = {}) =>
    ({
      partial: false,
      id: `m-${channelId}`,
      guildId: "g1",
      guild,
      inGuild: () => true,
      channelId,
      channel: { id: channelId, name: channelId },
      author: { id: "u1", bot: false, tag: "u1#0001", displayAvatarURL: () => "https://cdn.example/u1.png" },
      member: { permissions: new PermissionsBitField(), roles: { cache: new Collection() } },
      system: false,
      webhookId: null,
      content: INVITE,
      createdTimestamp: T0 - 5_000,
      editedTimestamp: Date.now(),
      nonce: null,
      client: {},
      delete: vi.fn(async () => {}),
      ...overrides,
    }) as unknown as Message<true>;

  /** Edits the account's message in a channel from "hi" to the invite. */
  const edit = async (channelId: string, overrides: Record<string, unknown> = {}) => {
    const edited = message(channelId, overrides);
    await event.execute(message(channelId, { content: "hi", editedTimestamp: null }), edited, ctx);
    return edited;
  };
  return { guild, channels, logging, honeypot, ctx, message, edit };
}

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("messageUpdate and the honeypot", () => {
  it("kicks an account that edits its messages into the same invite in 3 channels", async () => {
    const { guild, logging, edit } = setup();

    await edit("a");
    await edit("b");
    expect(guild.members.ban).not.toHaveBeenCalled();
    await edit("c");

    expect(guild.members.ban).toHaveBeenCalledWith("u1", {
      deleteMessageSeconds: 3600,
      reason: "[Honeypot kick] same message in 3 channels",
    });
    expect(guild.bans.remove).toHaveBeenCalledTimes(1);
    expect(logging.sendHoneypotEmbed).toHaveBeenCalledTimes(1);
  });

  it("catches edits of messages DragonBot never cached", async () => {
    const { guild, ctx, message } = setup();
    for (const id of ["a", "b", "c"]) {
      const fetched = message(id);
      const partial = { partial: true, id: fetched.id, guild, author: null, fetch: vi.fn(async () => fetched) };
      await event.execute(uncachedOld, partial as unknown as PartialMessage, ctx);
    }
    expect(guild.members.ban).toHaveBeenCalledTimes(1);
  });

  it("deletes copies posted over an hour ago, which the ban's cleanup misses", async () => {
    const { channels, edit } = setup();
    await edit("a", { createdTimestamp: T0 - 2 * HOUR });
    await edit("b");
    await edit("c");
    expect(channels.get("a")!.messages.delete).toHaveBeenCalledWith("m-a");
    expect(channels.get("b")!.messages.delete).not.toHaveBeenCalled();
  });

  it("deletes a removed account's later edits, without logging them", async () => {
    const { guild, logging, edit } = setup({ logEdits: true });
    for (const id of ["a", "b", "c"]) await edit(id);
    logging.sendLogEmbed.mockClear();
    const late = await edit("d");
    expect(late.delete).toHaveBeenCalledTimes(1);
    expect(guild.members.ban).toHaveBeenCalledTimes(1);
    expect(logging.sendLogEmbed).not.toHaveBeenCalled();
  });

  it("starts a new case for an edit made after the last case, however old the message", async () => {
    const { guild, edit } = setup();
    for (const id of ["a", "b", "c"]) await edit(id);
    // Past the late-message window, still inside the case-end memory.
    vi.setSystemTime(T0 + 180_000);
    for (const id of ["a", "b", "c"]) await edit(id);
    expect(guild.members.ban).toHaveBeenCalledTimes(2);
  });

  it("ignores updates that aren't fresh edits, such as link previews and pins", async () => {
    const { guild, ctx, message } = setup();
    for (const id of ["a", "b", "c"]) {
      await event.execute(message(id), message(id), ctx);
      await event.execute(uncachedOld, message(id, { editedTimestamp: null }), ctx);
      await event.execute(uncachedOld, message(id, { editedTimestamp: T0 - HOUR }), ctx);
    }
    expect(guild.members.ban).not.toHaveBeenCalled();
  });

  it("leaves verified members alone", async () => {
    const { guild, edit } = setup();
    const member = {
      permissions: new PermissionsBitField(),
      roles: { cache: new Collection([["verified-role", { id: "verified-role" }]]) },
    };
    for (const id of ["a", "b", "c"]) await edit(id, { member });
    expect(guild.members.ban).not.toHaveBeenCalled();
  });

  it("does nothing when the honeypot is off", async () => {
    const { guild, edit } = setup({ row: { isRepeatSpamEnabled: false } });
    for (const id of ["a", "b", "c"]) await edit(id);
    expect(guild.members.ban).not.toHaveBeenCalled();
  });
});
