import { describe, expect, it, vi } from "vitest";
import type { ChatInputCommandInteraction, EmbedBuilder } from "discord.js";
import command from "../../src/commands/poll.js";
import type { BotContext } from "../../src/types/context.js";

/** Runs /poll. `refused` lists reactions Discord doesn't take. Returns the embed as last shown and the reactions added. */
async function poll(options: string[], question = "Q?", refused: string[] = []) {
  let shown: EmbedBuilder | undefined;
  const reactions: string[] = [];
  const reply = {
    react: vi.fn(async (emoji: string) => {
      if (refused.includes(emoji)) throw new Error("Unknown Emoji");
      if (!reactions.includes(emoji)) reactions.push(emoji);
    }),
    edit: vi.fn(async ({ embeds }: { embeds: EmbedBuilder[] }) => void (shown = embeds[0])),
  };
  const interaction = {
    guild: { emojis: { fetch: async () => undefined, cache: new Map([["1", { name: "blob", id: "12345678901234567890", animated: true }]]) } },
    options: { getString: (name: string) => (name === "question" ? question : options[Number(name.slice("option".length)) - 1] ?? null) },
    user: { displayName: "Ana", displayAvatarURL: () => "https://cdn.example/u1.png" },
    reply: async ({ embeds }: { embeds: EmbedBuilder[] }) => {
      shown = embeds[0];
      return reply;
    },
  } as unknown as ChatInputCommandInteraction;
  await command.execute(interaction, { logger: { warn: vi.fn() } } as unknown as BotContext);
  const { title, description } = shown!.toJSON();
  return { title, lines: description?.split("\n") ?? [], reactions };
}

describe("/poll input lengths", () => {
  const options = command.data.toJSON().options as { name: string; max_length?: number }[];
  const max = (name: string) => options.find((o) => o.name === name)!.max_length!;

  it("limits the question and every option", () => {
    expect(max("question")).toBe(250);
    expect(new Set(options.slice(1).map((o) => o.max_length))).toEqual(new Set([180]));
  });

  it("posts the longest question with twenty of the longest options", async () => {
    for (const fill of ["x", "🐉"]) {
      // A shortcode is written out as a longer custom emoji
      const longest = Array.from({ length: 20 }, () => `:blob: ${fill.repeat(max("option1") - 7)}`);
      const { title, lines } = await poll(longest, fill.repeat(max("question")));
      expect(title!.length).toBeLessThanOrEqual(256);
      expect(lines).toHaveLength(20);
    }
  });
});

describe("/poll emoji", () => {
  it.each([
    ["🎂21 candles", "🎂", "21 candles"],
    ["🎉 1st", "🎉", "1st"],
    ["🎉#1 *best*", "🎉", "#1 *best*"],
    ["❤️ Red", "❤️", "Red"],
    ["👍🏽 Yes", "👍🏽", "Yes"],
    ["🇺🇸 Here", "🇺🇸", "Here"],
    ["👨‍👩‍👧 Family", "👨‍👩‍👧", "Family"],
    ["🏴󠁧󠁢󠁥󠁮󠁧󠁿 England", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "England"],
    [":blob: Blob", "<a:blob:12345678901234567890>", "Blob"],
    ["Plain", "🇦", "Plain"],
    ["1st", "🇦", "1st"],
  ])("reads %s as %s and %s", async (option, emoji, label) => {
    const { lines, reactions } = await poll([option]);
    expect(lines).toEqual([`${emoji} ${label}`]);
    expect(reactions).toHaveLength(1);
  });

  it("gives a repeated emoji a letter, so every option has its own reaction", async () => {
    const { lines, reactions } = await poll(["🎉 First", "🎉 Second", "❤ Third", "❤️ Fourth", "<:x:1234567890> Fifth", "<:y:1234567890> Sixth"]);
    expect(lines).toEqual(["🎉 First", "🇧 Second", "❤ Third", "🇩 Fourth", "<:x:1234567890> Fifth", "🇫 Sixth"]);
    expect(reactions).toHaveLength(6);
  });

  it("doesn't use a letter that another option already has", async () => {
    const { lines, reactions } = await poll(["🇧 Bee", "Plain", "🎉 A", "🎉 B"]);
    expect(lines).toEqual(["🇧 Bee", "🇦 Plain", "🎉 A", "🇩 B"]);
    expect(reactions).toHaveLength(4);
    const refused = await poll(["🇧 Bee", "🎉 Party"], "Q?", ["🎉"]);
    expect(refused.lines).toEqual(["🇧 Bee", "🇦 Party"]);
    expect(refused.reactions).toEqual(["🇧", "🇦"]);
  });
});
