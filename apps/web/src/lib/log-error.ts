/** What must not reach the logs, wherever a message quotes it. */
const SECRETS = [
  /eyJ[\w-]+\.[\w-]+\.[\w-]*/g, // a session (JWT)
  /\b(?:Bot|Bearer) \S+/g, // an Authorization header
  /Connection string: .*/gi, // Neon quotes an address it can't read
  /\bpostgres(?:ql)?:\/\/\S+/gi,
  /\b[a-f0-9]{32,}\b/gi, // a sign-in token
  /[^\s"'<>()]+@[^\s"'<>()]+/g, // an email address
];

function describeError(err: Error): string {
  const code = "code" in err && (typeof err.code === "string" || typeof err.code === "number") ? ` ${err.code}` : "";
  // A JSON error's message quotes the text that was being read
  if (err instanceof SyntaxError) return `${err.name}${code}`;
  // Drizzle ends its message with the values the query was given
  const message = err.message.split("\nparams:")[0]!;
  return `${err.name}${code}: ${message}`;
}

/**
 * Writes one line to the server log for a failure the client hears about only in general terms, or not at all.
 * Gives the type, code and message of the error and its causes. Leaves out query values, tokens, sessions, email
 * addresses and database addresses.
 */
export function logError(context: string, err: unknown): void {
  const parts: string[] = [];
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current instanceof Error; depth++) {
    parts.push(describeError(current));
    current = current.cause;
  }
  if (parts.length === 0) parts.push(String(err));

  let line = parts.join("; caused by ");
  for (const secret of SECRETS) line = line.replace(secret, "[redacted]");
  console.error(`[${context}] ${line.replace(/\s+/g, " ")}`);
}
