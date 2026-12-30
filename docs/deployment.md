# Deployment and environment

## The root `.env` is production

The maintainer's repo-root `.env` holds production credentials. `pnpm dev` with it starts a second live bot: it registers commands globally, loads the schedules and runs the birthday and YouTube checks, so members can get duplicate posts. `db:push`, `db:migrate` and the scripts in a local `scripts/` folder read the same file. Use your own Discord application, a Neon branch and separate keys for development. The maintainer runs every schema push to production.

## Where each part runs

- **Bot** → Railway. `railway.json`: Nixpacks, build `pnpm install --frozen-lockfile`, start `cd apps/bot && exec node --import tsx/esm src/index.ts` (what `pnpm --filter bot start` runs, with Node in place of the shell), restart on failure up to 10 times. One instance only (in-memory state).
  - On a deploy Railway sends the old process SIGTERM, then SIGKILL after `drainingSeconds` (20). The bot saves its XP in between, so keep `exec`, without which some shells take the signal and the bot never sees it, and keep the draining time above the bot's 8-second shutdown deadline. The old process's log should end with "XP data flushed to database".
  - `railway.json` has no health check, so a deploy doesn't depend on `/health`. If one is added, set `healthcheckTimeout` well above the time the bot needs to connect and load (nothing answers before that).
  - To hear that the bot is down, point an external uptime monitor at `https://<bot>/health` and let it alert only after two or three failures in a row: an ordinary reconnect answers 503 for a few seconds. It needs `BOT_WEBHOOK_SECRET`, without which the server doesn't start. After 10 failed restarts Railway leaves the bot stopped.
