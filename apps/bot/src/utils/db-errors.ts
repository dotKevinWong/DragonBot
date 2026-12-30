/**
 * Whether PostgreSQL refused a statement because of its values (SQLSTATE class 22 or 23, e.g. a number out of range),
 * so nothing was written and the same values will fail again. Any other failure, such as a lost connection, may have
 * come after the write was saved. Drizzle wraps the driver's error, so the cause is checked too.
 */
export function isRefusedValue(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  if ("code" in err && typeof err.code === "string" && /^2[23][0-9A-Z]{3}$/.test(err.code)) return true;
  return "cause" in err && isRefusedValue(err.cause);
}
