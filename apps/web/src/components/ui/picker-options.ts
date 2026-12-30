import type { DiscordChannel, DiscordRole } from "@/lib/guild-settings";
import { filterTextChannels } from "@/lib/feature-list";
import type { PickerOption } from "./picker";

/** The channels a picker offers: text and announcement channels, which are those DragonBot posts in, or text channels only. */
export function channelOptions(channels: DiscordChannel[], { textOnly = false }: { textOnly?: boolean } = {}): PickerOption[] {
  return filterTextChannels(channels)
    .filter((c) => !textOnly || c.type === "text")
    .map((c) => ({ id: c.id, label: c.name, kind: "channel" }));
}

/** Roles as picker options, in the order the API gives them (highest first). */
export function roleOptions(roles: DiscordRole[]): PickerOption[] {
  return roles.map((r) => ({ id: r.id, label: r.name, kind: "role", color: r.color }));
}

/** What an empty picker says: no data at all means DragonBot couldn't read the server. */
export function emptyPickerText(hasDiscordData: boolean, what: "channels" | "roles"): string {
  return hasDiscordData ? `No ${what} to choose from` : `DragonBot can't see this server's ${what}`;
}
