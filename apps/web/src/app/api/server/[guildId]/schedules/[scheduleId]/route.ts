import { NextResponse } from "next/server";
import { requireGuildAccess, FEATURE_ROUTE_BODIES, invalidDataResponse, parseJsonBody } from "@/lib/route-guard";
import { eq, and } from "drizzle-orm";
import { scheduledMessages } from "@dragonbot/db/schema";
import { db } from "@/lib/db";
import { z } from "zod";
import { notifyBotReload } from "@/lib/bot-webhook";
import { cronExpressionSchema, embedColorSchema, timezoneSchema, DISCORD_SNOWFLAKE_RE, MESSAGE_TOO_LONG } from "@/lib/validators";
import { EMBED_MESSAGE_MAX, PLAIN_MESSAGE_MAX } from "@/lib/text-limits";

const updateSchema = z.object({
  channelId: z.string().regex(DISCORD_SNOWFLAKE_RE, "Invalid channel ID").optional(),
  message: z.string().trim().max(EMBED_MESSAGE_MAX).min(1).optional(),
  cronExpression: cronExpressionSchema.optional(),
  timezone: timezoneSchema.optional(),
  isEnabled: z.boolean().optional(),
  isEmbed: z.boolean().optional(),
  embedColor: embedColorSchema,
  embedTitle: z.string().trim().max(256).nullable().optional(),
});

/** Whether an update leaves a plain message that is too long to send. Reads the row only when the update alone can't tell. */
async function leavesMessageTooLong(
  guildId: string,
  scheduleId: string,
  { message, isEmbed }: z.infer<typeof updateSchema>,
): Promise<boolean> {
  if (isEmbed === true || (message !== undefined && message.length <= PLAIN_MESSAGE_MAX)) return false;
  if (isEmbed === undefined && message === undefined) return false;
  if (isEmbed === false && message !== undefined) return true;

  const [stored] = await db
    .select({ message: scheduledMessages.message, isEmbed: scheduledMessages.isEmbed })
    .from(scheduledMessages)
    .where(and(eq(scheduledMessages.id, scheduleId), eq(scheduledMessages.guildId, guildId)))
    .limit(1);
  // Without a row, the update answers 404
  if (!stored) return false;
  return !(isEmbed ?? stored.isEmbed) && (message ?? stored.message).length > PLAIN_MESSAGE_MAX;
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ guildId: string; scheduleId: string }> },
) {
  const access = await requireGuildAccess(request, params, { bodies: FEATURE_ROUTE_BODIES, uuidParams: ["scheduleId"], scope: "schedules" });
  if (!access.ok) return access.response;
  const { guildId, scheduleId } = access.params;

  const parsed = await parseJsonBody(request, updateSchema);
  if (!parsed.success) {
    return invalidDataResponse(parsed.error.issues, { withCode: false });
  }
  if (await leavesMessageTooLong(guildId, scheduleId, parsed.data)) {
    return invalidDataResponse([{ code: "custom", ...MESSAGE_TOO_LONG }], { withCode: false });
  }

  const rows = await db
    .update(scheduledMessages)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(and(eq(scheduledMessages.id, scheduleId), eq(scheduledMessages.guildId, guildId)))
    .returning();

  if (rows.length === 0) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  notifyBotReload(guildId);
  return NextResponse.json(rows[0]);
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ guildId: string; scheduleId: string }> },
) {
  const access = await requireGuildAccess(request, params, { bodies: FEATURE_ROUTE_BODIES, uuidParams: ["scheduleId"], scope: "schedules" });
  if (!access.ok) return access.response;
  const { guildId, scheduleId } = access.params;

  const rows = await db
    .delete(scheduledMessages)
    .where(and(eq(scheduledMessages.id, scheduleId), eq(scheduledMessages.guildId, guildId)))
    .returning();

  if (rows.length === 0) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  notifyBotReload(guildId);
  return NextResponse.json({ success: true });
}
