import { expect, it, vi } from "vitest";
import { Collection, type ChatInputCommandInteraction, type EmbedBuilder } from "discord.js";
import command from "../../src/commands/membercount.js";
import type { BotContext } from "../../src/types/context.js";

it("/membercount answers twice in a row with one member request", async () => {
  const cache = new Collection<string, unknown>();
  let requests = 0;
  const member = (id: string, bot: boolean, roles: string[]) => cache.set(id, { id, user: { bot }, roles: { cache: new Set(roles) } });
  const fetch = vi.fn(async () => {
    // Discord refuses a second full request within 30 seconds
    if (++requests > 1) throw new Error("GatewayRateLimitError");
    member("u1", false, ["verified"]);
    member("u2", false, []);
    member("b1", true, []);
  });
  const editReply = vi.fn(async (_reply: { embeds: EmbedBuilder[] }) => undefined);
  const interaction = { guildId: "g1", guild: { memberCount: 3, members: { cache, fetch } }, editReply } as unknown as ChatInputCommandInteraction;
  const ctx = { services: { guild: { getSettings: async () => ({ verificationRoleId: "verified" }) } } } as unknown as BotContext;

  await command.execute(interaction, ctx);
  await command.execute(interaction, ctx);

  expect(editReply.mock.calls.map(([reply]) => reply.embeds[0]!.toJSON().fields!.map((f) => f.value))).toEqual([
    ["3", "2", "1", "1"],
    ["3", "2", "1", "1"],
  ]);
});
