import { EmbedBuilder } from "discord.js";

const COLORS = {
  success: 0x43b581,
  error: 0xff0000,
  info: 0xffcc00,
} as const;

export function successEmbed(description: string): EmbedBuilder {
  return new EmbedBuilder().setColor(COLORS.success).setDescription(description);
}

export function errorEmbed(description: string): EmbedBuilder {
  return new EmbedBuilder().setColor(COLORS.error).setDescription(description);
}

export function infoEmbed(description: string): EmbedBuilder {
  return new EmbedBuilder().setColor(COLORS.info).setDescription(description);
}

/** Discord's limits for the parts of an embed, in characters. A longer part is refused with the whole message. */
export const EMBED_TITLE_MAX = 256;
export const EMBED_DESCRIPTION_MAX = 4096;
export const EMBED_FIELD_MAX = 1024;

/** The text cut to `max` characters, ending in "…" if anything was cut. Never cuts an emoji's two halves apart. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "")}…`;
}
