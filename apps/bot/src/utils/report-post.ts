import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type Embed, type Message } from "discord.js";
import type { ReportStatus } from "@dragonbot/db";
import { EMBED_DESCRIPTION_MAX, truncate } from "./embeds.js";
import { escapeText } from "./markdown.js";

/** The name of the menu command, which is also what its customIds start with. */
export const REPORT_COMMAND = "Report to moderators";

export const REPORT_NOTE_MAX = 1000;

/** With the longest note, which doubles when every character is escaped, both embeds stay within Discord's 6,000. */
const TEXT_MAX = 2800;
const ATTACHMENTS_MAX = 300;

const STATUS_FIELD = "Status";

/** A message being reported, as it was when the member opened the menu. */
export interface ReportDraft {
  messageId: string;
  channelId: string;
  authorId: string;
  authorName: string;
  isWebhook: boolean;
  /** Already escaped and shortened, like `attachments`. */
  text: string;
  attachments: string;
  /** In epoch milliseconds. */
  sentAt: number;
}

export function draftOf(message: Message): ReportDraft {
  return {
    messageId: message.id,
    channelId: message.channelId,
    authorId: message.author.id,
    authorName: message.author.tag,
    isWebhook: message.webhookId !== null,
    text: truncate(escapeText(message.content), TEXT_MAX),
    attachments: truncate(escapeText(message.attachments.map((a) => a.name).join(", ")), ATTACHMENTS_MAX),
    sentAt: message.createdTimestamp,
  };
}

/** The staff post of a new report. */
export function buildReportPost(
  report: { id: string; guildId: string; note: string; reporter: { id: string; tag: string } },
  draft: ReportDraft,
): { embeds: EmbedBuilder[]; components: ActionRowBuilder<ButtonBuilder>[] } {
  const { id, guildId, note, reporter } = report;
  const author = draft.isWebhook
    ? `${escapeText(draft.authorName)} (webhook)`
    : `<@${draft.authorId}> (${escapeText(draft.authorName)})`;
  const link = `https://discord.com/channels/${guildId}/${draft.channelId}/${draft.messageId}`;

  const message = new EmbedBuilder()
    .setColor(0xf0b232)
    .setTitle("Reported Message")
    .setDescription(draft.text || "*No text*")
    .addFields(
      { name: "Author", value: author, inline: true },
      { name: "Channel", value: `<#${draft.channelId}> ([go to the message](${link}))`, inline: true },
      { name: "Sent", value: `<t:${Math.floor(draft.sentAt / 1000)}:f>`, inline: true },
      ...(draft.attachments ? [{ name: "Attachments", value: draft.attachments }] : []),
      { name: "Reported by", value: `<@${reporter.id}> (${escapeText(reporter.tag)})`, inline: true },
      { name: STATUS_FIELD, value: reportStatusText({ status: "open", handledBy: null }), inline: true },
    )
    .setTimestamp();
  const embeds = [message];
  if (note) {
    embeds.push(
      new EmbedBuilder()
        .setColor(0xf0b232)
        .setTitle("Note from the Reporter")
        .setDescription(truncate(escapeText(note), EMBED_DESCRIPTION_MAX)),
    );
  }
  return { embeds, components: reportButtons(id, "open") };
}

export function reportStatusText(report: { status: ReportStatus; handledBy: string | null }): string {
  if (report.status === "open") return "Open";
  return `${report.status === "claimed" ? "Claimed" : "Closed"} by <@${report.handledBy}>`;
}

/** The staff post's embeds with this status in place of the one they show. */
export function withReportStatus(embeds: readonly Embed[], statusText: string): EmbedBuilder[] {
  return embeds.map((embed) => {
    const { fields = [], ...rest } = embed.toJSON();
    return new EmbedBuilder({
      ...rest,
      fields: fields.map((field) => (field.name === STATUS_FIELD ? { ...field, value: statusText } : field)),
    });
  });
}

/** What staff can still do with a report. No row at all once it is closed. */
export function reportButtons(id: string, status: ReportStatus): ActionRowBuilder<ButtonBuilder>[] {
  if (status === "closed") return [];
  const close = new ButtonBuilder()
    .setCustomId(`${REPORT_COMMAND}:close:${id}`)
    .setLabel("Close")
    .setStyle(ButtonStyle.Secondary);
  const claim = new ButtonBuilder()
    .setCustomId(`${REPORT_COMMAND}:claim:${id}`)
    .setLabel("Claim")
    .setStyle(ButtonStyle.Primary);
  return [new ActionRowBuilder<ButtonBuilder>().addComponents(status === "open" ? [claim, close] : [close])];
}
