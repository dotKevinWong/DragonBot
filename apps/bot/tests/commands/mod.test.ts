import { describe, expect, it, vi } from "vitest";
import { MessageFlags, PermissionFlagsBits, PermissionsBitField, type ChatInputCommandInteraction, type EmbedBuilder } from "discord.js";
import command from "../../src/commands/mod.js";
import type { BotContext } from "../../src/types/context.js";

const { KickMembers, ViewChannel, SendMessages, SendMessagesInThreads, Administrator } = PermissionFlagsBits;

/** A member with `permissions` in the server runs /mod for a channel or thread where they have `inChannel`. */
async function mod(sub: "talk" | "react", { permissions = KickMembers, inChannel = ViewChannel | SendMessages, isThread = false, guildId = "g1" as string | null } = {}) {
  const send = vi.fn(async (_message: unknown) => undefined);
  const react = vi.fn(async (_emote: string) => undefined);
  const member = { id: "u1" };
  const channel = {
    isTextBased: () => true,
    isThread: () => isThread,
    permissionsFor: (who: unknown) => (who === member ? new PermissionsBitField(inChannel) : null),
    messages: { fetch: async () => ({ react }) },
    send,
  };
  const reply = vi.fn(async (_reply: { embeds: EmbedBuilder[]; flags: number }) => undefined);
  const interaction = {
    guildId,
    member,
    memberPermissions: guildId ? new PermissionsBitField(permissions) : null,
    user: { username: "mo", displayAvatarURL: () => "https://cdn.example/u1.png" },
    options: { getSubcommand: () => sub, getString: () => "hello", getChannel: () => (sub === "talk" ? channel : null) },
    channel,
    reply,
  } as unknown as ChatInputCommandInteraction;
  await command.execute(interaction, { logger: { warn: vi.fn() } } as unknown as BotContext);
  expect(reply).toHaveBeenCalledTimes(1);
  expect(reply.mock.calls[0]![0].flags).toBe(MessageFlags.Ephemeral);
  return { text: reply.mock.calls[0]![0].embeds[0]!.toJSON().description, didAct: send.mock.calls.length + react.mock.calls.length > 0 };
}

describe("/mod", () => {
  it.each(["talk", "react"] as const)("%s needs Kick Members, whoever Discord offers the command to", async (sub) => {
    const refused = { text: "You need the Kick Members permission to use this.", didAct: false };
    expect(await mod(sub, { permissions: SendMessages })).toEqual(refused);
    expect(await mod(sub, { guildId: null })).toEqual({ text: "This command can only be used in a server.", didAct: false });
    expect((await mod(sub)).didAct).toBe(true);
    expect((await mod(sub, { permissions: Administrator })).didAct).toBe(true);
  });

  it("talk posts only where the caller can post too", async () => {
    const refused = { text: "You can't send messages in that channel.", didAct: false };
    expect(await mod("talk", { inChannel: ViewChannel })).toEqual(refused);
    expect(await mod("talk", { inChannel: SendMessages })).toEqual(refused);
    expect(await mod("talk", { isThread: true })).toEqual(refused);
    expect((await mod("talk", { isThread: true, inChannel: ViewChannel | SendMessagesInThreads })).didAct).toBe(true);
    expect((await mod("talk", { inChannel: Administrator })).didAct).toBe(true);
  });
});
