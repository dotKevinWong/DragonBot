const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;
export const MAX_BYTES = 2_000_000;

/**
 * Fetches a public page or feed as text. Throws unless it answers 200 within 15 seconds and MAX_BYTES. Follows a few
 * redirects, only within the origin of `url`.
 */
export async function fetchText(url: string): Promise<string> {
  const { origin } = new URL(url);
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let next = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(next, { headers: { "User-Agent": "DragonBot" }, redirect: "manual", signal });
    const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (location === null) {
      if (res.ok) return readBody(res);
      await res.body?.cancel();
      throw new Error(`${origin} answered with HTTP ${res.status}`);
    }
    await res.body?.cancel();
    const target = new URL(location, next);
    if (target.origin !== origin) throw new Error(`${origin} redirected to another site`);
    next = target.href;
  }
  throw new Error(`${origin} redirected too often`);
}

async function readBody(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > MAX_BYTES) {
      await reader.cancel();
      throw new Error(`The answer is too long: more than ${MAX_BYTES} bytes`);
    }
    text += decoder.decode(value, { stream: true });
  }
}
