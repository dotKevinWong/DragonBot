import {
  ActionRowBuilder,
  ApplicationCommandType,
  ButtonBuilder,
  Collection,
  Embed,
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  PermissionsBitField,
  type ButtonInteraction,
  type MessageContextMenuCommandInteraction,
  type ModalBuilder,
  type ModalSubmitInteraction,
} from "discord.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import command from "../../src/commands/report.js";
import type { ReportRepository, ReportRow } from "../../src/repositories/report.repository.js";
import type { GuildService } from "../../src/services/guild.service.js";
import { ReportService } from "../../src/services/report.service.js";
import type { BotContext } from "../../src/types/context.js";

const NAME = "Report to moderators";
const TEXT = "SECRET TEXT";
const NOTE = "SECRET NOTE";

type EmbedJson = { title?: string; description?: string; fields?: { name: string; value: string }[] };
type Payload = { embeds?: EmbedBuilder[]; components?: ActionRowBuilder<ButtonBuilder>[]; flags?: number };

const embedsOf = (payload: Payload): EmbedJson[] => (payload.embeds ?? []).map((e) => e.toJSON());
const textOf = (payload: Payload): string => embedsOf(payload)[0]!.description!;
const buttonsOf = (payload: Payload) =>
  (payload.components ?? []).flatMap((row) => row.toJSON().components.map((b) => b as { label: string; custom_id: string }));
const field = (payload: Payload, name: string) => embedsOf(payload)[0]!.fields!.find((f) => f.name === name)?.value;

/** Rows in memory, with the repository's rules. */
function fakeRepo() {
  const rows = new Map<string, ReportRow>();
  let next = 1;
  const repo = {
    create: vi.fn(async (data: Pick<ReportRow, "guildId" | "messageId" | "reporterId">) => {
      if ([...rows.values()].some((r) => r.messageId === data.messageId && r.reporterId === data.reporterId)) return null;
      const id = `r${next++}`;
      rows.set(id, { ...data, id, status: "open", handledBy: null } as ReportRow);
      return id;
    }),
    remove: vi.fn(async (id: string) => void rows.delete(id)),
    findInGuild: vi.fn(async (guildId: string, id: string) => {
      const row = rows.get(id);
      return row?.guildId === guildId ? row : null;
    }),
    changeStatus: vi.fn(async (guildId: string, id: string, from: string[], status: ReportRow["status"], handledBy: string) => {
      const row = rows.get(id);
      if (row?.guildId !== guildId || !from.includes(row.status)) return null;
      const changed = { ...row, status, handledBy };
      rows.set(id, changed);
      return changed;
    }),
  };
  return { repo, rows };
}

interface Options {
  settings?: Record<string, unknown> | null;
  /** Whether @everyone can view the reports channel. null: Discord gave no permissions. */
  everyoneSees?: boolean | null;
  /** The server's roles, and whether each can view the channel. */
  roles?: Record<string, boolean | null>;
  channelGuildId?: string;
  sendError?: Error;
  scope?: boolean;
}

