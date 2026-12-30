CREATE TABLE "auth_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"discord_id" varchar(20) NOT NULL,
	"token" varchar(64) NOT NULL,
	"command_interaction_id" text,
	"used" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "auth_tokens_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "discord_user_cache" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"discord_id" varchar(20) NOT NULL,
	"username" text NOT NULL,
	"display_name" text NOT NULL,
	"avatar_url" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discord_user_cache_discord_id_unique" UNIQUE("discord_id")
);
--> statement-breakpoint
CREATE TABLE "guild_admins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" varchar(20) NOT NULL,
	"discord_id" varchar(20) NOT NULL,
	"permissions" text[] DEFAULT '{}' NOT NULL,
	"added_by" varchar(20) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guild_admins_guild_id_discord_id_unique" UNIQUE("guild_id","discord_id")
);
--> statement-breakpoint
CREATE TABLE "guilds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" varchar(20) NOT NULL,
	"guild_name" text,
	"verification_role_id" varchar(20),
	"is_verification_sync_enabled" boolean DEFAULT true NOT NULL,
	"is_ban_sync_enabled" boolean DEFAULT false NOT NULL,
	"welcome_channel_id" varchar(20),
	"welcome_message" text,
	"is_welcome_enabled" boolean DEFAULT false NOT NULL,
	"dm_welcome_message" text,
	"is_dm_welcome_enabled" boolean DEFAULT false NOT NULL,
	"log_channel_id" varchar(20),
	"is_logging_enabled" boolean DEFAULT false NOT NULL,
	"log_events" text[] DEFAULT '{}' NOT NULL,
	"intro_channel_id" varchar(20),
	"intro_role_id" varchar(20),
	"is_intro_gate_enabled" boolean DEFAULT false NOT NULL,
	"intro_min_chars" integer DEFAULT 24 NOT NULL,
	"intro_min_words" integer DEFAULT 5 NOT NULL,
	"intro_min_substantive_words" integer DEFAULT 3 NOT NULL,
	"intro_unique_word_ratio" integer DEFAULT 50 NOT NULL,
	"intro_max_repeated_char_pct" integer DEFAULT 50 NOT NULL,
	"mod_notes_channel_id" varchar(20),
	"is_honeypot_enabled" boolean DEFAULT false NOT NULL,
	"honeypot_channel_id" varchar(20),
	"honeypot_action" text DEFAULT 'kick' NOT NULL,
	"honeypot_warning_channel_id" varchar(20),
	"honeypot_warning_message_id" varchar(20),
	"is_repeat_spam_enabled" boolean DEFAULT false NOT NULL,
	"repeat_spam_channel_count" integer DEFAULT 3 NOT NULL,
	"repeat_spam_match_mode" text DEFAULT 'ignore_case' NOT NULL,
	"is_suggestions_enabled" boolean DEFAULT true NOT NULL,
	"is_ask_enabled" boolean DEFAULT true NOT NULL,
	"ask_system_prompt" text,
	"offtopic_images" text[] DEFAULT '{}' NOT NULL,
	"offtopic_message" text,
	"is_birthday_enabled" boolean DEFAULT false NOT NULL,
	"birthday_channel_id" varchar(20),
	"birthday_role_id" varchar(20),
	"birthday_message" text,
	"birthday_timezone" text DEFAULT 'America/New_York' NOT NULL,
	"last_birthday_check_date" text,
	"is_youtube_enabled" boolean DEFAULT false NOT NULL,
	"is_xp_enabled" boolean DEFAULT false NOT NULL,
	"xp_min" integer DEFAULT 15 NOT NULL,
	"xp_max" integer DEFAULT 25 NOT NULL,
	"xp_cooldown_seconds" integer DEFAULT 60 NOT NULL,
	"xp_levelup_channel_id" varchar(20),
	"xp_excluded_channel_ids" text[] DEFAULT '{}' NOT NULL,
	"xp_excluded_role_ids" text[] DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guilds_guild_id_unique" UNIQUE("guild_id")
);
--> statement-breakpoint
CREATE TABLE "scheduled_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" varchar(20) NOT NULL,
	"channel_id" varchar(20) NOT NULL,
	"message" text NOT NULL,
	"cron_expression" text NOT NULL,
	"timezone" text DEFAULT 'America/New_York' NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"is_embed" boolean DEFAULT false NOT NULL,
	"embed_color" varchar(7),
	"embed_title" text,
	"last_run_at" timestamp with time zone,
	"next_run_at" timestamp with time zone,
	"created_by" varchar(20) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "suggestions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" varchar(20) NOT NULL,
	"discord_id" varchar(20) NOT NULL,
	"discord_username" text NOT NULL,
	"suggestion" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_flags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"dirty" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sync_flags_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "user_xp" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" varchar(20) NOT NULL,
	"discord_id" varchar(20) NOT NULL,
	"total_xp" integer DEFAULT 0 NOT NULL,
	"level" integer DEFAULT 0 NOT NULL,
	"message_count" integer DEFAULT 0 NOT NULL,
	"xp_message_count" integer DEFAULT 0 NOT NULL,
	"last_message_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_xp_guild_id_discord_id_unique" UNIQUE("guild_id","discord_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"discord_id" varchar(20) NOT NULL,
	"email" text,
	"is_verified" boolean DEFAULT false NOT NULL,
	"verified_at" timestamp with time zone,
	"is_banned" boolean DEFAULT false NOT NULL,
	"ban_guild_id" varchar(20),
	"banned_at" timestamp with time zone,
	"is_profile_disabled" boolean DEFAULT false NOT NULL,
	"jwt_invalid_before" timestamp with time zone,
	"name" text,
	"pronouns" text,
	"major" text,
	"college" text,
	"year" text,
	"plan" text,
	"description" text,
	"coop1" text,
	"coop2" text,
	"coop3" text,
	"clubs" text[],
	"birth_month" integer,
	"birth_day" integer,
	"birth_year" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_discord_id_unique" UNIQUE("discord_id")
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"discord_id" varchar(20) NOT NULL,
	"guild_id" varchar(20) NOT NULL,
	"email" text NOT NULL,
	"code" varchar(6) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "xp_archives" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" varchar(20) NOT NULL,
	"archived_by" varchar(20) NOT NULL,
	"reason" text,
	"data" jsonb NOT NULL,
	"user_count" integer NOT NULL,
	"total_xp_sum" integer NOT NULL,
	"restored_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "youtube_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" varchar(20) NOT NULL,
	"youtube_channel_id" varchar(100) NOT NULL,
	"youtube_channel_name" varchar(200),
	"notify_channel_id" varchar(20) NOT NULL,
	"custom_message" text,
	"last_video_id" text,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "youtube_subs_guild_channel_unique" UNIQUE("guild_id","youtube_channel_id")
);
--> statement-breakpoint
CREATE INDEX "auth_tokens_token_idx" ON "auth_tokens" USING btree ("token");--> statement-breakpoint
CREATE INDEX "auth_tokens_expires_idx" ON "auth_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "guild_admins_discord_idx" ON "guild_admins" USING btree ("discord_id");--> statement-breakpoint
CREATE INDEX "scheduled_messages_guild_idx" ON "scheduled_messages" USING btree ("guild_id");--> statement-breakpoint
CREATE INDEX "suggestions_guild_idx" ON "suggestions" USING btree ("guild_id");--> statement-breakpoint
CREATE INDEX "suggestions_guild_created_idx" ON "suggestions" USING btree ("guild_id","created_at");--> statement-breakpoint
CREATE INDEX "user_xp_leaderboard_idx" ON "user_xp" USING btree ("guild_id","total_xp");--> statement-breakpoint
CREATE INDEX "verif_discord_guild_idx" ON "verifications" USING btree ("discord_id","guild_id");--> statement-breakpoint
CREATE INDEX "verif_expires_idx" ON "verifications" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "xp_archives_guild_idx" ON "xp_archives" USING btree ("guild_id");--> statement-breakpoint
CREATE INDEX "youtube_subs_guild_idx" ON "youtube_subscriptions" USING btree ("guild_id");