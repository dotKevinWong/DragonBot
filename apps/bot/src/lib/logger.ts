import pino, { type DestinationStream, type Logger, type LoggerOptions } from "pino";

/**
 * Error fields that hold what people wrote or stored: Drizzle's `params`, postgres-js's `parameters`, PostgreSQL's
 * `detail`, and the `requestBody` discord.js puts on a failed request.
 */
const VALUE_FIELDS = new Set(["params", "parameters", "detail", "requestBody"]);

/** The token in the address of a request about an interaction or a webhook. Whoever has it can post with it. */
const URL_TOKEN = /(\/(?:interactions|webhooks)\/\d+\/)[^/?\s]+/g;

/** A copy of the error, its causes and any errors inside it, without the values of its query or request. */
function withoutSentValues(err: Error, seen: Map<Error, Error> = new Map()): Error {
  const done = seen.get(err);
  if (done) return done;
  const copy = Object.create(Object.getPrototypeOf(err) as object) as Error;
  seen.set(err, copy);

  const define = (key: string, value: unknown, enumerable: boolean): void => {
    Object.defineProperty(copy, key, { value, enumerable, configurable: true, writable: true });
  };
  const clean = (value: unknown): unknown => (value instanceof Error ? withoutSentValues(value, seen) : value);

  for (const [key, value] of Object.entries(err)) {
    if (VALUE_FIELDS.has(key)) continue;
    define(key, key === "url" && typeof value === "string" ? value.replace(URL_TOKEN, "$1[token]") : clean(value), true);
  }
  // A timeout or an abort. Its name and code are getters that work only on the original, and pino reads them.
  if (err instanceof DOMException) {
    define("name", err.name, true);
    define("code", err.code, true);
  }

  // Drizzle also appends the values to the message, and the stack repeats the message.
  const params: unknown = "params" in err ? err.params : undefined;
  const valueText = Array.isArray(params) ? `\nparams: ${String(params)}` : null;
  const strip = (text: string): string => (valueText ? text.replaceAll(valueText, "") : text);
  define("message", strip(err.message), false);
  if (err.stack) define("stack", strip(err.stack), false);

  if (err.cause !== undefined) define("cause", clean(err.cause), false);
  if ("errors" in err && Array.isArray(err.errors)) define("errors", err.errors.map(clean), false);
  return copy;
}

/**
 * pino's standard error serializer, for an error without the values it was sending. Other values pass through.
 * Never throws: most errors are logged inside a catch block, where a second error would stop the work around it.
 */
export function serializeError(err: unknown): unknown {
  if (!(err instanceof Error)) return err;
  try {
    return pino.stdSerializers.err(withoutSentValues(err));
  } catch {
    return { type: err.constructor.name, message: "(this error could not be written to the log)" };
  }
}

/** `destination` is for tests; the default is stdout. */
export function createLogger(destination?: DestinationStream): Logger {
  const options: LoggerOptions = {
    level: process.env.LOG_LEVEL || "info",
    // The unhandled rejection handler logs its error as `reason`.
    serializers: { err: serializeError, reason: serializeError },
    transport:
      process.env.NODE_ENV === "development"
        ? { target: "pino/file", options: { destination: 1 } }
        : undefined,
  };
  return destination ? pino(options, destination) : pino(options);
}
