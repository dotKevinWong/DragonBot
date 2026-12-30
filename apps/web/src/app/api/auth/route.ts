import { NextResponse } from "next/server";
import { eq, and, lt, gt } from "drizzle-orm";
import { z } from "zod";
import { authTokens } from "@dragonbot/db/schema";
import { db } from "@/lib/db";
import { signJwt, getAuthenticatedUser, getLogoutSession, endAllSessions, createSessionCookie, clearSessionCookie } from "@/lib/auth";
import { isBotOwner } from "@/lib/bot-owner";
import { getDiscordUser } from "@/lib/discord";
import { logError } from "@/lib/log-error";
import { parseJsonBody } from "@/lib/route-guard";

/** Any other `preview` than true signs in. */
const signInSchema = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/), preview: z.unknown() });

/** A Discord account as the browser shows it; only the ID when Discord doesn't answer. */
async function accountOf(discordId: string) {
  const discordUser = await getDiscordUser(discordId);
  return {
    discord_id: discordId,
    username: discordUser?.username ?? null,
    display_name: discordUser?.displayName ?? null,
    avatar_url: discordUser?.avatarUrl ?? null,
  };
}

/** Signs in with a one-time token from /login. With `preview`, only says whose token it is, and it stays unused. */
export async function POST(request: Request) {
  try {
    const parsed = await parseJsonBody(request, signInSchema);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid token format", code: "VALIDATION_ERROR" }, { status: 400 });
    }
    const { token, preview } = parsed.data;

    const usable = and(
      eq(authTokens.token, token),
      eq(authTokens.used, false),
      gt(authTokens.expiresAt, new Date()),
    );
    const invalidToken = () =>
      NextResponse.json({ error: "Invalid or expired token. Please use /login in Discord to get a new link.", code: "INVALID_TOKEN" }, { status: 401 });

    if (preview === true) {
      const [owner] = await db.select({ discordId: authTokens.discordId }).from(authTokens).where(usable).limit(1);
      return owner ? NextResponse.json(await accountOf(owner.discordId)) : invalidToken();
    }

    // Atomic token exchange — find valid token AND mark as used in one query
    // Prevents race conditions (double-spend) and returns unified error
    const rows = await db
      .update(authTokens)
      .set({ used: true })
      .where(usable)
      .returning();

    const record = rows[0];
    if (!record) {
      return invalidToken();
    }

    // Sign JWT and set as httpOnly cookie
    const jwt = await signJwt(record.discordId);
    const response = NextResponse.json({ discord_id: record.discordId });
    response.headers.set("Set-Cookie", createSessionCookie(jwt));

    // Clean up expired tokens (piggyback on token exchange — no extra requests)
    db.delete(authTokens)
      .where(lt(authTokens.expiresAt, new Date()))
      .then(() => {})
      .catch((err: unknown) => logError("expired sign-in token cleanup", err));

    return response;
  } catch (err) {
    logError("sign-in", err);
    return NextResponse.json({ error: "Internal error", code: "INTERNAL_ERROR" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  // getAuthenticatedUser handles both JWT verification AND revocation check
  const discordId = await getAuthenticatedUser(request);
  if (!discordId) {
    return NextResponse.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, { status: 401 });
  }

  return NextResponse.json({
    ...(await accountOf(discordId)),
    ...(isBotOwner(discordId) && { is_bot_owner: true }), // left out for anyone else
  });
}

/** DELETE /api/auth — log out: clear the session cookie and end the user's sessions on every device */
export async function DELETE(request: Request) {
  const session = await getLogoutSession(request);
  if (!session) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  let response: NextResponse;
  try {
    await endAllSessions(session);
    response = NextResponse.json({ success: true });
  } catch (err) {
    logError("logout", err);
    response = NextResponse.json({ error: "Internal error", code: "INTERNAL_ERROR" }, { status: 500 });
  }
  // This browser is signed out either way
  response.headers.set("Set-Cookie", clearSessionCookie());
  return response;
}
