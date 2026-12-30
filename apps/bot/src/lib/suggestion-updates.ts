import { EmbedBuilder, RESTJSONErrorCodes, type Client, type Guild } from "discord.js";
import type { Logger } from "pino";
import type { GuildService } from "../services/guild.service.js";
import type { SuggestionService } from "../services/suggestion.service.js";
import { describeError, hasErrorCode } from "../utils/discord-errors.js";
import { infoEmbed } from "../utils/embeds.js";
import { fetchGuildTextChannel } from "../utils/guild-channel.js";
import { UsageLimiter } from "../utils/cooldown.js";
import { escapeText, quoteStart } from "../utils/markdown.js";
import { STATUS_FIELD, staffPostFooter, staffStatus } from "../utils/suggestion-status.js";

type Suggestion = NonNullable<Awaited<ReturnType<SuggestionService["findInGuild"]>>>;

/** What the author is told. A status that isn't here sends no DM. */
const OUTCOMES = new Map([
  ["approved", "Good news: it's been approved."],
  ["rejected", "It's not going ahead this time. Thank you for sharing the idea; you're welcome to suggest more."],
  ["completed", "It's done! Thank you for helping to improve the server."],
]);

const QUOTE_MAX = 200;

/** How many of the mod notes channel's latest messages are searched for the staff post: the most in one request. */
const MESSAGES_SEARCHED = 100;

/**
 * Passes a suggestion's new status on: a DM to the author, and the status in the staff post. The dashboard sends one
 * request per change, with IDs only, and the row in the database says what the status is.
 */
export class SuggestionUpdates {
  private log: Logger;
  /** The status last passed on for each suggestion, so a repeated request does nothing. Forgotten on a restart. */
  private passedOn = new Map<string, string>();
  /** DMs about one suggestion: enough to correct a mistake, not enough to flood its author. */
  private dms = new UsageLimiter(5, 24 * 60 * 60);
  /** The last request of each suggestion that has one running. */
  private running = new Map<string, Promise<void>>();

  constructor(
    private client: Client,
    private suggestions: SuggestionService,
    private guildService: GuildService,
    logger: Logger,
  ) {
    this.log = logger.child({ component: "suggestion-updates" });
  }

  /** Handles one request, after any earlier one for the same suggestion, so statuses are read in order. Never rejects. */
  handle(guildId: string, suggestionId: string): Promise<void> {
    const key = suggestionId.toLowerCase();
    const run = (this.running.get(key) ?? Promise.resolve())
      .then(() => this.passOn(guildId, key))
      .catch((err: unknown) => {
        this.log.error({ err, guildId, suggestionId: key }, "Handling a suggestion's new status failed");
      })
      .finally(() => {
        if (this.running.get(key) === run) this.running.delete(key);
      });
    this.running.set(key, run);
    return run;
  }

  private async passOn(guildId: string, suggestionId: string): Promise<void> {
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) return;
    const row = await this.suggestions.findInGuild(guildId, suggestionId);
    if (!row || this.passedOn.get(suggestionId) === row.status) return;
    // Before sending: after a failure that can't tell whether the DM arrived, no DM is better than two
    this.passedOn.set(suggestionId, row.status);

    await this.attempt("Sending a suggestion's author the new status failed", row, () => this.tellAuthor(guild, row));
    await this.attempt("Updating the staff post of a suggestion failed", row, () => this.updateStaffPost(row));
  }

  /** Runs one Discord step and logs its failure. Only the error's message: the error itself holds what was sent. */
  private async attempt(problem: string, row: Suggestion, step: () => Promise<void>): Promise<void> {
    try {
      await step();
    } catch (err) {
      this.log.warn({ guildId: row.guildId, suggestionId: row.id, error: describeError(err) }, problem);
    }
  }

  private async tellAuthor(guild: Guild, row: Suggestion): Promise<void> {
    const outcome = OUTCOMES.get(row.status);
    if (!outcome || this.dms.blockedUntil(row.id) !== null) return;
    this.dms.record(row.id);
    const intro = `There's news about your suggestion in **${escapeText(guild.name)}**:`;
    const embed = infoEmbed(`${intro}\n${quoteStart(row.suggestion, QUOTE_MAX)}\n\n${outcome}`).setFooter({
      text: "Use /suggestions in the server to see all your latest ones.",
    });
    try {
      const member = await guild.members.fetch({ user: row.discordId, force: true });
      await member.send({ embeds: [embed] });
    } catch (err) {
      // They left the server, deleted their account or don't accept DMs
      const { UnknownMember, UnknownUser, CannotSendMessagesToThisUser } = RESTJSONErrorCodes;
      if (!hasErrorCode(err, UnknownMember, UnknownUser, CannotSendMessagesToThisUser)) throw err;
    }
  }

  private async updateStaffPost(row: Suggestion): Promise<void> {
    const channelId = (await this.guildService.getSettings(row.guildId))?.modNotesChannelId;
    if (!channelId) return;
    const channel = await fetchGuildTextChannel(this.client, row.guildId, channelId, this.log);
    if (!channel) return;

    const messages = await channel.messages.fetch({ limit: MESSAGES_SEARCHED, cache: false });
    const botId = this.client.user?.id;
    const footer = staffPostFooter(row.id);
    const post = [...messages.values()].find((m) => m.author.id === botId && m.embeds[0]?.footer?.text === footer);
    const embed = post?.embeds[0];
    const value = staffStatus(row.status);
    if (!post || !embed?.fields.some((field) => field.name === STATUS_FIELD && field.value !== value)) return;

    const fields = embed.fields.map((field) => (field.name === STATUS_FIELD ? { ...field, value } : field));
    await post.edit({ embeds: [EmbedBuilder.from(embed).setFields(fields)] });
  }
}
