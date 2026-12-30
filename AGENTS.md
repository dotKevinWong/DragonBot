# AGENTS.md: DragonBot v3

Context for coding agents and contributors. It holds what you can't quickly infer from the code; deeper knowledge is in `docs/` (see "Read before you touch").

## Safety first

- **The maintainer's root `.env` is production.** Never run `pnpm dev`, `db:push`, `db:migrate` or a script against it: that starts a second live bot or changes the live schema. Kevin runs every production schema push. Worktrees have no `.env`.
- **Audits and refactors:** report findings first, and change code only after approval. A refactor must not change behaviour.
- **The GitHub repo is public.** Keep details of unfixed security problems out of commits, docs, issues and PRs. Audits, plans, design notes and the backlog are the maintainer's own files (`.claude/`, ignored by git): don't commit them.
- Never add debug, test or admin-bypass routes, `eval()` or `new Function()`, wildcard CORS, or disabled certificate checks, not even temporarily.

## What it is

A Discord bot for Drexel University communities that serves many servers, plus a web dashboard. No server, channel or role ID is hardcoded: per-server settings live in the `guilds` table and are edited only in the dashboard. Bot commands read or operate; they don't change settings (`/admin managers-*` writes `guild_admins`).

- `apps/bot`: discord.js 14, run from TypeScript by `tsx` with no build step, hosted on Railway. Database driver: postgres-js.
- `apps/web`: Next.js 16 App Router, React 19 and Tailwind 4, hosted on Vercel. Database driver: Neon HTTP, which has no transactions.
- `packages/db`: Drizzle schema, clients, and rules shared by both apps. Ships as TypeScript source.
- `bench/`: performance benchmarks. `docs/`: everything longer than a rule.

TypeScript strict, ESM, pnpm workspaces with Turborepo.

## Commands

```bash
pnpm install                                              # all packages
pnpm typecheck                                            # tsc in every package
pnpm lint                                                 # ESLint, rules in eslint.config.js
pnpm test                                                 # both suites
pnpm --filter bot exec vitest run tests/config.test.ts    # one bot test file
pnpm --filter web exec vitest run tests/lib/auth.test.ts  # one web test file
pnpm --filter bot dev                                     # bot only; see "Safety first"
pnpm --filter web dev                                     # dashboard on port 3000; see "Safety first"
apps/bot/node_modules/.bin/tsx bench/message-create.ts    # a benchmark; each file's header has its command
```

- `pnpm build` builds the web app and needs no environment variables. Don't read `env` when a module loads: that would break it.
- CI (`.github/workflows/ci.yml`) runs the typecheck, lint, both suites and a web build on pull requests and on main. Run them yourself before committing.

## Architecture rules

```
command / event handler → service → repository → Drizzle
lib/    long-lived components (checkers, scheduler, webhook server, honeypot), wired in bootstrap/
utils/  stateless helpers; never import services or lib
```

- Commands and events never import repositories. Services don't import discord.js. Repositories hold queries only.
- Existing exceptions, not precedent: `logging.service` and `moderation.service` import discord.js; `youtube-checker` uses its repository directly; `SuggestionService` and `VerificationService` read `GuildRepository`, bypassing the settings cache.
- `BotContext` is built by hand in `bootstrap/services.ts`. `ctx.scheduler` and `ctx.honeypotWarning` are undefined until `clientReady`, so optional-chain them in events.
- **The loader defers every command before `execute()`**, so use `interaction.editReply()`. Only `skipDefer` commands (`latex`, `mod`, `poll`, `roll`) use `interaction.reply()`. Set `ephemeral: true` on commands that show private information.
- Commands register globally on every start. Modals and buttons route by the command name in front of their `customId`'s first colon. Message menu commands (`openMenu`), modals and buttons are never deferred by the loader. Select menus, autocomplete and user menus are not routed.
- Event handlers receive `ctx` as the last argument.
- Services throw `AppError` with an `ErrorCode`; commands turn it into an embed with `replyAppErrorOrFail`. Anything else goes to the loader, which logs it and sends a generic reply.
- **One bot process only.** Settings, XP, cron jobs and honeypot state live in memory. An unhandled rejection saves XP and exits the process, so catch errors in timers, webhook handlers and loops over servers.

## Data

