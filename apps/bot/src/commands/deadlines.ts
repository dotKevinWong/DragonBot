import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { DEADLINE_CATEGORIES, type DeadlineCategory } from "@dragonbot/db";
import { deadlinesEmbed } from "../lib/campus-embeds.js";
import type { BotContext } from "../types/context.js";
import type { BotCommand } from "../types/commands.js";
import { easternClock } from "../utils/eastern-date.js";

const MAX_DATES = 15;

const CATEGORY_NAMES: Record<DeadlineCategory, string> = {
  registration: "Registration",
  term: "Term dates",
  coop: "Co-op",
  graduation: "Graduation",
};

const command: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("deadlines")
    .setDescription("View the next dates in Drexel's academic calendar")
    .addStringOption((option) =>
      option
        .setName("category")
        .setDescription("Show only one kind of date")
        .addChoices(DEADLINE_CATEGORIES.map((value) => ({ name: CATEGORY_NAMES[value], value }))),
    ),

  async execute(interaction: ChatInputCommandInteraction, ctx: BotContext) {
    const { academicCalendar } = ctx.services;
    const category = interaction.options.getString("category");
    const today = easternClock(new Date()).date;
    const dates = academicCalendar
      .upcoming(today)
      .filter((date) => category === null || date.category === category)
      .slice(0, MAX_DATES);
    const embed = deadlinesEmbed(dates, academicCalendar.sourcesOf(dates), today, academicCalendar.isFresh(dates));
    await interaction.editReply({ embeds: [embed] });
  },
};

export default command;
