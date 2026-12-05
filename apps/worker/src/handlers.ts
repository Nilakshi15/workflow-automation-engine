import type { StepKind } from "@workflow/shared";

/** Input passed to a step handler for a single attempt. */
export interface StepContext {
  runId: string;
  tenantId: string;
  stepId: string;
  /** 1-based attempt number; combine with runId + stepId as an idempotency key. */
  attempt: number;
  config: Record<string, unknown>;
}

export interface StepResult {
  output?: Record<string, unknown>;
}

/**
 * A registered step handler. Only handlers placed in the registry can run; workflows never
 * carry executable code. `compensate` is optional and is invoked in reverse order on failure.
 */
export interface StepHandler {
  execute(context: StepContext): Promise<StepResult>;
  /**
   * Undo a previously succeeded execute(). Returns a StepResult describing
   * the (simulated) undo so the orchestrator can persist it as a
   * kind:"compensate" attempt. Throw to signal compensation failure.
   * Set config.compensateShouldFail (or failCompensation) to simulate that.
   */
  compensate?(context: StepContext): Promise<StepResult>;
}

export type HandlerRegistry = Partial<Record<StepKind, StepHandler>>;

/** Longest a `wait` step may sleep, so a bad config cannot stall the worker. */
export const MAX_WAIT_MS = 30_000;

/** Default per-attempt timeout for an `http_request` step (simulated). */
export const DEFAULT_HTTP_TIMEOUT_MS = 5_000;

/** Longest simulated upstream latency an `http_request` step may declare. */
export const MAX_MOCK_DELAY_MS = 60_000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shouldFail(config: Record<string, unknown>): boolean {
  return config.shouldFail === true || config.fail === true;
}

function shouldFailCompensation(config: Record<string, unknown>): boolean {
  return config.compensateShouldFail === true || config.failCompensation === true;
}

function failureMessage(config: Record<string, unknown>, fallback: string): string {
  return typeof config.failureMessage === "string" && config.failureMessage.length > 0
    ? config.failureMessage
    : fallback;
}

/**
 * Registered handlers for every step kind in the palette (packages/shared
 * STEP_KINDS). They are deliberately deterministic simulations — no real
 * network calls — so the retry/compensation demo (Week 3) is repeatable:
 *
 * - trigger:      starts a run, always succeeds.
 * - wait:         sleeps for `config.durationMs` (default 0, capped).
 * - http_request: returns a simulated response (`config.mockStatus`,
 *                 default 200; >= 400 or `shouldFail` fails the step).
 * - condition:    reports `config.result` (default true) as its branch.
 * - custom_task:  simulated work; `config.shouldFail: true` is the
 *                 deliberate-failure handler used to demo compensation.
 */
export const handlers: HandlerRegistry = {
  trigger: {
    execute: async () => ({ output: { triggered: true } }),
  },

  wait: {
    execute: async (context) => {
      const raw = context.config.durationMs ?? 0;
      if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) {
        throw new Error("wait step requires config.durationMs to be a finite number >= 0.");
      }
      const durationMs = Math.min(raw, MAX_WAIT_MS);
      if (durationMs > 0) await delay(durationMs);
      return { output: { waitedMs: durationMs } };
    },
  },

  http_request: {
    execute: async (context) => {
      const { config } = context;
      const method = typeof config.method === "string" ? config.method.toUpperCase() : "GET";
      const url = typeof config.url === "string" ? config.url : "";
      const mockStatus = typeof config.mockStatus === "number" ? config.mockStatus : 200;

      // Simulated upstream latency + per-attempt timeout. A slow upstream
      // must fail the ATTEMPT (so the orchestrator's retry/backoff policy
      // applies) instead of stalling the worker: when the declared
      // latency exceeds the timeout, we only wait for the timeout budget,
      // then throw. `config.timeoutMs` overrides the default; a latency
      // within budget is waited out and the call succeeds normally.
      const rawDelay = config.mockDelayMs ?? 0;
      if (typeof rawDelay !== "number" || !Number.isFinite(rawDelay) || rawDelay < 0) {
        throw new Error("http_request step requires config.mockDelayMs to be a finite number >= 0.");
      }
      const rawTimeout = config.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
      if (typeof rawTimeout !== "number" || !Number.isFinite(rawTimeout) || rawTimeout <= 0) {
        throw new Error("http_request step requires config.timeoutMs to be a finite number > 0.");
      }
      const mockDelayMs = Math.min(rawDelay, MAX_MOCK_DELAY_MS);
      const timeoutMs = rawTimeout;
      if (mockDelayMs > timeoutMs) {
        await delay(timeoutMs); // race the clock, not the full latency
        throw new Error(`HTTP request timed out after ${timeoutMs}ms (simulated).`);
      }
      if (mockDelayMs > 0) await delay(mockDelayMs);

      if (shouldFail(config) || mockStatus >= 400) {
        throw new Error(
          failureMessage(config, `HTTP request failed with status ${mockStatus} (simulated).`),
        );
      }
      return { output: { simulated: true, method, url, status: mockStatus, waitedMs: mockDelayMs } };
    },
    compensate: async (context) => {
      if (shouldFailCompensation(context.config)) {
        throw new Error(failureMessage(context.config, "HTTP compensation failed (simulated)."));
      }
      // Simulated side effect: the (mock) external call is cancelled/voided.
      return { output: { compensated: true, action: "cancel_http_side_effect", simulated: true } };
    },
  },

  condition: {
    execute: async (context) => {
      const result = typeof context.config.result === "boolean" ? context.config.result : true;
      return { output: { result, branch: result ? "true" : "false" } };
    },
  },

  custom_task: {
    execute: async (context) => {
      if (shouldFail(context.config)) {
        throw new Error(failureMessage(context.config, "Custom task failed (deliberate failure)."));
      }
      return { output: { completed: true } };
    },
    compensate: async (context) => {
      if (shouldFailCompensation(context.config)) {
        throw new Error(failureMessage(context.config, "Custom task compensation failed (simulated)."));
      }
      // Simulated side effect: the task's work is undone (e.g. stock
      // released, payment refunded). config.compensationAction names it.
      const action =
        typeof context.config.compensationAction === "string"
          ? context.config.compensationAction
          : "undo_custom_task";
      return { output: { compensated: true, action, simulated: true } };
    },
  },
};

export function getHandler(kind: string, registry: HandlerRegistry = handlers): StepHandler {
  const handler = (registry as Record<string, StepHandler | undefined>)[kind];
  if (!handler) throw new Error(`No registered handler for step kind '${kind}'.`);
  return handler;
}
