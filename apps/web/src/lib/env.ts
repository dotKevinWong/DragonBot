import { DISCORD_SNOWFLAKE_RE } from "@dragonbot/db/contracts";
import { z } from "zod";

/** An optional variable, where blank (`NAME=`) means unset. */
function optional<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess((value) => (value === "" ? undefined : value), schema.optional());
}

/** The bot's owners: Discord IDs separated by commas. A malformed list counts as unset, so it gives nobody access and breaks nothing else. */
const ownerIds = optional(
  z.string()
    .transform((list) => list.split(",").map((id) => id.trim()).filter(Boolean))
    .pipe(z.array(z.string().regex(DISCORD_SNOWFLAKE_RE))),
).catch(() => {
  console.error("BOT_OWNER_IDS is ignored: it must be Discord IDs separated by commas");
  return undefined;
});

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  DISCORD_API_TOKEN: z.string().min(1),
  BOT_WEBHOOK_URL: optional(z.string().url()),
  BOT_WEBHOOK_SECRET: optional(z.string().min(16)),
  BOT_OWNER_IDS: ownerIds,
});

type Env = z.infer<typeof envSchema>;

let _env: Env | null = null;

function getEnv(): Env {
  if (_env) return _env;

  // In dev, load from monorepo root .env file
  if (process.env.NODE_ENV !== "production") {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const dotenv = require("dotenv");
      dotenv.config({ path: "../../.env" });
    } catch {
      // dotenv not available, env vars should be set externally
    }
  }

  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    throw new Error(`Invalid environment variables: ${result.error.message}`);
  }
  _env = result.data;
  return _env;
}

export const env = new Proxy({} as Env, {
  get(_, prop: string) {
    return getEnv()[prop as keyof Env];
  },
});
