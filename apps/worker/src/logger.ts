/**
 * Structured JSON logging for the worker (Member 3).
 *
 * Free-text console logs cannot be searched by run, tenant, or step —
 * exactly the fields needed to debug a stuck execution. Every line this
 * logger emits is a single JSON object with a timestamp, level, event
 * name, and merged context (runId / tenantId / stepId / attempt), so log
 * pipelines (and humans with `jq`) can trace one run end to end.
 *
 * The sink is injectable so tests capture lines without touching stdout.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface StructuredLogger {
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
  /** Returns a logger that merges `context` into every line. */
  child(context: LogFields): StructuredLogger;
}

function serialize(value: unknown): unknown {
  if (value instanceof Error) {
    return { name: value.name, message: value.message };
  }
  if (value instanceof Date) return value.toISOString();
  return value;
}

export function createStructuredLogger(options: {
  /** Receives one JSON line per event. Defaults to console per level. */
  sink?: (level: LogLevel, line: string) => void;
  /** Minimum level to emit. Defaults to "info". */
  level?: LogLevel;
  /** Clock; injectable for deterministic timestamps in tests. */
  now?: () => Date;
  /** Base context merged into every line (e.g. `{ service: "worker" }`). */
  context?: LogFields;
} = {}): StructuredLogger {
  const sink =
    options.sink ??
    ((level: LogLevel, line: string) => {
      if (level === "error") console.error(line);
      else if (level === "warn") console.warn(line);
      else console.log(line);
    });
  const minLevel = LEVEL_ORDER[options.level ?? "info"];
  const now = options.now ?? (() => new Date());
  const baseContext = options.context ?? {};

  const build = (context: LogFields): StructuredLogger => {
    const emit = (level: LogLevel, event: string, fields?: LogFields) => {
      if (LEVEL_ORDER[level] < minLevel) return;
      const merged: LogFields = { ...context };
      for (const [key, value] of Object.entries(fields ?? {})) {
        merged[key] = serialize(value);
      }
      const line = JSON.stringify({
        ts: now().toISOString(),
        level,
        event,
        ...Object.fromEntries(Object.entries(merged).map(([k, v]) => [k, serialize(v)])),
      });
      sink(level, line);
    };
    return {
      debug: (event, fields) => emit("debug", event, fields),
      info: (event, fields) => emit("info", event, fields),
      warn: (event, fields) => emit("warn", event, fields),
      error: (event, fields) => emit("error", event, fields),
      child: (childContext) => build({ ...context, ...childContext }),
    };
  };

  return build(baseContext);
}

/** Logger that discards everything — the orchestrator's default. */
export const noopLogger: StructuredLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => noopLogger,
};
