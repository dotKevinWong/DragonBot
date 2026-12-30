import { describe, expect, it, vi } from "vitest";
import type { ChatInputCommandInteraction } from "discord.js";
import help from "../../src/commands/help.js";
import command from "../../src/commands/suggestions.js";
import type { BotContext } from "../../src/types/context.js";

const CREATED = new Date("2026-01-02T03:04:05.000Z");
const row = (suggestion: string, status: string) => ({ id: "s", suggestion, status, createdAt: CREATED });

async function run(rows: ReturnType<typeof row>[]) {
  const editReply = vi.fn(async (_reply: unknown) => undefined);
  const listByAuthor = vi.fn(async () => rows);
  const interaction = { guildId: "g1", user: { id: "u1" }, editReply } as unknown as ChatInputCommandInteraction;
  const ctx = { logger: { error: vi.fn() }, services: { suggestion: { listByAuthor } } } as unknown as BotContext;
  await command.execute(interaction, ctx);
  expect(editReply).toHaveBeenCalledTimes(1);
  const reply = editReply.mock.calls[0]![0] as { embeds: { data: { description: string } }[] };
  return { listByAuthor, description: reply.embeds[0]!.data.description };
}

describe("/suggestions", () => {
  it("answers only the caller", () => {
    expect(command.data.name).toBe("suggestions");
    expect(command.ephemeral).toBe(true);
  });

  it("lists the caller's own latest suggestions in this server, each with its status", async () => {
    const { listByAuthor, description } = await run([
      row("More chess", "pending"),
      row("Free pizza", "approved"),
      row("No exams", "rejected"),
      row("Dark mode", "completed"),
      row("Old idea", "archived"),
    ]);
    expect(listByAuthor).toHaveBeenCalledWith("g1", "u1", 10);
    const time = `<t:${CREATED.getTime() / 1000}:D>`;
    expect(description).toBe(
      [
        `**Waiting for an answer** · ${time}\n> More chess`,
        `**Approved** · ${time}\n> Free pizza`,
        `**Not going ahead** · ${time}\n> No exams`,
        `**Done** · ${time}\n> Dark mode`,
        `**Archived** · ${time}\n> Old idea`,
      ].join("\n\n"),
    );
  });

  it("shows formatting as text, and fits ten of the longest suggestions in one message", async () => {
    const { description } = await run(Array.from({ length: 10 }, () => row("*".repeat(4000), "rejected")));
    expect(description).toContain("> \\*\\*");
    expect(description.length).toBeLessThanOrEqual(4096);
  });

  it("says how to make a first one", async () => {
    const { description } = await run([]);
    expect(description).toBe("You haven't made a suggestion in this server yet. Make one with `/suggest`.");
  });

  it("is in /help", async () => {
    const editReply = vi.fn(async (_reply: unknown) => undefined);
    await help.execute({ guildId: null, memberPermissions: null, editReply } as unknown as ChatInputCommandInteraction, {} as BotContext);
    expect(JSON.stringify(editReply.mock.calls[0])).toContain("`/suggestions`");
  });
});