- No foreign keys. `discord_id` and `guild_id` are the logical keys, so upsert users and guilds.
- Push new columns **before** shipping code that reads them: `select().from(guilds)` names every column.
- Every change to `schema.ts` needs a migration, made with `pnpm --filter @dragonbot/db db:generate --name <change>` (no database needed). A test fails without it. Never edit a committed one.
- Only the bot writes `honeypot_warning_channel_id`, `honeypot_warning_message_id`, `last_birthday_check_date`, `last_deadlines_check_date` and `last_events_post_date`; it also turns `is_ban_sync_enabled` off when it leaves a server.
- `sync_flags` is unused. Don't drop it without approval.
- XP is written every 4 hours to save Neon compute time, not per message.

## Permissions and security

- The owner, Administrator and Manage Server have full access. `guild_admins` adds scopes on top, and `*` means all of them. Scopes are in `packages/db/src/permissions.ts`.
- **A new settings field needs an entry in `FIELD_SCOPE_MAP`.** A field missing from the map needs full access, and a test fails.
- Honeypot fields need full access, because they decide who is kicked or banned.
- Every API route authenticates with `getAuthenticatedUser`, then checks the server (use `lib/route-guard.ts`). The one approved public route is `/api/leaderboard/[guildId]`.
- Validate all input with zod. A malformed server ID or UUID gets 404, a bad body gets 400. Clients get generic errors only.
- Add every new sensitive column to the denylists in `apps/web/src/lib/safe-rows.ts`.
- Fetch a channel named in settings with `fetchGuildTextChannel`, never `client.channels.fetch`, which can return another server's channel.
- Check permissions in the command handler, not only through Discord's command defaults.
- Tokens, codes and login links go only in ephemeral replies. Never log tokens, codes, JWTs or email addresses.
- Verification accepts `drexel.edu` and `dragons.drexel.edu` only. No wildcards.
- Drizzle's query builder only. The `excluded.*` fragments in `xp.repository.ts` and `apps/web/src/lib/leaderboard.ts` are the exceptions.

## Dashboard

- Import `@dragonbot/db/<subpath>` in the web app, never the package root, which loads the bot's database client.
- A new settings feature is a panel in `components/settings/panels/`, added to `SETTINGS_PANELS`. What a save sends is decided by `lib/settings-patch.ts`.
- Error bodies differ per route on purpose, and so do the two cron formatters. Don't merge them.
- `apps/web/tests/**/__snapshots__` hold what the pages, their loads, the cron texts and the settings save give today. A changed snapshot is a behaviour change: update one only for a change you meant, and say so in the commit.

## Style

- Relative imports in the bot end in `.js`. File names are kebab-case. One default export per command and event file.
- Explicit types on parameters and return values. No `any`, `var` or `require` (except the dev fallback in `env.ts`).
- Early returns over nesting.
- pino only in the bot. `config.ts`, the startup catch in `index.ts` and the query loggers in `packages/db` use `console` on purpose.
- Embed colours come from `utils/embeds.ts`.

## Adding a feature

1. Schema in `packages/db/src/schema.ts` and its migration; ask the maintainer to push it first.
2. Repository, service, then `types/context.ts` and `bootstrap/services.ts`.
3. Command or event file (found automatically on restart). A new event may need an intent in `client.ts`.
4. Add the command by hand to `commands/help.ts` and the README table.
5. A new setting also needs `guildSettingsUpdateSchema`, `FIELD_SCOPE_MAP`, `buildSettingsPatch` and a panel. `GuildSettings` in `lib/guild-settings.ts` follows the schema.
6. Dashboard changes made by an API route must call `notifyBotReload`.

**Done means:** `pnpm typecheck`, `pnpm lint` and `pnpm test` pass, new behaviour has tests, and the docs that describe it are updated.

## Read before you touch

| Working on | Read |
|---|---|
| Honeypot, bans, kicks, message deletion | [docs/honeypot.md](docs/honeypot.md) |
| Scopes, routes, sessions, command permissions | [docs/permissions-and-auth.md](docs/permissions-and-auth.md) |
| Startup, timers, caches, XP, webhook, tables | [docs/architecture.md](docs/architecture.md) |
| YouTube, birthdays, deadlines, campus events, schedules, polls, verification, intro gate, logs | [docs/features.md](docs/features.md) |
| Dashboard pages, components, UI | [docs/dashboard.md](docs/dashboard.md) |
| Deploys, env vars, schema pushes | [docs/deployment.md](docs/deployment.md) |
| Tests | [docs/testing.md](docs/testing.md) |
