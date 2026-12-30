// The first loads of the dashboard's single-request pages: the server list, the profile, a server's
// suggestions and a page of its leaderboard. Each takes the page's state setters and returns nothing
// (call it from an effect), except the leaderboards', which return their cancel function. On a 401
// every one redirects to "/" and sets no data, but for the public leaderboard, which needs no session.
// Pinned by tests/lib/feature-pages.test.ts. No React import.
import { leaderboardPageQuery, splitLeaderboardPage } from "@/components/leaderboard-pager";
import { getSameOrigin, redirectIfUnauthorized } from "@/lib/client-fetch";
import type { VerificationStats } from "@/lib/verification-stats";
import type { LeaderboardEntry, PublicLeaderboardEntry } from "@/lib/leaderboard";

/** The servers in the dashboard's rail. Any failure leaves the list as it is and says so. */
export function loadGuildList<T>({ setGuilds, setGuildsFailed, setLoadingGuilds }: {
  setGuilds: (guilds: T[]) => void;
  setGuildsFailed: (failed: boolean) => void;
  setLoadingGuilds: (loading: boolean) => void;
}): void {
  getSameOrigin("/api/guilds")
    .then(async (res) => {
      if (redirectIfUnauthorized(res)) return;
      if (res.ok) setGuilds(await res.json());
      setGuildsFailed(!res.ok);
      setLoadingGuilds(false);
    })
    .catch(() => { setGuildsFailed(true); setLoadingGuilds(false); });
}

/** The signed-in user's profile, as both the edited and the saved copy. A failure sets neither. */
export function loadProfile<T>({ setProfile, setSavedProfile, setLoading }: {
  setProfile: (profile: T) => void;
  setSavedProfile: (profile: T) => void;
  setLoading: (loading: boolean) => void;
}): void {
  getSameOrigin("/api/profile")
    .then(async (res) => {
      if (redirectIfUnauthorized(res)) return;
      const data = res.ok ? await res.json() : null;
      if (data) { setProfile(data); setSavedProfile(data); }
      setLoading(false);
    })
    .catch(() => setLoading(false));
}

/** A server's suggestions. */
export function loadSuggestions<T>({ guildId, setSuggestions, setError, setLoading }: {
  guildId: string;
  setSuggestions: (suggestions: T[]) => void;
  setError: (error: string) => void;
  setLoading: (loading: boolean) => void;
}): void {
  getSameOrigin(`/api/server/${guildId}/suggestions`)
    .then(async (res) => {
      if (redirectIfUnauthorized(res)) return;
      if (res.status === 403) { setError("No permission."); setLoading(false); return; }
      if (!res.ok) { setError("Failed to load."); setLoading(false); return; }
      setSuggestions(await res.json());
      setLoading(false);
    })
    .catch(() => { setError("Failed to load."); setLoading(false); });
}

/** The bot owner's verification statistics. For anyone else the route answers 404. */
export function loadVerificationStats({ setStats, setIsMissing, setError }: {
  setStats: (stats: VerificationStats) => void;
  setIsMissing: (isMissing: boolean) => void;
  setError: (error: string) => void;
}): void {
  getSameOrigin("/api/admin/verifications")
    .then(async (res) => {
      if (redirectIfUnauthorized(res)) return;
      if (res.status === 404) { setIsMissing(true); return; }
      if (!res.ok) { setError("Failed to load."); return; }
      setStats(await res.json());
    })
    .catch(() => setError("Failed to load."));
}

/** Which page of a server's leaderboard to load, from 0, and the setters of the page that shows it. */
export interface LeaderboardLoad<T> {
  guildId: string;
  page: number;
  setEntries: (entries: T[]) => void;
  setHasMore: (hasMore: boolean) => void;
  setError: (error: string) => void;
  setLoading: (loading: boolean) => void;
  setPageLoading: (loading: boolean) => void;
}

const LEADERBOARD_FAILED = "Failed to load leaderboard.";

/**
 * Loads one page of a leaderboard. Returns a function that cancels it: nothing is set once it has been
 * called, so a slow answer can't replace a newer page. `refusal` gives the error for a failed answer, or
 * null when it has dealt with it. `read` takes the rows out of the body.
 */
function loadLeaderboard<T>(
  { page, setEntries, setHasMore, setError, setLoading, setPageLoading }: LeaderboardLoad<T>,
  url: string,
  refusal: (res: Response) => string | null,
  read: (body: unknown) => T[],
): () => void {
  let cancelled = false;
  const fail = (error: string) => { setError(error); setLoading(false); };
  setPageLoading(true);
  getSameOrigin(`${url}?${leaderboardPageQuery(page)}`)
    .then(async (res) => {
      if (cancelled) return;
      if (!res.ok) {
        const error = refusal(res);
        if (error !== null) fail(error);
        return;
      }
      const body: unknown = await res.json();
      if (cancelled) return;
      const { rows, hasMore } = splitLeaderboardPage(read(body));
      setEntries(rows);
      setHasMore(hasMore);
      setLoading(false);
      setPageLoading(false);
    })
    .catch(() => { if (!cancelled) fail(LEADERBOARD_FAILED); });
  return () => { cancelled = true; };
}

/** One page of a server's leaderboard, for its members. */
export function loadServerLeaderboard(load: LeaderboardLoad<LeaderboardEntry>): () => void {
  return loadLeaderboard(
    load,
    `/api/server/${load.guildId}/leaderboard`,
    (res) => {
      if (redirectIfUnauthorized(res)) return null;
      return res.status === 403 ? "You don't have permission to view this server." : LEADERBOARD_FAILED;
    },
    (body) => body as LeaderboardEntry[],
  );
}

/** One page of a server's public leaderboard, which comes with the server's name. */
export function loadPublicLeaderboard({ setGuildName, ...load }: LeaderboardLoad<PublicLeaderboardEntry> & { setGuildName: (name: string | null) => void }): () => void {
  return loadLeaderboard(
    load,
    `/api/leaderboard/${load.guildId}`,
    (res) => (res.status === 404 ? "There is no leaderboard here. The link may be wrong, XP may be off in this server, or its leaderboard isn't public." : LEADERBOARD_FAILED),
    (body) => {
      const { guildName, entries } = body as { guildName: string | null; entries: PublicLeaderboardEntry[] };
      setGuildName(guildName);
      return entries;
    },
  );
}
