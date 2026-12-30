import { NextResponse } from "next/server";
import { requireGuildAccess, FEATURE_ROUTE_BODIES, invalidDataResponse, parseJsonBody } from "@/lib/route-guard";
import { eq, and, ne } from "drizzle-orm";
import { suggestions } from "@dragonbot/db/schema";
import { SUGGESTION_STATUSES, type SuggestionStatus } from "@dragonbot/db/contracts";
import { notifySuggestionStatus } from "@/lib/bot-webhook";
import { db } from "@/lib/db";
import { z } from "zod";

const updateSchema = z.object({
  status: z.enum(SUGGESTION_STATUSES),
});

/** Stores the status, tells the bot if that changed anything, and answers with the suggestion. */
async function setStatus(guildId: string, suggestionId: string, status: SuggestionStatus): Promise<NextResponse> {
  const thisSuggestion = and(eq(suggestions.id, suggestionId), eq(suggestions.guildId, guildId));
  // One statement compares and writes, so of two equal changes at the same time only one finds a different status
  const [changed] = await db
    .update(suggestions)
    .set({ status })
    .where(and(thisSuggestion, ne(suggestions.status, status)))
    .returning();
  if (changed) {
    notifySuggestionStatus(guildId, suggestionId);
    return NextResponse.json(changed);
  }

  const [unchanged] = await db.select().from(suggestions).where(thisSuggestion);
  return unchanged ? NextResponse.json(unchanged) : NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ guildId: string; suggestionId: string }> },
) {
  const access = await requireGuildAccess(request, params, { bodies: FEATURE_ROUTE_BODIES, uuidParams: ["suggestionId"], scope: "suggestions" });
  if (!access.ok) return access.response;
  const { guildId, suggestionId } = access.params;

  const parsed = await parseJsonBody(request, updateSchema);
  if (!parsed.success) {
    return invalidDataResponse(parsed.error.issues, { withCode: false });
  }

  return setStatus(guildId, suggestionId, parsed.data.status);
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ guildId: string; suggestionId: string }> },
) {
  const access = await requireGuildAccess(request, params, { bodies: FEATURE_ROUTE_BODIES, uuidParams: ["suggestionId"], scope: "suggestions" });
  if (!access.ok) return access.response;
  const { guildId, suggestionId } = access.params;

  return setStatus(guildId, suggestionId, "archived");
}
