import { SlashCommandBuilder, EmbedBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { BotContext } from "../types/context.js";
import type { BotCommand } from "../types/commands.js";
import { replyAppErrorOrFail, replyServerOnly } from "../utils/command-helpers.js";
import { EMBED_DESCRIPTION_MAX, truncate } from "../utils/embeds.js";
import { fetchGuildTextChannel } from "../utils/guild-channel.js";
import { STATUS_FIELD, staffPostFooter, staffStatus } from "../utils/suggestion-status.js";

const command: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("suggest")
    .setDescription("Submit a suggestion")
    .addStringOption((opt) =>
      opt.setName("suggestion").setDescription("Your suggestion").setRequired(true).setMaxLength(4000),
    ),

  async execute(interaction: ChatInputCommandInteraction, ctx: BotContext) {
    if (!interaction.guildId) {
      await replyServerOnly(interaction);
      return;
    }

    try {
      const suggestion = interaction.options.getString("suggestion", true);
      const record = await ctx.services.suggestion.create({
        guildId: interaction.guildId,
        discordId: interaction.user.id,
        discordUsername: interaction.user.tag,
        suggestion,
      });

      const userEmbed = new EmbedBuilder()
        .setColor(0x43b581)
        .setTitle("Suggestion Submitted")
        .setDescription(truncate(suggestion, EMBED_DESCRIPTION_MAX))
        .setFooter({
          text: "Thank you for your feedback! You'll get a DM when the staff decide. See your suggestions with /suggestions.",
        })
        .setTimestamp();

      await interaction.editReply({ embeds: [userEmbed] });

      // Post to mod notes channel if configured
      const guild = await ctx.services.guild.getSettings(interaction.guildId);
      if (guild?.modNotesChannelId) {
        try {
          const channel = await fetchGuildTextChannel(
            interaction.client,
            interaction.guildId,
            guild.modNotesChannelId,
            ctx.logger,
          );
          if (channel) {
            const modEmbed = new EmbedBuilder()
              .setColor(0xffcc00)
              .setTitle("New Suggestion")
              .setDescription(truncate(suggestion, EMBED_DESCRIPTION_MAX))
              .addFields(
                { name: "From", value: `<@${interaction.user.id}> (${interaction.user.tag})`, inline: true },
                { name: STATUS_FIELD, value: staffStatus("pending"), inline: true },
              )
              .setFooter({ text: staffPostFooter(record.id) })
              .setTimestamp();
            const msg = await channel.send({ embeds: [modEmbed] });
            await msg.react("👍");
            await msg.react("👎");
          }
        } catch (err) {
          ctx.logger.warn({ err }, "Failed to post suggestion to mod notes");
        }
      }
    } catch (err) {
      await replyAppErrorOrFail(interaction, err, () => ctx.logger.error({ err }, "Error in /suggest"));
    }
  },
};

export default command;
