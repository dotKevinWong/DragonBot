import { NextResponse } from "next/server";
import { requireGuildAccess, FEATURE_ROUTE_BODIES, invalidDataResponse, parseJsonBody } from "@/lib/route-guard";
import { eq, asc } from "drizzle-orm";
import { scheduledMessages } from "@dragonbot/db/schema";
import { db } from "@/lib/db";
import { z } from "zod";
import { notifyBotReload } from "@/lib/bot-webhook";
import { cronExpressionSchema, embedColorSchema, timezoneSchema, DISCORD_SNOWFLAKE_RE, MESSAGE_TOO_LONG } from "@/lib/validators";
import { EMBED_MESSAGE_MAX, scheduleMessageMax } from "@/lib/text-limits";

const createSchema = z
  .object({
    channelId: z.string().regex(DISCORD_SNOWFLAKE_RE, "Invalid channel ID"),
    message: z.string().trim().max(EMBED_MESSAGE_MAX).min(1),
    cronExpression: cronExpressionSchema,
    timezone: timezoneSchema.optional().default("America/New_York"),
    isEmbed: z.boolean().optional().default(false),
    embedColor: embedColorSchema,
    embedTitle: z.string().trim().max(256).nullable().optional(),
  })
  .refine((data) => data.message.length <= scheduleMessageMax(data.isEmbed), MESSAGE_TOO_LONG);

export async function GET(
  request: Request,
  { params }: { params: Promise<{ guildId: string }> },
) {
  const access = await requireGuildAccess(request, params, { bodies: FEATURE_ROUTE_BODIES });
  if (!access.ok) return access.response;
  const { guildId } = access.params;

  const rows = await db
    .select()
    .from(scheduledMessages)
    .where(eq(scheduledMessages.guildId, guildId))
    .orderBy(asc(scheduledMessages.createdAt));

  return NextResponse.json(rows);
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ guildId: string }> },
) {
  const access = await requireGuildAccess(request, params, { bodies: FEATURE_ROUTE_BODIES, scope: "schedules" });
  if (!access.ok) return access.response;
  const { discordId, params: { guildId } } = access;

  const parsed = await parseJsonBody(request, createSchema);
  if (!parsed.success) {
    return invalidDataResponse(parsed.error.issues, { withCode: false });
  }

  const rows = await db
    .insert(scheduledMessages)
    .values({
      guildId,
      createdBy: discordId,
      ...parsed.data,
    })
    .returning();

  notifyBotReload(guildId);
  return NextResponse.json(rows[0], { status: 201 });
}
