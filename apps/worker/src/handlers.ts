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
  compensate?(context: StepContext): Promise<void>;
}

export type HandlerRegistry = Partial<Record<StepKind, StepHandler>>;

/** Placeholder registry. Real handlers (delay, HTTP mock, deliberate failure) land in Week 3. */
export const handlers: HandlerRegistry = {
  trigger: { execute: async () => ({}) },
};

export function getHandler(kind: string, registry: HandlerRegistry = handlers): StepHandler {
  const handler = (registry as Record<string, StepHandler | undefined>)[kind];
  if (!handler) throw new Error(`No registered handler for step kind '${kind}'.`);
  return handler;
}
