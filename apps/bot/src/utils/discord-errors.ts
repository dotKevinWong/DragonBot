import { DiscordAPIError, RESTJSONErrorCodes } from "discord.js";

/** Whether `err` is a Discord API error with one of these JSON error codes (`RESTJSONErrorCodes`). */
export function hasErrorCode(err: unknown, ...codes: number[]): boolean {
  return err instanceof DiscordAPIError && typeof err.code === "number" && codes.includes(err.code);
}

/** Why a call failed: the error's message, or the thrown value as text. Not shortened. */
export function describeError(err: unknown): string {
  return err instanceof Error && err.message ? err.message : String(err);
}

/** Why a post didn't reach its channel, for the server's staff. `err` is what fetching the channel or sending threw. */
export function postFailureReason(err: unknown): string {
  if (hasErrorCode(err, RESTJSONErrorCodes.UnknownChannel)) return CHANNEL_GONE;
  if (hasErrorCode(err, RESTJSONErrorCodes.MissingAccess, RESTJSONErrorCodes.MissingPermissions)) {
    return "DragonBot isn't allowed to post in the channel. It needs View Channel, Send Messages and Embed Links there.";
  }
  if (hasErrorCode(err, RESTJSONErrorCodes.InvalidFormBodyOrContentType)) {
    return "Discord refused the message. A plain message can have at most 2,000 characters.";
  }
  return "Discord couldn't be reached, or refused the message.";
}

/** The reason when fetchGuildTextChannel finds no channel to post in. */
export const CHANNEL_GONE = "The channel doesn't exist any more, or isn't a text channel of this server.";
