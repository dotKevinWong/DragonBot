import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchText, MAX_BYTES } from "../../src/utils/fetch-text.js";

const URL_A = "https://drexel.edu/a";
afterEach(() => void vi.restoreAllMocks());

/** Answers each request in turn, and records them. */
function mockFetch(...answers: Response[]) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () => answers.shift()!);
}
const redirect = (location: string, status = 302) => new Response(null, { status, headers: { location } });

describe("fetchText", () => {
  it("returns the body, and names only the bot in the request", async () => {
    const fetch = mockFetch(new Response("héllo"));
    expect(await fetchText(URL_A)).toBe("héllo");
    expect(fetch).toHaveBeenCalledWith(URL_A, {
      headers: { "User-Agent": "DragonBot" }, redirect: "manual", signal: expect.any(AbortSignal),
    });
  });

  it("follows a redirect on the same site", async () => {
    const fetch = mockFetch(redirect("/b", 301), new Response("moved"));
    expect(await fetchText(URL_A)).toBe("moved");
    expect(fetch.mock.calls.map((c) => c[0])).toEqual([URL_A, "https://drexel.edu/b"]);
  });

  it.each(["https://example.com/b", "http://drexel.edu/b", "https://www.drexel.edu/b", "https://drexel.edu:8443/b", "//example.com/b"])(
    "doesn't follow a redirect to %s",
    async (location) => {
      const fetch = mockFetch(redirect(location));
      await expect(fetchText(URL_A)).rejects.toThrow("redirected to another site");
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it("gives up after a few redirects", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => redirect("/a"));
    await expect(fetchText(URL_A)).rejects.toThrow("redirected too often");
    expect(fetch.mock.calls.length).toBeLessThan(6);
  });

  it("fails on an error status", async () => {
    mockFetch(new Response("no", { status: 503 }));
    await expect(fetchText(URL_A)).rejects.toThrow("HTTP 503");
  });

  it("stops reading a body that is too long", async () => {
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 500_000;
        controller.enqueue(new Uint8Array(500_000));
      },
    });
    mockFetch(new Response(body));
    await expect(fetchText(URL_A)).rejects.toThrow("too long");
    expect(sent).toBeLessThan(MAX_BYTES * 2);
  });
});
