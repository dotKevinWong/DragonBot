import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { BotContext } from "../types/context.js";
import type { BotCommand } from "../types/commands.js";
import { QUESTION_MAX } from "../lib/openai.js";
import { AppError } from "../types/errors.js";
import { errorEmbed, infoEmbed } from "../utils/embeds.js";
import { replyServerOnly } from "../utils/command-helpers.js";

const command: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("ask")
    .setDescription("Ask the AI a question")
    .addStringOption((opt) =>
      opt.setName("question").setDescription("Your question").setRequired(true).setMaxLength(QUESTION_MAX),
    ),

  async execute(interaction: ChatInputCommandInteraction, ctx: BotContext) {
    if (!interaction.guildId) {
      await replyServerOnly(interaction);
      return;
    }

    const guild = await ctx.services.guild.getSettings(interaction.guildId);
    if (guild && !guild.isAskEnabled) {
      await interaction.editReply({ embeds: [errorEmbed("The AI ask feature is disabled in this server.")] });
      return;
    }

    // Check verification
    const isVerified = await ctx.services.user.isVerified(interaction.user.id);
    if (!isVerified) {
      await interaction.editReply({ embeds: [errorEmbed("You must be verified to use this command. Use `/verify email` first.")] });
      return;
    }

    try {
      const question = interaction.options.getString("question", true);
      const answer = await ctx.ai.ask(question, guild?.askSystemPrompt, { userId: interaction.user.id, guildId: interaction.guildId });
      await interaction.editReply({ embeds: [infoEmbed(answer)] });
    } catch (err) {
      if (err instanceof AppError) {
        await interaction.editReply({ embeds: [errorEmbed(err.message)] });
        return;
      }
      ctx.logger.error({ err }, "Error in /ask");
      await interaction.editReply({ embeds: [errorEmbed("Failed to get a response. Please try again.")] });
    }
  },
};

export default command;
