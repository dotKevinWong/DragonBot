CREATE TABLE "academic_dates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_url" text NOT NULL,
	"term" text NOT NULL,
	"start_date" varchar(10) NOT NULL,
	"end_date" varchar(10) NOT NULL,
	"part_of_term" text NOT NULL,
	"event" text NOT NULL,
	"category" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" varchar(20) NOT NULL,
	"reporter_id" varchar(20) NOT NULL,
	"reported_user_id" varchar(20) NOT NULL,
	"channel_id" varchar(20) NOT NULL,
	"message_id" varchar(20) NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"handled_by" varchar(20),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reports_message_reporter_unique" UNIQUE("guild_id","message_id","reporter_id")
);
--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "is_reports_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "reports_channel_id" varchar(20);--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "is_deadlines_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "deadlines_channel_id" varchar(20);--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "deadline_categories" text[] DEFAULT '{"registration","term","coop","graduation"}' NOT NULL;--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "last_deadlines_check_date" text;--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "is_events_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "events_channel_id" varchar(20);--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "events_day" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "last_events_post_date" text;--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "is_leaderboard_public" boolean DEFAULT true NOT NULL;--> statement-breakpoint
CREATE INDEX "academic_dates_source_idx" ON "academic_dates" USING btree ("source_url");--> statement-breakpoint
CREATE INDEX "reports_created_idx" ON "reports" USING btree ("created_at");