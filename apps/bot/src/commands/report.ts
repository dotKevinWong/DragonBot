import {
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  InteractionContextType,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type Client,
  type GuildTextBasedChannel,
  type MessageContextMenuCommandInteraction,
  type ModalSubmitInteraction,
  type Role,
} from "discord.js";
import { REPORT_RETENTION_DAYS } from "@dragonbot/db";
import type { ReportTarget } from "../services/report.service.js";
import type { BotContext } from "../types/context.js";
import type { MessageMenuCommand } from "../types/commands.js";
import { AppError } from "../types/errors.js";
import { CHANNEL_GONE, postFailureReason } from "../utils/discord-errors.js";
import { errorEmbed, infoEmbed, successEmbed } from "../utils/embeds.js";
import { fetchGuildTextChannel } from "../utils/guild-channel.js";
import {
  REPORT_COMMAND,
  REPORT_NOTE_MAX,
  buildReportPost,
  draftOf,
  reportButtons,
  reportStatusText,
  withReportStatus,
} from "../utils/report-post.js";

const NOTE_INPUT = "note";

const NOTICE =
  "This server's staff will see your name, this message and your note. They are volunteers: your report goes to them and not to Drexel. **In an emergency, call 911.**";

/** Any one of these lets a member of staff handle reports, and so does the `moderation` manager scope. */
const HANDLER_PERMISSIONS = [
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.Administrator,
];

/** What each button's customId action does to the report. */
const BUTTON_STATUS = { claim: "claimed", close: "closed" } as const;

/**
 * Which ordinary members can see the channel, for the server's staff: everyone, or those with a role that DragonBot gives
 * out. Null when none can. A role for which Discord gives no permissions counts as one that can.
 */
function membersWhoCanView(channel: GuildTextBasedChannel, target: ReportTarget): string | null {
  const { everyone, cache } = channel.guild.roles;
  const canView = (role: Role): boolean => channel.permissionsFor(role)?.has(PermissionFlagsBits.ViewChannel) ?? true;
  if (canView(everyone)) return `Everyone can see <#${channel.id}>. Hide it from @everyone`;
  const roles = [["verification", target.verificationRoleId], ["intro", target.introRoleId]] as const;
  for (const [name, id] of roles) {
    // A role that was deleted since shows nobody anything
    const role = id ? cache.get(id) : undefined;
    if (role && canView(role)) return `Members can see <#${channel.id}> through the ${name} role (<@&${role.id}>). Hide it from that role`;
  }
  return null;
}

/** Posts a report. Returns null when it was posted, otherwise the reason for the server's staff. Never throws. */
async function postReport(
  client: Client,
  guildId: string,
  target: ReportTarget,
  report: { id: string; post: ReturnType<typeof buildReportPost> },
  ctx: BotContext,
): Promise<string | null> {
  try {
    const channel = await fetchGuildTextChannel(client, guildId, target.reportsChannelId, ctx.logger);
    if (!channel) return CHANNEL_GONE;
    const members = membersWhoCanView(channel, target);
    if (members !== null) return `${members}, or pick a channel that only staff can see.`;
    await channel.send(report.post);
    return null;
  } catch (err) {
    ctx.logger.warn({ err, guildId, reportId: report.id }, "Failed to post a report");
    return postFailureReason(err);
  }
}

