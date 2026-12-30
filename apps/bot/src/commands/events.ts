import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { eventsEmbed } from "../lib/campus-embeds.js";
import { EVENTS_PAGE_URL, type CampusEvent } from "../services/campus-events.service.js";
import type { BotContext } from "../types/context.js";
import type { BotCommand } from "../types/commands.js";
import { easternClock } from "../utils/eastern-date.js";
import { errorEmbed, infoEmbed } from "../utils/embeds.js";

const LINK = `[DragonLink](${EVENTS_PAGE_URL})`;

const command: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("events")
    .setDescription("View the next public campus events on DragonLink"),

  async execute(interaction: ChatInputCommandInteraction, ctx: BotContext) {
    let events: CampusEvent[];
    try {
      events = await ctx.services.campusEvents.upcoming();
    } catch (err) {
      ctx.logger.error({ err }, "Error in /events");
      await interaction.editReply({ embeds: [errorEmbed(`DragonBot can't read the events right now. See ${LINK}.`)] });
      return;
    }
    const embed =
      events.length === 0
        ? infoEmbed(`There are no public events in the next days. See ${LINK}.`)
        : eventsEmbed("Campus events", events, easternClock(new Date()).date);
    await interaction.editReply({ embeds: [embed] });
  },
};

export default command;
