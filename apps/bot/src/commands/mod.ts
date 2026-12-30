import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  EmbedBuilder,
  type ChatInputCommandInteraction,
  type GuildMember,
  type GuildTextBasedChannel,
  type TextChannel,
} from "discord.js";
import type { BotContext } from "../types/context.js";
import type { BotCommand } from "../types/commands.js";
import { successEmbed, errorEmbed } from "../utils/embeds.js";

function canPostIn(channel: GuildTextBasedChannel, member: GuildMember): boolean {
  const send = channel.isThread() ? PermissionFlagsBits.SendMessagesInThreads : PermissionFlagsBits.SendMessages;
  return channel.permissionsFor(member)?.has([PermissionFlagsBits.ViewChannel, send]) ?? false;
}

const command: BotCommand = {
  skipDefer: true,
  data: new SlashCommandBuilder()
    .setName("mod")
    .setDescription("Moderation tools")
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
    .addSubcommand((sub) =>
      sub
        .setName("talk")
        .setDescription("Send a message as the bot")
        .addStringOption((opt) =>
          opt.setName("message").setDescription("Message to send").setRequired(true),
        )
        .addChannelOption((opt) =>
          opt.setName("channel").setDescription("Channel to send in (defaults to current)"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("react")
        .setDescription("Add a reaction to a message")
        .addStringOption((opt) =>
          opt.setName("message_id").setDescription("Message ID").setRequired(true),
        )
        .addStringOption((opt) =>
          opt.setName("emote").setDescription("Emoji to react with").setRequired(true),
        ),
    ),

  async execute(interaction: ChatInputCommandInteraction, ctx: BotContext) {
    // A server can offer the command to other roles than the default ones, so check here too
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.KickMembers)) {
      const reason = interaction.guildId ? "You need the Kick Members permission to use this." : "This command can only be used in a server.";
      await interaction.reply({ embeds: [errorEmbed(reason)], flags: MessageFlags.Ephemeral });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "talk") {
      const message = interaction.options.getString("message", true);
      const channel = (interaction.options.getChannel("channel") ?? interaction.channel) as TextChannel;

      const embed = new EmbedBuilder()
        .setTitle("📣 Announcement")
        .setColor(0x0099ff)
        .setDescription(message)
        .setFooter({
          text: `Posted by ${interaction.user.username}`,
          iconURL: interaction.user.displayAvatarURL(),
        });

      if (!channel?.isTextBased()) {
        await interaction.reply({ embeds: [errorEmbed("That channel is not a text channel.")], flags: MessageFlags.Ephemeral });
        return;
      }
      if (!canPostIn(channel, interaction.member as GuildMember)) {
        await interaction.reply({ embeds: [errorEmbed("You can't send messages in that channel.")], flags: MessageFlags.Ephemeral });
        return;
      }
      await channel.send({ embeds: [embed] });
      await interaction.reply({ embeds: [successEmbed("Announcement sent!")], flags: MessageFlags.Ephemeral });
    } else if (sub === "react") {
      const messageId = interaction.options.getString("message_id", true);
      const emote = interaction.options.getString("emote", true);

      try {
        const channel = interaction.channel as TextChannel;
        const message = await channel.messages.fetch(messageId);
        await message.react(emote);
        await interaction.reply({ embeds: [successEmbed("Reaction added!")], flags: MessageFlags.Ephemeral });
      } catch (err) {
        ctx.logger.warn({ err }, "Failed to add reaction");
        await interaction.reply({ embeds: [errorEmbed("Failed to add reaction. Check the message ID and emoji.")], flags: MessageFlags.Ephemeral });
      }
    }
  },
};

export default command;
