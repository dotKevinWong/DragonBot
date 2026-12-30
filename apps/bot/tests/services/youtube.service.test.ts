import { afterEach, describe, expect, it, vi } from "vitest";
import { YouTubeService } from "../../src/services/youtube.service.js";

// The real XML parser over a stubbed fetch, with a feed shaped like YouTube's.

const entry = (id: string, title: string, published: string): string => `
 <entry>
  <id>yt:video:${id}</id>
  <yt:videoId>${id}</yt:videoId>
  <yt:channelId>UCchannel</yt:channelId>
  <title>${title}</title>
  <link rel="alternate" href="https://www.youtube.com/watch?v=${id}"/>
  <author><name>Dragon TV</name><uri>https://www.youtube.com/channel/UCchannel</uri></author>
  <published>${published}</published>
  <media:group>
   <media:title>${title}</media:title>
   <media:content url="https://www.youtube.com/v/${id}?version=3" type="application/x-shockwave-flash" width="640" height="390"/>
   <media:description>Line one
Line two &amp; more</media:description>
   <media:community><media:statistics views="123"/></media:community>
  </media:group>
 </entry>`;
const feed = (...entries: string[]): string => `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
 <link rel="self" href="http://www.youtube.com/feeds/videos.xml?channel_id=UCchannel"/>
 <title>Dragon TV &amp; Friends</title>${entries.join("")}
</feed>`;

function respond(body: string, status = 200): void {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));
}
afterEach(() => void vi.unstubAllGlobals());

describe("fetchRecentVideos", () => {
  it("reads every video, newest first, with the entities in the text decoded", async () => {
    respond(
      feed(
        entry("aaaaaaaaaaa", "Q&amp;A: &quot;Week 1&quot; &lt;live&gt; it&#39;s on", "2026-10-01T12:00:00+00:00"),
        entry("bbbbbbbbbbb", "Caf\u00e9 \u{1F409}", "2026-10-03T12:00:00+00:00"),
      ),
    );
    expect(await new YouTubeService().fetchRecentVideos("UCchannel")).toEqual([
      {
        id: "bbbbbbbbbbb",
        title: "Caf\u00e9 \u{1F409}",
        url: "https://www.youtube.com/watch?v=bbbbbbbbbbb",
        author: "Dragon TV & Friends",
        publishedAt: "2026-10-03T12:00:00+00:00",
        thumbnailUrl: "https://i.ytimg.com/vi/bbbbbbbbbbb/hqdefault.jpg",
      },
      {
        id: "aaaaaaaaaaa",
        title: 'Q&A: "Week 1" <live> it\'s on',
        url: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
        author: "Dragon TV & Friends",
        publishedAt: "2026-10-01T12:00:00+00:00",
        thumbnailUrl: "https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg",
      },
    ]);
  });

  it("reads a feed with one video, and one with none", async () => {
    respond(feed(entry("aaaaaaaaaaa", "2026", "2026-10-01T12:00:00+00:00")));
    expect((await new YouTubeService().fetchRecentVideos("UCchannel")).map((v) => v.title)).toEqual(["2026"]);
    respond(feed());
    expect(await new YouTubeService().fetchRecentVideos("UCchannel")).toEqual([]);
  });

  it("puts titles and channel names into a template as they are", () => {
    const video = { id: "v", title: "@everyone {channel} $&", url: "https://youtu.be/v", author: "@here TV", publishedAt: "", thumbnailUrl: "" };
    expect(new YouTubeService().buildNotificationMessage(video, "@here {title} by {channel}: {url} {url}")).toBe(
      "@here @everyone {channel} $& by @here TV: https://youtu.be/v https://youtu.be/v",
    );
  });

  it("throws on an HTTP error and on a page that isn't a feed", async () => {
    respond("", 404);
    await expect(new YouTubeService().fetchRecentVideos("UCchannel")).rejects.toThrow("HTTP 404");
    respond("<html><body>Sorry</body></html>");
    await expect(new YouTubeService().fetchRecentVideos("UCchannel")).rejects.toThrow("not a valid Atom feed");
  });
});