- **Web** → Vercel. `apps/web/vercel.json`: install `cd ../.. && pnpm install`, build `next build`.
- **Database** → Neon (serverless PostgreSQL). Schema changes go out before the code that reads them; see [Schema changes](#schema-changes).

## Node version

Node 24 everywhere. It is stated in three places; change them together:

- `engines.node` in the root `package.json`: Nixpacks reads it for the bot. A `NIXPACKS_NODE_VERSION` variable on the Railway service would override it. The build log's setup step should show `nodejs_24`.
- `engines.node` in `apps/web/package.json`: Vercel reads the one nearest the app, and it wins over the version in the project settings.
- `.nvmrc`: CI, and local use with nvm.

pnpm prints an "Unsupported engine" warning on another version; it doesn't stop.

## Order of a release

1. Apply new columns to production before the code that reads them ships: `select().from(guilds)` names every column, so a missing one breaks every settings read.
2. Then deploy the code. Railway rebuilds the bot only when a path in `railway.json` `watchPatterns` changes.

CI (`.github/workflows/ci.yml`) runs the typecheck, lint, both suites and a web build on pull requests and on main. It uses no secrets. It only reports: merging or deploying past a failure is possible until the maintainer makes the `check` job required on GitHub and turns on "Wait for CI" for the Railway service.

## Schema changes

`packages/db/drizzle/` holds the migration history: one reviewed SQL file per change, starting with `0000_baseline.sql`, which is the whole schema as of 2026-12-30. Never edit or delete a committed migration.

1. Change `packages/db/src/schema.ts`.
2. Write the migration: `pnpm --filter @dragonbot/db db:generate --name <change>`. It needs no database. Read the SQL and commit it with the schema. `apps/bot/tests/db/migrations.test.ts` fails when the two differ.
3. The maintainer applies it to production, before the code that needs it is deployed.

There are two ways to apply a change, and both use `DATABASE_URL` from the root `.env`:

- `db:push` compares `schema.ts` with the database and changes the database to match. It doesn't read or record migrations. It always lists `SET DEFAULT '{}'` for five array columns, even when nothing has changed; that is harmless.
- `db:migrate` runs the committed files that the database hasn't recorded, in one transaction. It can be used on production only after the [migrations so far are marked as applied](#marking-the-migrations-so-far-on-production-once) there.

### Marking the migrations so far on production (once)

Production already has the baseline's tables, and step 1 adds what the later files do. So all of them must be recorded and not run.

1. Run `db:push`, so production matches `schema.ts`. Beyond the five defaults above, it should list only what the files after `0000_baseline.sql` add. If it lists anything else, check that before accepting.
2. Print the SQL that records every migration up to the newest one. This connects to nothing: `pnpm --silent --filter @dragonbot/db db:mark-applied-sql <newest migration name>`. The name is the newest file in `packages/db/drizzle/` without `.sql`, such as `0001_campus_reports_leaderboard`. Without a name the command prints the baseline only, and step 4 would then fail on the tables that step 1 created.
3. Paste it into the Neon SQL editor, on the production branch, and run it. It creates `drizzle.__drizzle_migrations` and adds one row per migration; running it twice is safe.
4. Run `db:migrate`. It should report success and change nothing.

From then on apply changes to production with `db:migrate`. If one goes out with `db:push` instead, record it too, or the next `db:migrate` will try to run it again: `db:mark-applied-sql <migration name>` prints the SQL for every migration up to that one.

If `db:migrate` runs before the migrations are marked, it stops at the first table that already exists and rolls back, so no table changes.

New databases (development, a Neon branch without data) can use either command. Use one of them throughout.

## Undoing a schema change

Drizzle has no down migrations. If a change only added something, deploy the previous code and leave the column: older code ignores it. Otherwise write a new migration that reverses it. A dropped column's data comes back only from a restore.

## Backup and restore

Neon keeps a history of the production branch and can restore it to any moment inside the project's history window. The window depends on the plan and the project's setting (in December 2026: at most 6 hours on Free, 7 days on Launch, 30 days on Scale; see [Neon's plans](https://neon.com/docs/introduction/plans#history-window)). **Check the project's window in the Neon console**: older data can't be recovered this way. Before a risky change, create a Neon branch from production as a copy that doesn't expire with the window.

To restore the whole database:

1. Note the time just before the damage, with its time zone.
2. Check that moment first: in the Neon console, create a branch from production at that time and look at the affected rows there. If only a few rows are wrong, copy them back from this branch and stop here.
3. Stop the bot on Railway and wait until it has exited. It holds settings and XP in memory and saves its XP as it stops, which must not land on the restored data.
4. In the console open **Backup & Restore**, choose **From history** and the time, and restore the production branch. This replaces every table. Neon keeps the state from before the restore as a backup branch, and the connection string doesn't change.
5. If a schema change was made after the restored moment, it is gone. Apply it again (`db:migrate` or `db:push`) before starting code that needs it.
6. Start the bot, so it loads the restored settings and XP. Then check `/xp-admin status`, a leaderboard and the dashboard.

For XP alone, use `/xp-admin archives` and `/xp-admin restore`. The archives are in the same database, so they don't protect against losing it.

## Environment Variables

Infrastructure secrets only. **No guild-specific values.** Both apps read the repo-root `.env` in development.

**Bot** (`apps/bot/src/config.ts`, zod, exits on failure):

```env
DISCORD_API_TOKEN=        # Bot token
BOT_CLIENT_ID=            # Application ID for command registration
DATABASE_URL=             # Neon connection string (URL)
RESEND_API_KEY=           # Resend API key
RESEND_FROM_EMAIL=        # Sender address for verification emails (email)
OPENAI_API_KEY=           # OpenAI key
OPENAI_MODEL=gpt-5-mini   # Default model
WEBAPP_URL=               # e.g. https://app.drexeldiscord.com (URL; used in /login, /help, /admin, /schedule, /leaderboard)
BOT_WEBHOOK_SECRET=       # Optional, min 16 chars; webhook server starts only when set
BOT_WEBHOOK_PORT=3001     # 1-65535, default 3001
```

Read outside zod by `lib/logger.ts`: `LOG_LEVEL` (default `info`), `NODE_ENV` (`development` enables the pino file transport to stdout).

**Web** (`apps/web/src/lib/env.ts`, zod, validated lazily on first access; throws on failure):

```env
DATABASE_URL=             # Required
JWT_SECRET=               # Required, min 32 chars; signs and verifies session JWTs
DISCORD_API_TOKEN=        # Required; bot token for Discord REST permission checks
BOT_WEBHOOK_URL=          # Optional URL: the bot's origin, e.g. http://localhost:3001 (code appends the /webhook/... path; with a path nothing is sent and an error is logged)
BOT_WEBHOOK_SECRET=       # Optional, min 16; must equal the bot's. Webhook calls are skipped unless both are set
BOT_OWNER_IDS=            # Optional: Discord IDs separated by commas, who may open /dashboard/admin. Unset, or with an entry that isn't an ID, nobody may
```

`NODE_ENV` also selects the CSP in `next.config.ts` and the cookie `Secure` flag; outside production `env.ts` loads `../../.env` with `require("dotenv")`.

`BOT_OWNER_IDS` is for the people who run DragonBot, not for a server's staff: its page shows Drexel email addresses from every server. A malformed list is ignored with a line in the log, and the other variables still work. Set it in Vercel and redeploy.

A blank optional variable counts as unset. `next build` needs no variables.

## Gateway Intents and Partials (`client.ts`)

- Intents: `Guilds`, `GuildMembers` (privileged), `GuildMessages`, `GuildBans`, `GuildVoiceStates`, `MessageContent` (privileged). Both privileged intents must be enabled in the Discord developer portal.
- Partials: `Message`, `Channel`, `GuildMember`.

The permissions the honeypot needs are listed in [honeypot.md](honeypot.md#behaviour).
