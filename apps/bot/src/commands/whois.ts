import { SlashCommandBuilder, EmbedBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { BotContext } from "../types/context.js";
import type { BotCommand } from "../types/commands.js";
import { AppError, ErrorCode } from "../types/errors.js";
import { replyAppErrorOrFail, replyServerOnly } from "../utils/command-helpers.js";
import { EMBED_FIELD_MAX, errorEmbed, truncate } from "../utils/embeds.js";

const command: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("whois")
    .setDescription("View a user's profile")
    .addUserOption((opt) =>
      opt.setName("user").setDescription("User to look up (defaults to yourself)"),
    ),

  async execute(interaction: ChatInputCommandInteraction, ctx: BotContext) {
    if (!interaction.guildId) {
      await replyServerOnly(interaction);
      return;
    }

    const targetUser = interaction.options.getUser("user") ?? interaction.user;

    // Discord sends the picked user's membership with the command. The caller is a member
    if (targetUser.id !== interaction.user.id && !interaction.options.getMember("user")) {
      await interaction.editReply({ embeds: [errorEmbed("That user isn't in this server.")] });
      return;
    }

    try {
      const profile = await ctx.services.user.getProfile(targetUser.id);

      const fields: { name: string; value: string; inline: boolean }[] = [];
      if (profile.name) fields.push({ name: "Name", value: profile.name, inline: true });
      if (profile.pronouns) fields.push({ name: "Pronouns", value: profile.pronouns, inline: true });
      if (profile.major) fields.push({ name: "Major", value: profile.major, inline: true });
      if (profile.college) fields.push({ name: "College", value: profile.college, inline: true });
      if (profile.year) fields.push({ name: "Year", value: profile.year, inline: true });
      if (profile.plan) fields.push({ name: "Plan", value: profile.plan, inline: true });
      if (profile.coop1) fields.push({ name: "Co-op 1", value: profile.coop1, inline: true });
      if (profile.coop2) fields.push({ name: "Co-op 2", value: profile.coop2, inline: true });
      if (profile.coop3) fields.push({ name: "Co-op 3", value: profile.coop3, inline: true });
      if (profile.clubs?.length) fields.push({ name: "Clubs", value: truncate(profile.clubs.join(", "), EMBED_FIELD_MAX), inline: false });
      if (profile.description) fields.push({ name: "About", value: truncate(profile.description, EMBED_FIELD_MAX), inline: false });

      const embed = new EmbedBuilder()
        .setColor(0x43b581)
        .setAuthor({ name: targetUser.tag, iconURL: targetUser.displayAvatarURL() })
        .setFields(fields)
        .setFooter({ text: profile.isVerified ? "Verified" : "Not verified" })
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      if (targetUser.id === interaction.user.id && err instanceof AppError && err.code === ErrorCode.PROFILE_DISABLED) {
        // Everyone in the channel sees this reply, so a hidden profile isn't shown to its owner here either
        await interaction.editReply({ embeds: [errorEmbed("Your profile is hidden. You can see and change it on the dashboard: use `/login`.")] });
        return;
      }
      await replyAppErrorOrFail(interaction, err, () => ctx.logger.error({ err }, "Error in /whois"));
    }
  },
};

export default command;
