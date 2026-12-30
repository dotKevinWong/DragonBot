import { expect, it } from "vitest";
import { Client, Status } from "discord.js";
import { isConnected } from "../../src/utils/connection.js";

/** A real client whose connections report the given states. `isReady()` alone stays true after the first connection. */
function clientWith(shards: Status[], started = true): Client {
  const client = new Client({ intents: [] });
  Object.assign(client.ws, { status: started ? Status.Ready : Status.Idle });
  shards.forEach((status, id) => client.ws.shards.set(id, { status } as never));
  return client;
}

it("is connected only while every connection to Discord is ready", () => {
  expect(isConnected(new Client({ intents: [] }))).toBe(false);
  expect(isConnected(clientWith([Status.Ready], false))).toBe(false);
  expect(isConnected(clientWith([Status.Ready]))).toBe(true);
  for (const status of [Status.Connecting, Status.Resuming, Status.Identifying, Status.WaitingForGuilds, Status.Disconnected]) {
    const client = clientWith([status]);
    expect(client.isReady()).toBe(true);
    expect(isConnected(client)).toBe(false);
  }
  expect(isConnected(clientWith([Status.Ready, Status.Connecting]))).toBe(false);
});
