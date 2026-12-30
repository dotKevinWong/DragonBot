/**
 * JavaScript and CSS each page makes a modern browser load, from a finished `next build` (exact, no timing).
 * The FLOOR is what Next.js and React need for any page: the files listed as rootMainFiles.
 *
 * Run from the repo root:  apps/bot/node_modules/.bin/tsx bench/web-bundle.ts [path to .next, default apps/web/.next]
 */
import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { ROOT } from "./harness.js";

const dir = path.resolve(process.argv[2] ?? path.join(ROOT, "apps/web/.next"));
const kb = (files: Iterable<string>): { raw: number; gzip: number } => {
  let raw = 0, gzip = 0;
  for (const f of files) { const b = readFileSync(path.join(dir, f)); raw += b.length; gzip += gzipSync(b).length; }
  return { raw: Math.round(raw / 102.4) / 10, gzip: Math.round(gzip / 102.4) / 10 };
};
const main = (JSON.parse(readFileSync(path.join(dir, "build-manifest.json"), "utf8")) as { rootMainFiles: string[] }).rootMainFiles;
interface PageManifest { entryJSFiles: Record<string, string[]> }
// A manifest is a script that adds its page to this global, so running it works however Next.js writes it
const load = createRequire(path.join(dir, "package.json"));
const manifests = (globalThis as { __RSC_MANIFEST?: Record<string, PageManifest> }).__RSC_MANIFEST ??= {};
const rows: object[] = [{ page: "FLOOR: framework only", ...kb(main), "own gzip": 0 }];
for (const f of globSync("server/app/**/page_client-reference-manifest.js", { cwd: dir }).sort()) {
  load(path.join(dir, f));
  const manifest = manifests[f.slice("server/app".length, -"_client-reference-manifest.js".length)];
  if (!manifest) throw new Error(`${f} doesn't hold its page's manifest`);
  // Keys end in src/app/<...>/page or /layout; Next's built-in error page isn't loaded up front
  const own = new Set(Object.entries(manifest.entryJSFiles).filter(([k]) => k.includes("/src/app/")).flatMap(([, v]) => v));
  const page = f.slice("server/app".length, -"page_client-reference-manifest.js".length);
  if (own.size === 0) continue;
  rows.push({ page, ...kb(new Set([...main, ...own])), "own gzip": kb([...own].filter((x) => !main.includes(x))).gzip });
}
console.table(rows);
console.log("CSS:", kb(globSync("static/chunks/*.css", { cwd: dir })), "(kB)");
