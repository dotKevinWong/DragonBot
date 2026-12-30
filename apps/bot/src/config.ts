import { z } from "zod";

/** Blank (`NAME=`) means unset, so an optional variable's default applies. */
function blankAsUnset<T extends z.ZodTypeAny>(schema: T): z.ZodEffects<T, z.output<T>, unknown> {
  return z.preprocess((value) => (value === "" ? undefined : value), schema);
}

const envSchema = z.object({
  DISCORD_API_TOKEN: z.string().min(1, "DISCORD_API_TOKEN is required"),
  BOT_CLIENT_ID: z.string().min(1, "BOT_CLIENT_ID is required"),
  DATABASE_URL: z.string().url("DATABASE_URL must be a valid URL"),
  RESEND_API_KEY: z.string().min(1, "RESEND_API_KEY is required"),
  RESEND_FROM_EMAIL: z.string().email("RESEND_FROM_EMAIL must be a valid email"),
  OPENAI_API_KEY: z.string().min(1, "OPENAI_API_KEY is required"),
  OPENAI_MODEL: blankAsUnset(z.string().default("gpt-5-mini")),
  WEBAPP_URL: z.string().url("WEBAPP_URL must be a valid URL"),
  BOT_WEBHOOK_SECRET: blankAsUnset(z.string().min(16, "BOT_WEBHOOK_SECRET must be at least 16 characters").optional()),
  BOT_WEBHOOK_PORT: blankAsUnset(z.coerce.number().int().min(1).max(65535).default(3001)),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(): AppConfig {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    console.error(`Invalid environment variables:\n${formatted}`);
    process.exit(1);
  }
  return result.data;
}
