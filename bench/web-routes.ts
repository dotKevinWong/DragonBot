/**
 * The dashboard's API routes, whose time is network: this counts, for the real route handlers, the database queries,
 * Discord calls and SEQUENTIAL ROUNDS (calls that can overlap share a round) of one request, then times their CPU.
 * Every outgoing call goes through global fetch, faked here (Neon's HTTP driver uses fetch too), so nothing leaves the
 * machine. A request's network time is about rounds x latency. Query and call counts are exact.
 * Rounds are exact for the single requests; the PAGE rows' rounds can read high on a loaded machine.
 *
 * Run from the repo root:
 *   apps/bot/node_modules/.bin/tsx --tsconfig apps/web/tsconfig.json bench/web-routes.ts
 */
import { bench, id, report } from "./harness.js";

// Production mode, so lib/env.ts never reads a .env file. All values are dummies.
Object.assign(process.env, { NODE_ENV: "production", DATABASE_URL: "postgresql://u:p@db.invalid/x", JWT_SECRET: "x".repeat(40), DISCORD_API_TOKEN: "dummy" });

const USER = id(2, 1);
const GUILD = id(1, 1);
let guildCount = 5;
let owner = true;
let namesStored = true;
let calls: string[] = [];
let rounds = 0;
let waiting: (() => void)[] = [];
let counting = true;

/** Answers every waiting call at once when nothing else can run, and counts that as one round. */
function tick(): void {
  setImmediate(() => setImmediate(() => {
    if (waiting.length === 0) return;
    rounds++;
    const now = waiting;
    waiting = [];
    for (const go of now) go();
  }));
}

const VALUES: Record<string, (row: number) => unknown> = {
  guild_id: (r) => id(1, r + 1), guild_name: (r) => `Server ${r}`, discord_id: (r) => id(2, r + 1), jwt_invalid_before: () => null,
  permissions: () => "{*}", updated_at: () => new Date().toISOString(), created_at: () => new Date().toISOString(),
  total_xp: (r) => 1000 - r, level: () => 5, message_count: () => 9, xp_message_count: () => 9, is_xp_enabled: () => "t", username: (r) => `u${r}`, display_name: (r) => `U${r}`,
};
const ARRAYS = /^(log_events|offtopic_images|xp_excluded_channel_ids|xp_excluded_role_ids)$/;
function sqlAnswer(body: { query: string; params: unknown[] }): object {
  const table = /(?:from|into|update) "(\w+)"/.exec(body.query)![1]!;
  const list = /^select (.*?) from/.exec(body.query)?.[1] ?? "";
  const columns = [...list.matchAll(/"(\w+)"(?=,|$)/g)].map((m) => m[1]!);
  const n =
    table === "guilds" ? (body.query.includes("where") ? 1 : guildCount)
    : table === "guild_admins" ? 0
    : table === "user_xp" ? Number(body.params[1])
    : table === "discord_user_cache" ? (namesStored && body.query.startsWith("select") ? body.params.length : 0)
    : 1;
  return {
    command: "SELECT", rowCount: n, rowAsArray: true, fields: columns.map((name) => ({ name, dataTypeID: 25 })),
    rows: Array.from({ length: n }, (_, r) => columns.map((c) => (VALUES[c] ? VALUES[c](r) : ARRAYS.test(c) ? "{}" : null))),
  };
}
function discordAnswer(url: string): object {
  if (url.includes("/users/")) return { id: url.split("/").at(-1), username: "u", global_name: "U", avatar: null };
  if (url.endsWith("/channels")) return Array.from({ length: 80 }, (_, i) => ({ id: id(4, i), name: `c${i}`, type: 0, position: i, parent_id: null }));
  if (url.endsWith("/roles")) return Array.from({ length: 60 }, (_, i) => ({ id: id(3, i), name: `r${i}`, color: i, position: i, managed: false }));
  if (url.includes("/members/")) return { user: { id: USER }, roles: [id(3, 1)] };
  return { owner_id: owner ? USER : id(2, 99), icon: null, roles: [{ id: id(3, 1), permissions: "32" }] };
}
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  const isDb = !url.startsWith("https://discord.com/");
  const body = isDb ? sqlAnswer(JSON.parse(String(init!.body))) : discordAnswer(url);
  if (counting) {
    calls.push(isDb ? "db" : url.replace("https://discord.com/api/v10", "").replace(/\d{17,}/g, "*"));
    await new Promise<void>((r) => { waiting.push(r); tick(); });
  }
  return new Response(JSON.stringify(body), { status: 200 });
}) as typeof fetch;

