# DragonBot v3

🐉 A multi-guild Discord bot built for Drexel University communities, featuring email verification, moderation tools, user profiles, AI Q&A, XP/leveling, polls, suggestions, YouTube notifications, scheduled messages, birthday tracking, and a web dashboard.

## 🎯 Features

- ✅ **Email Verification** — Verify Drexel students with `@drexel.edu` emails, synced across servers
- 👨‍⚖️ **Ban Syncing** — Bans are shared between the servers that have ban sync enabled
- 🍯 **Honeypot Channel** — Spam accounts that post in a trap channel are kicked or banned automatically, with their recent messages cleaned up
- 😎 **User Profiles** — Students can share their name, major, college, year, co-ops, and more
- 🤖 **AI Ask** — `/ask` command powered by OpenAI for answering questions
- 📋 **Suggestions** — Community feature requests with status tracking and web dashboard management
- 🚩 **Reports** — Members report a message privately to the server's moderators, who claim and close reports with buttons
- 📊 **Polls** — Reaction-based polls with up to 20 options and custom emoji support
- 🏆 **XP / Leveling** — MEE6-style XP system with in-memory caching, leaderboards, and archive/restore
- 📺 **YouTube Notifications** — RSS-based upload alerts for subscribed YouTube channels (no API key needed)
- 🎂 **Birthday Tracking** — Set birthdays with automated announcements per server
- 📅 **Academic Deadlines** — `/deadlines` and optional reminders from Drexel's academic calendar
- 🎪 **Campus Events** — `/events` and an optional weekly post from DragonLink
- 🔐 **Guild Managers** — Granular permission system for delegating server management
- 📝 **Audit Logging** — Discord-style log embeds for joins, leaves, bans, message edits/deletes, role changes, voice activity
- 🚪 **Introduction Gate** — Require new members to write a proper intro before accessing the server
- 👋 **Welcome Messages** — Customizable channel and DM welcome messages with placeholders
- ⏰ **Scheduled Messages** — Automated recurring messages with cron scheduling
- 🌐 **Web Dashboard** — Manage server settings, profiles, schedules, suggestions, and YouTube subscriptions from a browser
- 📣 **Mod Tools** — Announcements and reactions via bot commands
- 🎲 **Fun Commands** — Dice rolls, LaTeX rendering, and more

## 🤓 Tech Stack

| Component | Technology |
|---|---|
| **Monorepo** | Turborepo + pnpm workspaces |
| **Language** | TypeScript (ESM, strict mode) |
| **Bot** | discord.js 14 |
| **Database** | Neon (PostgreSQL) + Drizzle ORM |
| **Email** | Resend |
| **AI** | OpenAI SDK |
| **Web** | Next.js 16 (App Router) + Tailwind CSS v4 |
| **Auth** | Bot-generated token → JWT exchange |
| **Logging** | pino (structured JSON) |
| **Validation** | zod |
| **Scheduling** | node-cron |

## 📁 Project Structure

```
apps/bot/          — Discord bot (discord.js)
apps/web/          — Next.js web dashboard
packages/db/       — Shared Drizzle schema + database client
bench/             — Performance benchmarks
docs/              — Architecture, features, permissions, tests and deployment
```

