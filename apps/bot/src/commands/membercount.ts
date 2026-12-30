import { SlashCommandBuilder, EmbedBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { BotContext } from "../types/context.js";
import type { BotCommand } from "../types/commands.js";
import { replyServerOnly } from "../utils/command-helpers.js";
import { getAllMembers } from "../utils/guild-members.js";

const command: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("membercount")
    .setDescription("Get the number of users, bots and verified members in the server"),

  async execute(interaction: ChatInputCommandInteraction, ctx: BotContext) {
    if (!interaction.guild) {
      await replyServerOnly(interaction);
      return;
    }

    const members = await getAllMembers(interaction.guild);

    const memberCount = interaction.guild.memberCount;
    const botCount = members.filter((m) => m.user.bot).size;
    const humanCount = memberCount - botCount;

    let verifiedCount = 0;
    const guild = await ctx.services.guild.getSettings(interaction.guildId!);
    if (guild?.verificationRoleId) {
      verifiedCount = members.filter((m) =>
        m.roles.cache.has(guild.verificationRoleId!),
      ).size;
    }

    const embed = new EmbedBuilder()
      .setTitle("Member Count")
      .setColor(0x0099ff)
      .addFields(
        { name: "👤 Members", value: `${memberCount}` },
        { name: "🤓 Humans", value: `${humanCount}` },
        { name: "😎 Verified", value: `${verifiedCount}` },
        { name: "🤖 Bots", value: `${botCount}` },
      );

    await interaction.editReply({ embeds: [embed] });
  },
};

export default command;
