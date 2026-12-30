import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { guilds } from "@dragonbot/db/schema";
import { db } from "@/lib/db";
import { getLeaderboardRows, toPublicEntry, withNames } from "@/lib/leaderboard";
import { DISCORD_SNOWFLAKE_RE, parseLeaderboardPage } from "@/lib/validators";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ guildId: string }> },
) {
  const { guildId } = await params;

  if (!DISCORD_SNOWFLAKE_RE.test(guildId)) {
    return NextResponse.json({ error: "Guild not found" }, { status: 404 });
  }

  const page = parseLeaderboardPage(request.url);
  if (!page) {
    return NextResponse.json({ error: "Invalid data" }, { status: 400 });
  }

  const [[guild], rows] = await Promise.all([
    db
      .select({ guildName: guilds.guildName, isXpEnabled: guilds.isXpEnabled, isLeaderboardPublic: guilds.isLeaderboardPublic })
      .from(guilds)
      .where(eq(guilds.guildId, guildId))
      .limit(1),
    getLeaderboardRows(guildId, page),
  ]);

  // With XP off there is no leaderboard to show, as in Discord, and a private one gets the same answer. The names are looked up only past this check.
  if (!guild?.isXpEnabled || !guild.isLeaderboardPublic) {
    return NextResponse.json({ error: "Guild not found" }, { status: 404 });
  }

  return NextResponse.json({
    guildName: guild.guildName,
    entries: (await withNames(rows)).map(toPublicEntry),
  });
}