## 😎 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) 24
- [pnpm](https://pnpm.io/) 10+
- A [Discord application](https://discord.com/developers/applications) with bot token
- A [Neon](https://neon.tech/) PostgreSQL database
- A [Resend](https://resend.com/) API key
- An [OpenAI](https://platform.openai.com/) API key

### Setup

1. **Clone the repo**
   ```bash
   git clone https://github.com/dotKevinWong/DragonBot.git
   cd DragonBot
   ```

2. **Install dependencies**
   ```bash
   pnpm install
   ```

3. **Create `.env`** in the project root:
   ```env
   DISCORD_API_TOKEN=
   BOT_CLIENT_ID=
   DATABASE_URL=
   RESEND_API_KEY=
   RESEND_FROM_EMAIL=
   OPENAI_API_KEY=
   OPENAI_MODEL=gpt-5-mini
   WEBAPP_URL=http://localhost:3000
   JWT_SECRET=          # Generate with: openssl rand -hex 32

   # Optional: dashboard changes reach the bot at once instead of within 4 hours.
   # BOT_WEBHOOK_SECRET=  # 16+ characters, the same for the bot and the web. Generate with: openssl rand -hex 32
   # BOT_WEBHOOK_URL=     # The bot's address without a path, e.g. https://myapp.up.railway.app
   # BOT_WEBHOOK_PORT=    # Port the bot listens on. Default 3001
   ```
   Use your own Discord application and database for development, never production credentials.

4. **Set up the Discord application** in the [developer portal](https://discord.com/developers/applications): turn on the **Server Members** and **Message Content** privileged intents, then invite the bot to a test server with the scopes `bot` and `applications.commands` and these permissions: View Channels, Send Messages, Embed Links, Read Message History, Add Reactions, Manage Roles, Manage Messages, Pin Messages, Ban Members and View Audit Log. Its own role must be above the roles it gives. The [honeypot page](docs/honeypot.md#behaviour) says which of them that feature needs.

5. **Push the database schema**
   ```bash
   pnpm --filter @dragonbot/db db:push
   ```

6. **Start development**
   ```bash
   pnpm dev
   ```
   This runs both the bot and web dashboard concurrently.

### Commands

```bash
pnpm dev                                  # Run bot + web concurrently
pnpm --filter bot dev                     # Bot only
pnpm --filter web dev                     # Web only (http://localhost:3000)
pnpm --filter @dragonbot/db db:push       # Push schema to database
pnpm --filter @dragonbot/db db:generate   # Write a migration after changing the schema
pnpm build                                # Build all packages
pnpm typecheck                            # TypeScript check across workspace
pnpm lint                                 # ESLint
pnpm test                                 # Run tests
```

## 🚀 Deployment

| Service | Platform |
|---|---|
| **Bot** | [Railway](https://railway.com/) — long-running process with WebSocket |
| **Web** | [Vercel](https://vercel.com/) — serverless Next.js |
| **Database** | [Neon](https://neon.tech/) — serverless PostgreSQL |

See the deployment configs: `railway.json` and `apps/web/vercel.json`. Environment variables and release order are in [docs/deployment.md](docs/deployment.md).

## 🤖 Bot Commands

| Command | Description |
|---|---|
| `/verify email` | Start email verification |
| `/verify code` | Confirm verification code |
| `/verify sync` | Get the verified role in the current server |
| `/whois @user` | View a server member's profile |
| `/ask` | Ask the AI a question |
| `/suggest` | Submit a feature suggestion |
| `/suggestions` | See your latest suggestions in the server and what happened to them |
| `Report to moderators` | Right-click a message, then Apps, to report it privately to the server's moderators |
| `/poll` | Create a reaction-based poll (up to 20 options) |
| `/rank [@user]` | View your XP rank |
| `/leaderboard` | View XP leaderboard |
| `/birthday set/remove/view` | Manage your birthday |
| `/next-birthdays` | View upcoming server birthdays |
| `/deadlines [category]` | View the next dates in Drexel's academic calendar |
| `/events` | View the next campus events on DragonLink |
| `/admin` | View settings, manage server managers, reload the bot's copy of the settings |
| `/schedule` | List and test scheduled messages (create and edit them in the dashboard) |
| `/xp-admin` | XP system management (status, flush, reset, reset-all, restore, archives) |
| `/offtopic` | Random off-topic image/message |
| `/mod talk` | Send an announcement |
| `/mod react` | React to a message |
| `/membercount` | Server member statistics |
| `/roll` | Roll a d20 |
| `/latex` | Render LaTeX to image |
| `/login` | Get a web dashboard link |
| `/help` | List all commands |

## 👨‍💻 Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines, [AGENTS.md](AGENTS.md) for the rules every change follows, and [docs/](docs/) for how things work.

## 🛡️ Security

See [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## 📝 License

DragonBot is licensed under the MIT License. See [LICENSE](LICENSE.md) for details.

## 👨‍⚖️ Legal

This project is not affiliated with Drexel University. DragonBot is not an official Drexel University product and is not endorsed by Drexel University.
