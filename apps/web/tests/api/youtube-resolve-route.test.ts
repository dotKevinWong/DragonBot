import { beforeEach, describe, expect, it, vi } from "vitest";

// Which addresses youtube/resolve reads, and what it takes from them. fetch is a fake: nothing goes to the network.

vi.mock("@/lib/auth", () => ({ getAuthenticatedUser: vi.fn(async () => "111111111111111111") }));
vi.mock("@/lib/discord", () => ({ checkGuildPermission: vi.fn(async () => true) }));

import { POST } from "@/app/api/server/[guildId]/youtube/resolve/route";

const ID = `UC${"x".repeat(22)}`;
const FOUND = { status: 200, body: { channelId: ID, channelName: "Drexel & Co" } };
const NOT_FOUND = { status: 404, body: { error: "Could not find a YouTube channel. Try pasting the full channel URL." } };
const PAGE = `<meta property="og:title" content="Drexel &amp; Co"><link rel="canonical" href="https://www.youtube.com/channel/${ID}">`;

const redirect = (location?: string) => new Response(null, { status: 302, headers: location ? { location } : {} });
let respond: (url: string) => Response;
const fetchMock = vi.fn(async (url: string | URL, _init?: RequestInit) => respond(String(url)));
vi.stubGlobal("fetch", fetchMock);
const requested = () => fetchMock.mock.calls.map(([url]) => String(url));

beforeEach(() => {
  fetchMock.mockClear();
  respond = () => new Response(PAGE);
});

async function resolve(body: unknown) {
  const request = new Request("http://localhost/x", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
  const res = await POST(request, { params: Promise.resolve({ guildId: "222222222222222222" }) });
  return { status: res.status, body: await res.json() };
}

describe("what is looked up", () => {
  it.each([
    ["https://www.youtube.com/@drexel", "https://www.youtube.com/@drexel"],
    ["http://youtube.com/@drexel", "https://youtube.com/@drexel"],
    ["HTTPS://M.YouTube.com/c/drexel?x=1", "https://m.youtube.com/c/drexel?x=1"],
    ["https://music.youtube.com/channel/abc", "https://music.youtube.com/channel/abc"],
    ["https://youtu.be/dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ"],
    ["youtube.com/@drexel", "https://youtube.com/@drexel"],
    [" www.youtube.com/@drexel ", "https://www.youtube.com/@drexel"],
    ["@drexel", "https://www.youtube.com/%40drexel"],
    ["Drexel University", "https://www.youtube.com/@Drexel%20University"],
  ])("%s", async (query, url) => {
    expect(await resolve({ query })).toEqual(FOUND);
    expect(requested()).toEqual([url]);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ redirect: "manual" });
  });

  it.each([
    "https://example.com/@drexel",
    "https://notyoutube.com/@drexel",
    "https://youtube.com.example.com/@drexel",
    "https://studio.youtube.com/",
    "https://user@youtube.com/@drexel",
    "https://user:word@www.youtube.com/@drexel",
    "https://www.youtube.com:8443/@drexel",
    "http://www.youtube.com:8080/@drexel",
    "https://",
  ])("not %s", async (query) => {
    expect(await resolve({ query })).toEqual(NOT_FOUND);
    expect(requested()).toEqual([]);
  });

  it.each(["youtube.com@example.com/x", "youtube.com.example.com/x", "youtube.com:8443/x", "ftp://example.com/x"])("%s only as a name on YouTube", async (query) => {
    await resolve({ query });
    expect(requested()).toEqual([`https://www.youtube.com/@${encodeURIComponent(query)}`]);
  });

  it("400 for a body that isn't JSON", async () => {
    const request = new Request("http://localhost/x", { method: "POST", body: "{bad" });
    const res = await POST(request, { params: Promise.resolve({ guildId: "222222222222222222" }) });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Enter a channel URL, @handle or name of up to 500 characters." });
  });

  it.each([{}, { query: "  " }, { query: 5 }, { query: "x".repeat(501) }, null, "not json"])("400 for %j", async (body) => {
    expect(await resolve(body)).toEqual({ status: 400, body: { error: "Enter a channel URL, @handle or name of up to 500 characters." } });
    expect(requested()).toEqual([]);
  });
});

describe("redirects", () => {
  it("follows them within YouTube", async () => {
    respond = (url) => (url === "https://youtu.be/v" ? redirect("https://www.youtube.com/watch?v=v") : url.endsWith("watch?v=v") ? redirect("/@drexel") : new Response(PAGE));
    expect(await resolve({ query: "https://youtu.be/v" })).toEqual(FOUND);
    expect(requested()).toEqual(["https://youtu.be/v", "https://www.youtube.com/watch?v=v", "https://www.youtube.com/@drexel"]);
  });

  it.each(["https://example.com/", "http://www.youtube.com/x", "//example.com/x", "https://www.youtube.com:8443/", "https://a@www.youtube.com/", "http://[", undefined])("stops at one to %s", async (location) => {
    respond = () => redirect(location);
    expect(await resolve({ query: "@drexel" })).toEqual(NOT_FOUND);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("stops after five", async () => {
    respond = () => redirect("/again");
    expect(await resolve({ query: "@drexel" })).toEqual(NOT_FOUND);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it("keeps a channel ID whose page redirects elsewhere", async () => {
    respond = () => redirect("https://example.com/");
    expect(await resolve({ query: ID })).toEqual({ status: 200, body: { channelId: ID, channelName: ID } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

it("reads at most 5 MB of a page, and uses what is in it", async () => {
  const MB = 1024 * 1024;
  let sent = 0;
  let isCancelled = false;
  respond = () =>
    new Response(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent >= 20 * MB) return controller.close();
          const chunk = new Uint8Array(MB).fill(32);
          if (sent === 0) chunk.set(new TextEncoder().encode(PAGE));
          sent += MB;
          controller.enqueue(chunk);
        },
        cancel() {
          isCancelled = true;
        },
      }),
    );
  expect(await resolve({ query: "@drexel" })).toEqual(FOUND);
  expect(isCancelled).toBe(true);
  expect(sent).toBeLessThanOrEqual(7 * MB);
});
