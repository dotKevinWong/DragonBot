import { Status, type Client } from "discord.js";

/**
 * Whether the bot is connected to Discord now. `client.isReady()` isn't enough: it stays true from the first connection
 * on, whatever happens to the connection later.
 */
export function isConnected(client: Client): boolean {
  return client.isReady() && client.ws.shards.every((shard) => shard.status === Status.Ready);
}
