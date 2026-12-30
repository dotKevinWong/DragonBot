import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { isBotOwner } from "@/lib/bot-owner";
import { getVerificationStats } from "@/lib/verification-stats";

const NO_STORE = { "Cache-Control": "no-store" };

/** Which Drexel addresses were used by more than one Discord account. For the bot's owner only: server roles give no access. */
export async function GET(request: Request) {
  const discordId = await getAuthenticatedUser(request);
  if (!discordId) {
    return NextResponse.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, { status: 401, headers: NO_STORE });
  }
  if (!isBotOwner(discordId)) {
    return NextResponse.json({ error: "Not found", code: "NOT_FOUND" }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json(await getVerificationStats(), { headers: NO_STORE });
}