function setup(options: Options = {}) {
  const settings = { isReportsEnabled: true, reportsChannelId: "reports", ...options.settings };
  const { repo, rows } = fakeRepo();
  const guildService = { getSettings: vi.fn(async () => (options.settings === null ? null : settings)) };
  const report = new ReportService(repo as unknown as ReportRepository, guildService as unknown as GuildService);
  const send = vi.fn(async (_payload: Payload) => {
    if (options.sendError) throw options.sendError;
  });
  const sees = options.everyoneSees === undefined ? false : options.everyoneSees;
  const everyone = { id: "g1" };
  const roles = new Collection(Object.keys(options.roles ?? {}).map((id) => [id, { id }]));
  const permissionsFor = vi.fn((role: { id: string }) => {
    const canView = role === everyone ? sees : options.roles![role.id]!;
    return canView === null ? null : new PermissionsBitField(canView ? PermissionFlagsBits.ViewChannel : 0n);
  });
  const channel = {
    id: "reports", guildId: options.channelGuildId ?? "g1", guild: { roles: { everyone, cache: roles } }, permissionsFor, send,
    isDMBased: () => false, isTextBased: () => true,
  };
  const client = { user: { id: "bot" }, channels: { fetch: vi.fn(async () => channel) } };
  const logs: unknown[] = [];
  const log = (...args: unknown[]) => void logs.push(args);
  const logger = { info: log, warn: log, error: log };
  const sendPostFailure = vi.fn(async (..._args: unknown[]) => undefined);
  const hasPermission = vi.fn(async () => options.scope ?? false);
  const ctx = { logger, services: { report, logging: { sendPostFailure }, guildAdmin: { hasPermission } } } as unknown as BotContext;

  const user = (id: string) => ({ id, tag: `${id}-name` });

  const open = async (message: Record<string, unknown> = {}, userId = "u1", guildId: string | null = "g1") => {
    const interaction = {
      guildId, user: user(userId), client,
      targetMessage: {
        id: "m1", channelId: "c1", author: user("author"), content: TEXT, webhookId: null, system: false,
        createdTimestamp: 1_700_000_000_000, attachments: new Collection([["a1", { name: "notes.pdf" }]]), ...message,
      },
      reply: vi.fn(async (_payload: Payload) => undefined),
      showModal: vi.fn(async (_modal: ModalBuilder) => undefined),
    };
    await command.openMenu(interaction as unknown as MessageContextMenuCommandInteraction, ctx);
    return interaction;
  };

  const submit = async (customId = `${NAME}:submit:m1`, note = NOTE, userId = "u1") => {
    const interaction = {
      customId, guildId: "g1", user: user(userId), client,
      fields: { getTextInputValue: () => note },
      deferReply: vi.fn(async (_payload: Payload) => undefined),
      editReply: vi.fn(async (_payload: Payload) => undefined),
    };
    await command.modal!(interaction as unknown as ModalSubmitInteraction, ctx);
    return interaction;
  };

  const press = async (customId: string, by: { id?: string; permissions?: bigint; guildId?: string } = {}) => {
    const post = send.mock.calls[0]?.[0];
    const interaction = {
      customId, guildId: by.guildId ?? "g1", user: user(by.id ?? "mod"),
      memberPermissions: new PermissionsBitField(by.permissions ?? PermissionFlagsBits.KickMembers),
      message: { embeds: (post?.embeds ?? []).map((e) => (new (Embed as unknown as new (data: unknown) => Embed)(e.toJSON()))) },
      deferUpdate: vi.fn(async () => undefined),
      editReply: vi.fn(async (_payload: Payload) => undefined),
      followUp: vi.fn(async (_payload: Payload) => undefined),
    };
    await command.button!(interaction as unknown as ButtonInteraction, ctx);
    return interaction;
  };

  /** One report, as posted. */
  const reported = async () => {
    await open();
    await submit();
    return send.mock.calls[0]![0];
  };

  return { settings, repo, rows, send, permissionsFor, everyone, sendPostFailure, hasPermission, logs, open, submit, press, reported };
}

afterEach(() => void vi.useRealTimers());

