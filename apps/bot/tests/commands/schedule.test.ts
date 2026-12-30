import { expect, it, vi } from "vitest";
import { PermissionsBitField, type ChatInputCommandInteraction, type EmbedBuilder } from "discord.js";
import command from "../../src/commands/schedule.js";
import type { JobTestResult } from "../../src/lib/scheduler.js";
import type { BotContext } from "../../src/types/context.js";

it.each<[JobTestResult, object]>([
  [{ status: "sent" }, { color: 0x43b581, description: "Test message sent for schedule `s1`." }],
  [{ status: "failed", reason: "The channel is gone." }, { color: 0xff0000, description: "The test message for schedule `s1` was not sent. The channel is gone." }],
  [{ status: "not_found" }, { color: 0xff0000, description: "Scheduled message `s1` not found in this server." }],
])("/schedule test reports %j", async (result, embed) => {
  const editReply = vi.fn(async (_reply: { embeds: EmbedBuilder[] }) => undefined);
  const interaction = {
    guildId: "g1",
    memberPermissions: new PermissionsBitField("ManageGuild"),
    options: { getSubcommand: () => "test", getString: () => "s1" },
    editReply,
  } as unknown as ChatInputCommandInteraction;
  const testJob = vi.fn(async () => result);
  await command.execute(interaction, { scheduler: { testJob } } as unknown as BotContext);
  expect(testJob).toHaveBeenCalledWith("s1", "g1");
  expect(editReply.mock.calls[0]![0].embeds[0]!.toJSON()).toEqual(embed);
});

it.each([
  ["Manage Server", "ManageGuild", false, true],
  ["the schedules scope", "SendMessages", true, true],
  ["neither", "SendMessages", false, false],
] as const)("/schedule for a member with %s", async (_name, permission, hasScope, isAllowed) => {
  for (const sub of ["list", "test"]) {
    const editReply = vi.fn(async (_reply: { embeds: EmbedBuilder[] }) => undefined);
    const interaction = {
      guildId: "g1",
      user: { id: "u1" },
      memberPermissions: new PermissionsBitField(permission),
      options: { getSubcommand: () => sub, getString: () => "s1" },
      editReply,
    } as unknown as ChatInputCommandInteraction;
    const testJob = vi.fn(async () => ({ status: "sent" }));
    const listByGuild = vi.fn(async () => []);
    const hasPermission = vi.fn(async () => hasScope);
    const ctx = { scheduler: { testJob }, services: { scheduledMessage: { listByGuild }, guildAdmin: { hasPermission } }, config: {} } as unknown as BotContext;
    await command.execute(interaction, ctx);
    expect(testJob.mock.calls.length + listByGuild.mock.calls.length).toBe(isAllowed ? 1 : 0);
    if (permission !== "ManageGuild") expect(hasPermission).toHaveBeenCalledWith("g1", "u1", "schedules");
    if (!isAllowed) expect(editReply.mock.calls[0]![0].embeds[0]!.toJSON().description).toBe("You need the `schedules` permission or Manage Server to use this.");
  }
});