const log = console.log;
const api = "../apps/web/src/app/api";
const mod = async (p: string) => { const m = await import(`${api}/${p}/route.ts`); return (m.GET ?? m.default.GET) as (r: Request, c: object) => Promise<Response>; };
const auth = await import("../apps/web/src/lib/auth.js");
const cookie = `dragonbot_session=${await auth.signJwt(USER)}`;
const guildsRoute = await mod("guilds"), me = await mod("auth"), settings = await mod("server/[guildId]");
const discord = await mod("server/[guildId]/discord"), board = await mod("server/[guildId]/leaderboard"), publicBoard = await mod("leaderboard/[guildId]");
const schedules = await mod("server/[guildId]/schedules"), youtube = await mod("server/[guildId]/youtube");

type Route = (r: Request, c: object) => Promise<Response>;
const call = async (route: Route, query = "", guildId = GUILD): Promise<number> => {
  const res = await route(new Request(`http://localhost/api${query}`, { headers: { cookie } }), { params: Promise.resolve({ guildId }) });
  const text = await res.text();
  if (res.status !== 200) throw new Error(`${res.status} ${text}`);
  return text.length;
};
const table: object[] = [];
/** One request, or several sent together as a page does. */
async function count(name: string, ...requests: (() => Promise<number>)[]): Promise<void> {
  calls = []; rounds = 0;
  console.log = () => {}; // the query logger prints every query
  const sizes = await Promise.all(requests.map((r) => r()));
  console.log = log;
  const guildCalls = calls.filter((c) => c === "/guilds/*").length;
  table.push({ request: name, "db queries": calls.filter((c) => c === "db").length, "Discord calls": calls.filter((c) => c !== "db").length, "of which GET /guilds/{id}": guildCalls, "sequential rounds": rounds, "JSON bytes": sizes.reduce((a, b) => a + b) });
}
const PAGE = "?offset=0&limit=11";
await count("GET /api/leaderboard (public, names stored)", () => call(publicBoard, PAGE));
await count("GET /api/server/leaderboard (names stored)", () => call(board, PAGE));
namesStored = false;
await count("GET /api/leaderboard (public, 11 names unknown)", () => call(publicBoard, PAGE));
namesStored = true;
for (owner of [true, false]) {
  const who = owner ? "owner" : "Manage Server role";
  await count(`GET /api/server/{id} (${who})`, () => call(settings));
  await count(`GET /api/server/{id}/discord (${who})`, () => call(discord));
}
for (guildCount of [5, 20]) await count(`GET /api/guilds (${guildCount} servers)`, () => call(guildsRoute));
guildCount = 5;
const shell = [() => call(guildsRoute), () => call(me)];
await count("PAGE settings, first visit", ...shell, () => call(settings), () => call(discord));
await count("PAGE schedules, from the sidebar", () => call(schedules), () => call(discord), () => call(settings));
await count("PAGE youtube, from the sidebar", () => call(youtube), () => call(discord), () => call(settings));
await count("PAGE leaderboard, from the sidebar", () => call(board, PAGE), () => call(settings));
console.table(table);

counting = false;
const quiet = (fn: () => Promise<number>) => async () => { console.log = () => {}; await fn(); console.log = log; };
const o = { runs: 60, warmup: 30 };
await bench("FLOOR: one faked query, Response and JSON", quiet(async () => (await (await fetch("https://db.invalid/sql", { body: '{"query":"select \\"guild_id\\" from \\"guilds\\" where","params":[]}' } as RequestInit)).text()).length), o);
await bench("GET /api/leaderboard, 11 rows", quiet(() => call(publicBoard, PAGE)), o);
await bench("GET /api/leaderboard, 100 rows", quiet(() => call(publicBoard)), o);
await bench("GET /api/server/{id}", quiet(() => call(settings)), o);
await bench("GET /api/server/{id}/discord, 80 channels, 60 roles", quiet(() => call(discord)), o);
guildCount = 20;
await bench("GET /api/guilds, 20 servers", quiet(() => call(guildsRoute)), o);
report("API route CPU with network at zero latency");
process.exit(0);