const command: MessageMenuCommand = {
  data: new ContextMenuCommandBuilder()
    .setName(REPORT_COMMAND)
    .setType(ApplicationCommandType.Message)
    .setContexts(InteractionContextType.Guild),

  async openMenu(interaction: MessageContextMenuCommandInteraction, ctx: BotContext) {
    const refuse = async (reason: string) => {
      await interaction.reply({ embeds: [errorEmbed(reason)], flags: MessageFlags.Ephemeral });
    };
    const { guildId, targetMessage: message, user } = interaction;
    if (!guildId) return refuse("This command can only be used in a server.");
    if (message.system || !message.author) {
      return refuse("This is a notice from Discord, not a member's message. Please contact this server's staff directly.");
    }
    if (message.author.id === user.id) return refuse("You can't report your own message.");
    if (message.author.id === interaction.client.user.id) {
      return refuse("You can't report DragonBot's messages. Please contact this server's staff directly.");
    }

    try {
      await ctx.services.report.checkCanReport(guildId, user.id);
    } catch (err) {
      if (err instanceof AppError) return refuse(err.message);
      throw err;
    }

    ctx.services.report.keepDraft(guildId, user.id, draftOf(message));
    const modal = new ModalBuilder()
      .setCustomId(`${REPORT_COMMAND}:submit:${message.id}`)
      .setTitle(REPORT_COMMAND)
      .addTextDisplayComponents((text) => text.setContent(NOTICE))
      .addLabelComponents((label) =>
        label
          .setLabel("What should the staff know? (optional)")
          .setTextInputComponent(
            new TextInputBuilder()
              .setCustomId(NOTE_INPUT)
              .setStyle(TextInputStyle.Paragraph)
              .setMaxLength(REPORT_NOTE_MAX)
              .setRequired(false),
          ),
      );
    await interaction.showModal(modal);
  },

  async modal(interaction: ModalSubmitInteraction, ctx: BotContext) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const { guildId, user, client } = interaction;
    const messageId = interaction.customId.split(":")[2] ?? "";
    const draft = guildId ? ctx.services.report.takeDraft(guildId, user.id, messageId) : null;
    if (!guildId || !draft) {
      await interaction.editReply({
        embeds: [errorEmbed("Your report wasn't sent, because it was open for too long or you started another one. Please right-click the message and report it again.")],
      });
      return;
    }

    let created;
    try {
      created = await ctx.services.report.create(guildId, user.id, draft);
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      await interaction.editReply({ embeds: [errorEmbed(err.message)] });
      return;
    }

    const { id, ...target } = created;
    const note = interaction.fields.getTextInputValue(NOTE_INPUT).trim();
    const post = buildReportPost({ id, guildId, note, reporter: user }, draft);
    const failure = await postReport(client, guildId, target, { id, post }, ctx);
    if (failure !== null) {
      await ctx.services.logging.sendPostFailure(
        guildId, "reports", "A member's report to moderators wasn't delivered.", failure, client, ctx.logger,
      );
      await ctx.services.report.withdraw(guildId, user.id, id);
      await interaction.editReply({
        embeds: [errorEmbed("Your report couldn't be delivered. Please contact this server's staff directly. In an emergency, call 911.")],
      });
      return;
    }
    await interaction.editReply({
      embeds: [
        successEmbed(
          "Your report was sent to this server's staff. They are volunteers, not Drexel staff, and may take a while to read it. In an emergency, call 911.",
        ),
      ],
    });
  },

  async button(interaction: ButtonInteraction, ctx: BotContext) {
    await interaction.deferUpdate();
    const { guildId, user } = interaction;
    const [, action, id = ""] = interaction.customId.split(":");
    if (action !== "claim" && action !== "close") throw new Error("Unknown report button");

    const mayHandle =
      guildId !== null &&
      (interaction.memberPermissions?.any(HANDLER_PERMISSIONS) ||
        (await ctx.services.guildAdmin.hasPermission(guildId, user.id, "moderation")));
    if (!mayHandle) {
      await interaction.followUp({ embeds: [errorEmbed("Only this server's staff can handle reports.")], flags: MessageFlags.Ephemeral });
      return;
    }

    const { report, changed } = await ctx.services.report.handle(guildId, id, BUTTON_STATUS[action], user.id);
    if (!report) {
      await interaction.editReply({ components: [] });
      await interaction.followUp({
        embeds: [errorEmbed(`This report is no longer stored, so it can't be claimed or closed. Reports are deleted after ${REPORT_RETENTION_DAYS} days.`)],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // From the stored row, so a press that came second also brings the post up to date
    const status = reportStatusText(report);
    await interaction.editReply({
      embeds: withReportStatus(interaction.message.embeds, status),
      components: reportButtons(report.id, report.status),
    });
    if (!changed) {
      await interaction.followUp({
        embeds: [infoEmbed(`Someone was faster. This report is already handled: ${status}.`)],
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};

export default command;
