import { NextResponse } from "next/server";
import { z } from "zod";
import { requireGuildAccess, FEATURE_ROUTE_BODIES, parseJsonBody } from "@/lib/route-guard";
import { YOUTUBE_CHANNEL_ID_RE } from "@dragonbot/db/contracts";

/** The only hosts this route reads, compared exactly. A redirect to another one isn't followed. */
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtu.be"]);
const MAX_REDIRECTS = 5;
/** For a lookup with all its redirects. */
const TIMEOUT_MS = 10_000;
/** The most read of a page. What comes after it is ignored. */
const MAX_PAGE_BYTES = 5 * 1024 * 1024;
const QUERY_MAX = 500;

const resolveSchema = z.object({ query: z.string().trim().min(1).max(QUERY_MAX) });

/**
 * Resolve a YouTube URL, @handle, or channel name to a channel ID + name.
 * No Google API key required — fetches the YouTube page and extracts metadata.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ guildId: string }> },
) {
  const access = await requireGuildAccess(request, params, { bodies: FEATURE_ROUTE_BODIES, scope: "youtube" });
  if (!access.ok) return access.response;

  const parsed = await parseJsonBody(request, resolveSchema);
  if (!parsed.success) {
    return NextResponse.json({ error: `Enter a channel URL, @handle or name of up to ${QUERY_MAX} characters.` }, { status: 400 });
  }

  try {
    const result = await resolveYouTubeChannel(parsed.data.query);
    if (!result) {
      return NextResponse.json({ error: "Could not find a YouTube channel. Try pasting the full channel URL." }, { status: 404 });
    }
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "Failed to resolve YouTube channel" }, { status: 500 });
  }
}

interface ResolvedChannel {
  channelId: string;
  channelName: string;
}

async function resolveYouTubeChannel(query: string): Promise<ResolvedChannel | null> {
  // Already a channel ID (UC + 22 chars)
  if (YOUTUBE_CHANNEL_ID_RE.test(query)) {
    const name = await fetchChannelName(new URL(`https://www.youtube.com/channel/${query}`));
    return { channelId: query, channelName: name ?? query };
  }

  const url = channelUrl(query);
  return url && (await fetchChannelMetadata(url));
}

/** The page to read for a URL (with or without https://), an @handle or a name. Null for a URL that isn't YouTube's. */
function channelUrl(query: string): URL | null {
  if (/^https?:\/\//i.test(query)) return youTubeUrl(query.replace(/^http:/i, "https:"));
  const isBareUrl = YOUTUBE_HOSTS.has(query.split(/[/?#]/, 1)[0]!.toLowerCase());
  if (isBareUrl) return youTubeUrl(`https://${query}`);
  return youTubeUrl(`https://www.youtube.com/${query.startsWith("@") ? "" : "@"}${encodeURIComponent(query)}`);
}

/** The URL if it is plain https on one of YouTube's hosts, with no port or user name; otherwise null. */
function youTubeUrl(address: string, base?: URL): URL | null {
  if (!URL.canParse(address, base)) return null;
  const url = new URL(address, base);
  const isAllowed = url.protocol === "https:" && YOUTUBE_HOSTS.has(url.hostname) && !url.port && !url.username && !url.password;
  return isAllowed ? url : null;
}

/** The page's HTML, up to MAX_PAGE_BYTES, or null when there is none. Each redirect is checked like the first address. */
async function fetchPage(start: URL): Promise<string | null> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url: URL | null = start;
  for (let redirects = 0; url && redirects <= MAX_REDIRECTS; redirects++) {
    const res: Response = await fetch(url.href, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; DragonBot/1.0)",
        "Accept-Language": "en-US,en;q=0.9",
      },
      redirect: "manual",
      signal,
    });
    if (res.ok) return readUpTo(res, MAX_PAGE_BYTES);

    await res.body?.cancel();
    const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    url = location ? youTubeUrl(location, url) : null;
  }
  return null;
}

async function readUpTo(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  // Leaving the loop early cancels the download
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    const wanted = chunk.subarray(0, maxBytes - bytes);
    text += decoder.decode(wanted, { stream: true });
    bytes += wanted.length;
    if (bytes >= maxBytes) break;
  }
  return text;
}

async function fetchChannelMetadata(url: URL): Promise<ResolvedChannel | null> {
  const html = await fetchPage(url);
  if (html === null) return null;

  // Extract channel ID from various meta patterns
  const channelId = extractChannelId(html);
  if (!channelId) return null;

  // Extract channel name from og:title or page title
  const channelName = extractChannelName(html) ?? channelId;

  return { channelId, channelName };
}

async function fetchChannelName(url: URL): Promise<string | null> {
  try {
    const result = await fetchChannelMetadata(url);
    return result?.channelName ?? null;
  } catch {
    return null;
  }
}

function extractChannelId(html: string): string | null {
  // Pattern 1: <meta property="og:url" content="https://www.youtube.com/channel/UCxxxx">
  const ogUrlMatch = html.match(/<meta\s+property="og:url"\s+content="[^"]*\/channel\/(UC[\w-]{22})"/);
  if (ogUrlMatch) return ogUrlMatch[1]!;

  // Pattern 2: <link rel="canonical" href="https://www.youtube.com/channel/UCxxxx">
  const canonicalMatch = html.match(/<link\s+rel="canonical"\s+href="[^"]*\/channel\/(UC[\w-]{22})"/);
  if (canonicalMatch) return canonicalMatch[1]!;

  // Pattern 3: "channelId":"UCxxxx" in page JSON data
  const jsonMatch = html.match(/"channelId":"(UC[\w-]{22})"/);
  if (jsonMatch) return jsonMatch[1]!;

  // Pattern 4: "externalId":"UCxxxx" in page JSON data
  const externalMatch = html.match(/"externalId":"(UC[\w-]{22})"/);
  if (externalMatch) return externalMatch[1]!;

  // Pattern 5: /channel/UCxxxx anywhere in the page
  const channelPathMatch = html.match(/\/channel\/(UC[\w-]{22})/);
  if (channelPathMatch) return channelPathMatch[1]!;

  return null;
}

function extractChannelName(html: string): string | null {
  // Pattern 1: <meta property="og:title" content="Channel Name">
  const ogTitleMatch = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/);
  if (ogTitleMatch) return decodeHtmlEntities(ogTitleMatch[1]!);

  // Pattern 2: <title>Channel Name - YouTube</title>
  const titleMatch = html.match(/<title>([^<]+?)\s*-\s*YouTube<\/title>/);
  if (titleMatch) return decodeHtmlEntities(titleMatch[1]!);

  return null;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}
