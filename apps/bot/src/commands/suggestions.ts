import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { BotContext } from "../types/context.js";
import type { BotCommand } from "../types/commands.js";
import { replyAppErrorOrFail, replyServerOnly } from "../utils/command-helpers.js";
import { infoEmbed } from "../utils/embeds.js";
import { quoteStart } from "../utils/markdown.js";
import { authorStatus } from "../utils/suggestion-status.js";

const MAX_SHOWN = 10;
/** Of each suggestion. Escaping can double it, and ten of them must fit in one embed. */
const QUOTE_MAX = 150;

const command: BotCommand = {
  ephemeral: true,
  data: new SlashCommandBuilder()
    .setName("suggestions")
    .setDescription("See your latest suggestions in this server and what happened to them"),

  async execute(interaction: ChatInputCommandInteraction, ctx: BotContext) {
    if (!interaction.guildId) {
      await replyServerOnly(interaction);
      return;
    }

    try {
      const rows = await ctx.services.suggestion.listByAuthor(interaction.guildId, interaction.user.id, MAX_SHOWN);
      if (rows.length === 0) {
        await interaction.editReply({
          embeds: [infoEmbed("You haven't made a suggestion in this server yet. Make one with `/suggest`.")],
        });
        return;
      }

      const entries = rows.map((row) => {
        const made = `<t:${Math.floor(row.createdAt.getTime() / 1000)}:D>`;
        return `**${authorStatus(row.status)}** · ${made}\n${quoteStart(row.suggestion, QUOTE_MAX)}`;
      });
      await interaction.editReply({ embeds: [infoEmbed(entries.join("\n\n")).setTitle("Your latest suggestions")] });
    } catch (err) {
      await replyAppErrorOrFail(interaction, err, () => ctx.logger.error({ err }, "Error in /suggestions"));
    }
  },
};

export default command;