describe("Report to moderators: the menu", () => {
  it("is a message command offered only in servers", () => {
    expect(command.data.toJSON()).toMatchObject({
      name: NAME, type: ApplicationCommandType.Message, contexts: [InteractionContextType.Guild],
    });
  });

  it("opens a modal with an optional note and says who reads the report", async () => {
    const { open } = setup();
    const { showModal, reply } = await open();
    expect(reply).not.toHaveBeenCalled();
    const modal = showModal.mock.calls[0]![0].toJSON();
    expect(modal).toMatchObject({ custom_id: `${NAME}:submit:m1`, title: NAME });
    const text = JSON.stringify(modal);
    for (const part of ["your name", "volunteers", "not to Drexel", "911"]) expect(text).toContain(part);
    expect(text).toContain('"max_length":1000');
    expect(text).toContain('"required":false');
  });

  it.each([
    ["outside a server", {}, "u1", null, "only be used in a server"],
    ["your own message", { author: { id: "u1", tag: "x" } }, "u1", "g1", "your own message"],
    ["a message of this bot", { author: { id: "bot", tag: "x" } }, "u1", "g1", "DragonBot"],
    ["a system message", { system: true }, "u1", "g1", "a notice from Discord"],
    ["a message without an author", { author: null }, "u1", "g1", "a notice from Discord"],
  ] as const)("refuses %s privately", async (_name, message, userId, guildId, words) => {
    const { open } = setup();
    const { reply, showModal } = await open(message, userId, guildId);
    expect(showModal).not.toHaveBeenCalled();
    expect(reply).toHaveBeenCalledTimes(1);
    expect(reply.mock.calls[0]![0].flags).toBe(MessageFlags.Ephemeral);
    expect(textOf(reply.mock.calls[0]![0])).toContain(words);
  });

  it.each([
    ["off", { isReportsEnabled: false }],
    ["without a channel", { reportsChannelId: null }],
    ["without settings", null],
  ])("sends members to the staff while reports are %s", async (_name, settings) => {
    const { open } = setup({ settings });
    const { reply, showModal } = await open();
    expect(showModal).not.toHaveBeenCalled();
    expect(reply.mock.calls[0]![0].flags).toBe(MessageFlags.Ephemeral);
    expect(textOf(reply.mock.calls[0]![0])).toMatch(/doesn't take reports here.*contact its staff/i);
  });
});

describe("Report to moderators: sending", () => {
  it("posts everything staff need, stores only IDs and confirms privately", async () => {
    const { open, submit, send, rows, permissionsFor, everyone, sendPostFailure } = setup();
    await open();
    const { deferReply, editReply } = await submit();

    expect(deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(permissionsFor).toHaveBeenCalledWith(everyone);
    const post = send.mock.calls[0]![0];
    const [message, note] = embedsOf(post);
    expect(message!.description).toBe(TEXT);
    expect(note!.description).toBe(NOTE);
    expect(field(post, "Author")).toBe("<@author> (author\\-name)");
    expect(field(post, "Reported by")).toBe("<@u1> (u1\\-name)");
    expect(field(post, "Channel")).toContain("<#c1>");
    expect(field(post, "Channel")).toContain("https://discord.com/channels/g1/c1/m1");
    expect(field(post, "Sent")).toBe("<t:1700000000:f>");
    expect(field(post, "Attachments")).toBe("notes\\.pdf");
    expect(field(post, "Status")).toBe("Open");
    expect(buttonsOf(post).map((b) => [b.label, b.custom_id])).toEqual([["Claim", `${NAME}:claim:r1`], ["Close", `${NAME}:close:r1`]]);

    expect(rows.get("r1")).toEqual({
      id: "r1", guildId: "g1", reporterId: "u1", reportedUserId: "author", channelId: "c1", messageId: "m1", status: "open", handledBy: null,
    });
    expect(textOf(editReply.mock.calls[0]![0])).toMatch(/was sent.*volunteers.*911/s);
    expect(sendPostFailure).not.toHaveBeenCalled();
  });

  it("leaves out an empty note, names a webhook and shows a message without text", async () => {
    const { open, submit, send } = setup();
    await open({ content: "", webhookId: "w1", author: { id: "w1", tag: "Bridge" }, attachments: new Collection() });
    await submit(undefined, "  ");
    const post = send.mock.calls[0]![0];
    expect(embedsOf(post)).toHaveLength(1);
    expect(textOf(post)).toBe("*No text*");
    expect(field(post, "Author")).toBe("Bridge (webhook)");
    expect(field(post, "Attachments")).toBeUndefined();
  });

  it("keeps the longest message, note and names within what Discord takes", async () => {
    const { open, submit, send } = setup();
    const attachments = new Collection(Array.from({ length: 10 }, (_, i) => [`a${i}`, { name: "_".repeat(250) }] as const));
    await open({ content: "*".repeat(4000), author: { id: "1".repeat(20), tag: "_".repeat(80) }, attachments });
    await submit(undefined, "*".repeat(1000));
    const embeds = embedsOf(send.mock.calls[0]![0]);
    const parts = embeds.flatMap((e) => [e.title ?? "", e.description ?? "", ...(e.fields ?? []).flatMap((f) => [f.name, f.value])]);
    expect(parts.join("").length).toBeLessThanOrEqual(6000);
    for (const f of embeds.flatMap((e) => e.fields ?? [])) expect(f.value.length).toBeLessThanOrEqual(1024);
    expect(embeds[1]!.description).toBe("\\*".repeat(1000));
  });

  it("shows mentions and links in reported text as text", async () => {
    const { open, submit, send } = setup();
    await open({ content: "<@123> [here](https://example.com)" });
    await submit(undefined, "<@&456>");
    const [message, note] = embedsOf(send.mock.calls[0]![0]);
    expect(message!.description).toBe("<\u200b@123\\> \\[here\\]\\(https://example.com)");
    expect(note!.description).toBe("<\u200b@&456\\>");
  });

  it("asks to start again when the message is no longer in memory, and sends nothing", async () => {
    vi.useFakeTimers();
    const { open, submit, send, rows } = setup();
    await open();
    await vi.advanceTimersByTimeAsync(15 * 60_000 + 1);
    expect(textOf((await submit()).editReply.mock.calls[0]![0])).toMatch(/right-click the message/i);
    // Another member's, and another message's
    await open();
    expect(textOf((await submit(undefined, "", "u2")).editReply.mock.calls[0]![0])).toMatch(/right-click the message/i);
    expect(textOf((await submit(`${NAME}:submit:m2`)).editReply.mock.calls[0]![0])).toMatch(/right-click the message/i);
    expect(send).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
  });

  it("refuses a second report of the same message by the same member, and takes another member's", async () => {
    const { open, submit, send } = setup();
    await open();
    await submit();
    await open();
    expect(textOf((await submit()).editReply.mock.calls[0]![0])).toBe("You already reported this message.");
    await open({}, "u2");
    await submit(undefined, "", "u2");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("takes five delivered reports an hour from each member", async () => {
    vi.useFakeTimers();
    const { open, submit, send } = setup();
    for (let i = 1; i <= 5; i++) {
      await open({ id: `m${i}` });
      await submit(`${NAME}:submit:m${i}`);
    }
    // Refused at the menu, so nobody types a note for nothing
    const refused = await open({ id: "m6" });
    expect(refused.showModal).not.toHaveBeenCalled();
    expect(textOf(refused.reply.mock.calls[0]![0])).toMatch(/5 reports an hour.*<t:\d+:R>/);
    expect((await open({ id: "m6" }, "u2")).showModal).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60 * 60_000 + 1);
    expect((await open({ id: "m6" })).showModal).toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(5);
  });

  it.each([
    ["everyone can view the channel", { everyoneSees: true }, /everyone can see <#reports>/i],
    ["Discord gives no permissions for it", { everyoneSees: null }, /everyone can see <#reports>/i],
    ["verified members can view the channel", { settings: { verificationRoleId: "v" }, roles: { v: true } }, /<#reports>.*verification role \(<@&v>\)/],
    ["members with the intro role can view it", { settings: { verificationRoleId: "v", introRoleId: "i" }, roles: { v: false, i: true } }, /<#reports>.*intro role \(<@&i>\)/],
    ["Discord gives no permissions for one of those roles", { settings: { introRoleId: "i" }, roles: { i: null } }, /intro role/],
    ["the channel is in another server", { channelGuildId: "g2" }, /isn't a text channel of this server/],
    ["sending fails", { sendError: new Error("boom") }, /Discord couldn't be reached/],
  ] as [string, Options, RegExp][])("tells the member and the staff when %s, and lets the member try again", async (_name, options, reason) => {
    const { open, submit, send, rows, sendPostFailure, logs } = setup(options);
    for (let i = 0; i < 6; i++) {
      expect((await open()).showModal).toHaveBeenCalled();
      const { editReply } = await submit();
      expect(textOf(editReply.mock.calls[0]![0])).toMatch(/couldn't be delivered/);
      expect(rows.size).toBe(0);
    }
    expect(send).toHaveBeenCalledTimes(options.sendError ? 6 : 0);
    const notice = sendPostFailure.mock.calls[0]!;
    expect(notice[0]).toBe("g1");
    expect(notice[3]).toMatch(reason);
    const told = JSON.stringify([notice.slice(0, 4), logs]);
    for (const secret of [TEXT, NOTE, "u1", "author", "m1", "notes"]) expect(told).not.toContain(secret);
  });

  it("posts when neither the verification role nor the intro role can view the channel, or they no longer exist", async () => {
    const { open, submit, send } = setup({ settings: { verificationRoleId: "v", introRoleId: "deleted" }, roles: { v: false } });
    await open();
    await submit();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("frees the member's place when the row can't be written", async () => {
    const { open, submit, repo, send } = setup();
    for (let i = 0; i < 6; i++) {
      await open();
      repo.create.mockRejectedValueOnce(new Error("no database"));
      await expect(submit()).rejects.toThrow("no database");
    }
    await open();
    await submit();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends nothing when reports were turned off while the modal was open", async () => {
    const { open, submit, send, settings } = setup();
    await open();
    settings.isReportsEnabled = false;
    expect(textOf((await submit()).editReply.mock.calls[0]![0])).toMatch(/doesn't take reports here/);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("Report to moderators: the buttons", () => {
  const CLAIM = `${NAME}:claim:r1`;
  const CLOSE = `${NAME}:close:r1`;

  it("claims, then closes, and shows who did", async () => {
    const { reported, press, rows } = setup();
    await reported();
    const claimed = await press(CLAIM, { id: "mod1" });
    const afterClaim = claimed.editReply.mock.calls[0]![0];
    expect(field(afterClaim, "Status")).toBe("Claimed by <@mod1>");
    expect(embedsOf(afterClaim).map((e) => e.description)).toEqual([TEXT, NOTE]);
    expect(buttonsOf(afterClaim).map((b) => b.label)).toEqual(["Close"]);
    expect(rows.get("r1")).toMatchObject({ status: "claimed", handledBy: "mod1" });

    const closed = await press(CLOSE, { id: "mod2" });
    const afterClose = closed.editReply.mock.calls[0]![0];
    expect(field(afterClose, "Status")).toBe("Closed by <@mod2>");
    expect(afterClose.components).toEqual([]);
    expect(rows.get("r1")).toMatchObject({ status: "closed", handledBy: "mod2" });
    expect(closed.followUp).not.toHaveBeenCalled();
  });

  it("closes a report nobody claimed", async () => {
    const { reported, press, rows } = setup();
    await reported();
    await press(CLOSE);
    expect(rows.get("r1")).toMatchObject({ status: "closed", handledBy: "mod" });
  });

  it("tells the second of two people who press at once, and shows them who was first", async () => {
    const { reported, press, rows } = setup();
    await reported();
    const [first, second] = await Promise.all([press(CLAIM, { id: "mod1" }), press(CLAIM, { id: "mod2" })]);
    expect(first.followUp).not.toHaveBeenCalled();
    const told = second.followUp.mock.calls[0]![0];
    expect(told.flags).toBe(MessageFlags.Ephemeral);
    expect(textOf(told)).toContain("Claimed by <@mod1>");
    expect(field(second.editReply.mock.calls[0]![0], "Status")).toBe("Claimed by <@mod1>");
    expect(rows.get("r1")).toMatchObject({ handledBy: "mod1" });
  });

  it.each([CLAIM, CLOSE])("checks who presses %s, every time", async (customId) => {
    const { reported, press, rows, hasPermission } = setup();
    await reported();
    for (let i = 0; i < 2; i++) {
      const refused = await press(customId, { permissions: PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages });
      expect(refused.editReply).not.toHaveBeenCalled();
      expect(refused.followUp.mock.calls[0]![0].flags).toBe(MessageFlags.Ephemeral);
      expect(rows.get("r1")!.status).toBe("open");
    }
    expect(hasPermission).toHaveBeenCalledTimes(2);
    expect(hasPermission).toHaveBeenCalledWith("g1", "mod", "moderation");
  });

  it.each(["KickMembers", "BanMembers", "ModerateMembers", "ManageMessages", "ManageGuild", "Administrator"] as const)(
    "takes %s for both buttons",
    async (permission) => {
      const { reported, press, rows } = setup();
      await reported();
      await press(CLAIM, { permissions: PermissionFlagsBits[permission] });
      expect(rows.get("r1")!.status).toBe("claimed");
      await press(CLOSE, { permissions: PermissionFlagsBits[permission] });
      expect(rows.get("r1")!.status).toBe("closed");
    },
  );

  it("takes the moderation scope", async () => {
    const { reported, press, rows } = setup({ scope: true });
    await reported();
    await press(CLAIM, { permissions: 0n });
    expect(rows.get("r1")!.status).toBe("claimed");
  });

  it("leaves another server's report alone", async () => {
    const { reported, press, rows } = setup();
    await reported();
    const pressed = await press(CLOSE, { guildId: "g2" });
    expect(textOf(pressed.followUp.mock.calls[0]![0])).toMatch(/no longer stored/);
    expect(rows.get("r1")!.status).toBe("open");
  });

  it("removes the buttons of a report that has been deleted, and says so", async () => {
    const { reported, press, rows } = setup();
    await reported();
    rows.clear();
    const pressed = await press(CLAIM);
    expect(pressed.editReply).toHaveBeenCalledWith({ components: [] });
    expect(textOf(pressed.followUp.mock.calls[0]![0])).toMatch(/no longer stored.*90 days/);
  });
});
