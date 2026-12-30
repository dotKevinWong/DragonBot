import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ApplicationCommandOptionType, type ChatInputCommandInteraction } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import help from "../../src/commands/help.js";
import type { LoadedCommand } from "../../src/types/commands.js";
import type { BotContext } from "../../src/types/context.js";
import { EMBED_DESCRIPTION_MAX } from "../../src/utils/embeds.js";

const COMMANDS_DIR = fileURLToPath(new URL("../../src/commands/", import.meta.url));

/** What /help writes for someone with these Discord permissions, or with a manager scope. */
async function helpText(options: { discordPermissions?: boolean; managerScope?: boolean }): Promise<string> {
  const editReply = vi.fn(async (_reply: { embeds: { data: { description?: string } }[] }) => undefined);
  const interaction = {
    guildId: "g1", user: { id: "u1" }, memberPermissions: { has: () => options.discordPermissions ?? false }, editReply,
  } as unknown as ChatInputCommandInteraction;
  const ctx = {
    config: { WEBAPP_URL: "https://example.com" },
    services: { guildAdmin: { hasAnyPermission: async () => options.managerScope ?? false } },
  } as unknown as BotContext;
  await help.execute(interaction, ctx);
  return editReply.mock.calls[0]![0].embeds[0]!.data.description!;
}

/** Every command with its subcommands, as people type them: "roll", "verify email". Menu commands by their name. */
async function loadedCommands(): Promise<string[]> {
  const files = readdirSync(COMMANDS_DIR).filter((file) => file.endsWith(".ts"));
  const modules = await Promise.all(files.map((file) => import(`${COMMANDS_DIR}${file}`) as Promise<{ default: LoadedCommand }>));
  return modules.flatMap(({ default: { data } }) => {
    const json = data.toJSON();
    const { name } = json;
    const options = ("options" in json && json.options) || [];
    const subs = options.filter((o) => o.type === ApplicationCommandOptionType.Subcommand).map((o) => `${name} ${o.name}`);
    return subs.length > 0 ? subs : [name];
  });
}

/** The commands a help text lists, menu commands without a slash. `*` stands for the rest of a name. */
const listed = (text: string): string[] => [...text.matchAll(/^`\/?([^`]+)`/gm)].map((m) => m[1]!.replace(/ [@[].*$/, ""));
const matches = (entry: string, command: string): boolean =>
  entry.endsWith("*") ? command.startsWith(entry.slice(0, -1)) : command === entry;

describe("/help", () => {
  it("lists every command to someone who may use them all, and nothing that doesn't exist", async () => {
    const text = await helpText({ discordPermissions: true });
    const commands = await loadedCommands();
    expect(commands.length).toBeGreaterThan(20);
    expect(commands.filter((c) => !listed(text).some((entry) => matches(entry, c)))).toEqual([]);
    expect(listed(text).filter((entry) => !commands.some((c) => matches(entry, c)))).toEqual([]);
    expect(text.length).toBeLessThanOrEqual(EMBED_DESCRIPTION_MAX);
  });

  it("leaves the staff commands out for everyone else", async () => {
    const text = await helpText({});
    expect(listed(text)).toContain("birthday set");
    for (const command of ["admin", "mod", "schedule", "xp-admin"]) expect(text).not.toContain(`/${command}`);
    expect(await helpText({ managerScope: true })).toBe(await helpText({ discordPermissions: true }));
  });
});
