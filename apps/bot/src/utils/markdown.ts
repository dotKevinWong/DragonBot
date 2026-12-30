import { truncate } from "./embeds.js";

/**
 * Someone else's text for use inside a message of the bot: formatting shows as it was typed, and nothing in it becomes a
 * mention, a custom emoji or a time. Links are left as they are, because an escaped character would break them.
 */
export function escapeText(text: string): string {
  return text
    .replace(/https?:\/\/[^\s<>]+|[\\*_~`|[\]()>#+.-]/g, (match) => (match.length > 1 ? match : `\\${match}`))
    // An invisible space rather than a backslash, which Discord would read as the end of a link in front of it
    .replaceAll("<", "<\u200b");
}

/** The start of someone else's text as one quoted line. `max` counts the characters before escaping. */
export function quoteStart(text: string, max: number): string {
  return `> ${escapeText(truncate(text.replace(/\s+/g, " ").trim(), max))}`;
}
