import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { config, middleware } from "@/middleware";

/** The rate limiter keeps its counts for the life of the module, so each test uses its own address. */
let ipCount = 0;
let ip = "";
beforeEach(() => {
  vi.useFakeTimers();
  ip = `10.0.0.${++ipCount}`;
});
afterEach(() => {
  vi.useRealTimers();
});

function call(method: string, headers: Record<string, string> = {}, path = "/api/profile") {
  return middleware(
    new NextRequest(`https://app.example${path}`, { method, headers: { host: "app.example", "x-real-ip": ip, ...headers } }),
  );
}

const passed = (res: Response) => res.headers.get("x-middleware-next") === "1";

describe("middleware", () => {
  it("runs on the API only", () => {
    expect(config.matcher).toBe("/api/:path*");
  });

  describe("Origin check", () => {
    it.each(["POST", "PATCH", "PUT", "DELETE"])("refuses %s from another origin", async (method) => {
      const res = call(method, { origin: "https://other.example" });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "Cross-origin request blocked", code: "CSRF_REJECTED" });
    });

    it.each(["https://app.example.other.example", "https://sub.app.example", "https://app.example:8443"])(
      "compares the whole host: %s is another origin",
      (origin) => {
        expect(call("POST", { origin }).status).toBe(403);
      },
    );

    it.each(["null", "not a url"])("refuses an Origin that isn't a URL: %s", async (origin) => {
      const res = call("POST", { origin });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "Invalid origin header", code: "CSRF_REJECTED" });
    });

    it("lets the site's own origin and a request with no Origin through", () => {
      expect(passed(call("PATCH", { origin: "https://app.example" }))).toBe(true);
      expect(passed(call("PATCH"))).toBe(true);
    });

    it("doesn't check reads", () => {
      expect(passed(call("GET", { origin: "https://other.example" }))).toBe(true);
    });
  });

  describe("rate limits", () => {
    const limited = async (res: Response) => {
      expect(res.status).toBe(429);
      expect(await res.json()).toEqual({ error: "Too many requests. Try again later.", code: "RATE_LIMITED" });
    };

    it("allows 60 API requests a minute from one address", async () => {
      for (let i = 0; i < 60; i++) expect(passed(call("GET"))).toBe(true);
      await limited(call("GET"));
      vi.advanceTimersByTime(60_001);
      expect(passed(call("GET"))).toBe(true);
    });

    it("allows 10 sign-ins of two requests a minute, and other requests go on after that", async () => {
      for (let i = 0; i < 20; i++) expect(passed(call("POST", {}, "/api/auth"))).toBe(true);
      await limited(call("POST", {}, "/api/auth"));
      expect(passed(call("GET", {}, "/api/auth"))).toBe(true);
    });

    it("counts each address on its own", () => {
      for (let i = 0; i < 61; i++) call("GET");
      expect(call("GET").status).toBe(429);
      expect(passed(call("GET", { "x-real-ip": `${ip}9` }))).toBe(true);
    });

    it("takes x-real-ip over x-forwarded-for", () => {
      for (let i = 0; i < 60; i++) call("GET", { "x-forwarded-for": `192.0.2.${i}` });
      expect(call("GET", { "x-forwarded-for": "192.0.2.200" }).status).toBe(429);
    });

    it("doesn't count a request the Origin check refused", () => {
      for (let i = 0; i < 61; i++) call("POST", { origin: "https://other.example" });
      expect(passed(call("POST"))).toBe(true);
    });
  });
});
