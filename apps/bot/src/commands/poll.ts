import { SlashCommandBuilder, EmbedBuilder, type ChatInputCommandInteraction, type Guild } from "discord.js";
import type { BotContext } from "../types/context.js";
import type { BotCommand } from "../types/commands.js";
import { EMBED_DESCRIPTION_MAX, EMBED_TITLE_MAX, truncate } from "../utils/embeds.js";

// Regional indicator emojis: 🇦 through 🇹 (A-T, 20 options max)
const REGIONAL_INDICATORS = Array.from({ length: 20 }, (_, i) =>
  String.fromCodePoint(0x1f1e6 + i),
);

// Match Discord custom emoji <a?:name:id> or Unicode emoji at the start
const CUSTOM_EMOJI_RE = /^(<a?:\w+:\d+>)\s*/;
// Unicode: a flag's two letters, or an emoji with its skin tone, tags and joined emoji. No digits, # or *: those belong
// to the text, although Unicode counts them among the parts of an emoji
const UNICODE_EMOJI_RE =
  /^(\p{Regional_Indicator}{2}|[\p{Emoji_Presentation}\p{Extended_Pictographic}](?:[\uFE0F\p{Emoji_Modifier}\u{E0020}-\u{E007F}]|\u200D\p{Extended_Pictographic})*)\s*/u;

interface PollOption {
  emoji: string;
  label: string;
}

/** What Discord counts as one reaction: a custom emoji's ID, or a Unicode emoji whether or not it asks for colour. */
function reactionKey(emoji: string): string {
  return /^<a?:\w+:(\d+)>$/.exec(emoji)?.[1] ?? emoji.replaceAll("\uFE0F", "");
}

/** The option's own letter, or the first one free if another option has it. */
function freeLetter(index: number, used: ReadonlySet<string>): string {
  const own = REGIONAL_INDICATORS[index]!;
  return used.has(own) ? REGIONAL_INDICATORS.find((letter) => !used.has(letter))! : own;
}

/** Reads the options. One without an emoji, or with one that an earlier option has, gets a letter. */
function parseOptions(rawOptions: string[], guild: Guild | null): PollOption[] {
  const used = new Set<string>();
  return rawOptions.map((raw, index) => {
    const { emoji: typed, label } = parseOption(raw, guild);
    const emoji = typed !== null && !used.has(reactionKey(typed)) ? typed : freeLetter(index, used);
    used.add(reactionKey(emoji));
    return { emoji, label };
  });
}

function parseOption(raw: string, guild: Guild | null): { emoji: string | null; label: string } {
  // Check for Discord custom emoji format: <:name:id> or <a:name:id>
  const customMatch = raw.match(CUSTOM_EMOJI_RE);
  if (customMatch) {
    return {
      emoji: customMatch[1]!,
      label: raw.slice(customMatch[0].length).trim() || raw,
    };
  }

  // Check for Unicode emoji
  const unicodeMatch = raw.match(UNICODE_EMOJI_RE);
  if (unicodeMatch) {
    return {
      emoji: unicodeMatch[1]!,
      label: raw.slice(unicodeMatch[0].length).trim() || raw,
    };
  }

  // Check for :name: shortcode — resolve from guild emojis
  const shortcodeMatch = raw.match(/^:(\w+):\s*/);
  if (shortcodeMatch && guild) {
    const emojiName = shortcodeMatch[1]!;
    const guildEmoji = [...guild.emojis.cache.values()].find((e) => e.name === emojiName);
    if (guildEmoji) {
      const displayStr = guildEmoji.animated
        ? `<a:${guildEmoji.name}:${guildEmoji.id}>`
        : `<:${guildEmoji.name}:${guildEmoji.id}>`;
      return {
        emoji: displayStr,
        label: raw.slice(shortcodeMatch[0].length).trim() || raw,
      };
    }
  }

  return {
    emoji: null,
    label: raw.trim(),
  };
}

/** One line per option. Each gets an equal share of the room, so the last ones are never cut off. */
function optionLines(options: PollOption[]): string {
  const room = Math.floor(EMBED_DESCRIPTION_MAX / options.length) - 1; // 1 for the line break
  return options.map((opt) => `${opt.emoji} ${truncate(opt.label, room - opt.emoji.length - 1)}`).join("\n");
}

const builder = new SlashCommandBuilder()
  .setName("poll")
  .setDescription("Create a poll")
  .addStringOption((opt) =>
    opt.setName("question").setDescription("The poll question").setRequired(true).setMaxLength(250),
  );

// Add 20 optional option arguments
for (let i = 1; i <= 20; i++) {
  builder.addStringOption((opt) =>
    opt.setName(`option${i}`).setDescription(`Option ${i} — you can add an emoji before text (e.g. 🐉 Dragon)`).setRequired(false).setMaxLength(180),
  );
}

const command: BotCommand = {
  skipDefer: true,
  data: builder,

  async execute(interaction: ChatInputCommandInteraction, ctx: BotContext) {
    const question = interaction.options.getString("question", true);

    // Ensure guild emojis are cached for custom emoji resolution
    if (interaction.guild) {
      await interaction.guild.emojis.fetch().catch(() => {});
    }

    // Collect provided options
    const rawOptions: string[] = [];
    for (let i = 1; i <= 20; i++) {
      const val = interaction.options.getString(`option${i}`);
      if (val) rawOptions.push(val);
    }

    // Default: yes/no poll
    if (rawOptions.length === 0) {
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(truncate(`📊 ${question}`, EMBED_TITLE_MAX))
        .setFooter({
          text: `Poll by ${interaction.user.displayName}`,
          iconURL: interaction.user.displayAvatarURL(),
        })
        .setTimestamp();

      const reply = await interaction.reply({ embeds: [embed], fetchReply: true });
      await reply.react("👍");
      await reply.react("👎");
      return;
    }

    // Multi-option poll
    const options = parseOptions(rawOptions, interaction.guild);

    const description = optionLines(options);

    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle(truncate(`📊 ${question}`, EMBED_TITLE_MAX))
      .setDescription(description)
      .setFooter({
        text: `Poll by ${interaction.user.displayName}`,
        iconURL: interaction.user.displayAvatarURL(),
      })
      .setTimestamp();

    const reply = await interaction.reply({ embeds: [embed], fetchReply: true });

    // Add reactions in order
    for (let i = 0; i < options.length; i++) {
      const opt = options[i]!;
      try {
        // Custom emojis: react() needs "name:id" format, not "<:name:id>"
        const customMatch = opt.emoji.match(/^<a?:(\w+:\d+)>$/);
        await reply.react(customMatch ? customMatch[1]! : opt.emoji);
      } catch {
        // Fallback: emoji is from another server or unavailable — use regional indicator
        const fallback = freeLetter(i, new Set(options.filter((o) => o !== opt).map((o) => reactionKey(o.emoji))));
        opt.emoji = fallback;
        try {
          await reply.react(fallback);
        } catch (err) {
          ctx.logger.warn({ err, emoji: fallback }, "Failed to add poll fallback reaction");
        }
      }
    }

    // Update embed if any emojis fell back
    const updatedDescription = optionLines(options);
    if (updatedDescription !== description) {
      embed.setDescription(updatedDescription);
      await reply.edit({ embeds: [embed] });
    }
  },
};

export default command;
