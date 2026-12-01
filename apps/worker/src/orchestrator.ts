import { topologicalOrder as sharedTopologicalOrder, type WorkflowDefinition, type WorkflowEdge } from "@workflow/shared";
import type { WorkflowRepository } from "@workflow/data";
import { getHandler, type HandlerRegistry, type StepContext } from "./handlers.js";
import { assertRunTransition, assertStepTransition } from "./state.js";
import { computeBackoffDelayMs, DEFAULT_RETRY_POLICY, type RetryPolicy } from "./backoff.js";
import { noopLogger, type StructuredLogger } from "./logger.js";

/**
 * Run-level DAG orchestrator (Member 3). This is the execution engine the
 * BullMQ consumer in main.ts drives with a single { runId, tenantId } job
 * (API Contract v1.1 Section 5.2):
 *
 *  1. Load the run and its immutable published version, tenant-scoped.
 *  2. Walk the DAG in topological order, honouring condition branches.
 *  3. Execute each step through the registered-handler registry, retrying
 *     with backoff.ts; every attempt is persisted (kind: "execute").
 *  4. Poll cancelRequested before each step and each retry (5.5/D7);
 *     stop at that safe boundary and mark the run cancelled.
 *  5. On terminal step failure, compensate already-succeeded steps in
 *     reverse execution order (kind: "compensate" attempts), ending the
 *     run as compensated, or failed if compensation itself fails.
 *
 * Idempotent resume: step states and attempts already persisted in the
 * repository are authoritative. Steps already succeeded/skipped are never
 * re-executed, so a duplicate delivery or a worker restart safely picks
 * the run up where it left off.
 */

export interface ExecuteRunOptions {
  repository: WorkflowRepository;
  runId: string;
  tenantId: string;
  /** Handler registry; defaults to the real handlers (injectable for tests). */
  registry?: HandlerRegistry;
  /** Retry policy; defaults to DEFAULT_RETRY_POLICY (3 attempts). */
  retryPolicy?: RetryPolicy;
  /** Sleep between retries; injectable so tests do not wait in real time. */
  sleep?: (ms: number) => Promise<void>;
  /** Clock; injectable for deterministic timestamps in tests. */
  now?: () => Date;
  /** Structured logger; defaults to a no-op so library use stays quiet. */
  logger?: StructuredLogger;
  /**
   * Maximum wall-clock duration of one run, measured from when execution
   * first started (the persisted `startedAt` on resume). Checked at the
   * same safe boundaries as cancellation — before each step and before
   * each retry. On expiry the run compensates what it already did and
   * ends `compensated` (or `failed` when there is nothing to undo).
   * Defaults to DEFAULT_MAX_RUN_DURATION_MS.
   */
  maxRunDurationMs?: number;
  /**
   * Graceful-shutdown signal (worker wires this to SIGINT/SIGTERM).
   * Checked at the same safe boundaries as cancellation; when aborted,
   * execution stops BEFORE the next step, the run is left `running`
   * (NOT cancelled or failed), and the outcome is "interrupted" — so
   * the periodic/startup recovery sweep resumes it exactly where it
   * stopped, with no step duplicated or lost.
   */
  signal?: AbortSignal;
}

export type ExecuteRunOutcome =
  | "succeeded"
  | "compensated"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "already-terminal";

const TERMINAL = new Set(["succeeded", "failed", "compensated", "cancelled"]);

/** Default per-run execution deadline: 10 minutes. */
export const DEFAULT_MAX_RUN_DURATION_MS = 10 * 60_000;

function realSleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

/** Kahn topological sort (shared); throws on a cycle (defensive: publish validates). */
export function topologicalOrder(definition: WorkflowDefinition): string[] {
  const order = sharedTopologicalOrder(definition);
  if (!order) throw new Error("Workflow graph contains a cycle; cannot execute.");
  return order;
}

/**
 * In-flight executions, keyed by tenant + run. BullMQ can deliver the
 * same job more than once (redelivery after a stall, producer retry),
 * and with worker concurrency > 1 two deliveries of the SAME run can be
 * processed at the same time. Without a guard both would read the same
 * initial step states and execute the same steps twice. The second
 * delivery instead waits for the first to finish, then re-reads the run
 * (now terminal, or safely resumable if the first attempt failed).
 * Cross-process duplicates remain safe via the persisted step states.
 */
const executionsInFlight = new Map<string, Promise<ExecuteRunOutcome>>();

export async function executeRun(options: ExecuteRunOptions): Promise<ExecuteRunOutcome> {
  const key = `${options.tenantId}\u0000${options.runId}`;
  const inFlight = executionsInFlight.get(key);
  if (inFlight) {
    await inFlight.catch(() => undefined);
    return executeRun(options);
  }
  const execution = executeRunInternal(options);
  executionsInFlight.set(key, execution);
  try {
    return await execution;
  } finally {
    if (executionsInFlight.get(key) === execution) executionsInFlight.delete(key);
  }
}

async function executeRunInternal(options: ExecuteRunOptions): Promise<ExecuteRunOutcome> {
  const repo = options.repository;
  const registry = options.registry;
  const policy: Required<RetryPolicy> = { ...DEFAULT_RETRY_POLICY, ...(options.retryPolicy ?? {}) };
  const sleep = options.sleep ?? realSleep;
  const now = options.now ?? (() => new Date());
  const { runId, tenantId } = options;

  const run = await repo.getRun(tenantId, runId);
  if (!run) throw new Error(`Run '${runId}' not found for tenant.`);
  if (TERMINAL.has(run.status)) return "already-terminal";

  // Audit trail (Member 4): best-effort — an audit failure must never
  // fail the run itself, so every call is guarded.
  const audit = async (type: string, payload?: Record<string, unknown>) => {
    try {
      await repo.recordAuditEvent(tenantId, { actorId: "worker", type, subjectId: runId, payload });
    } catch { /* audit is observability, not execution */ }
  };
  const log = (options.logger ?? noopLogger).child({ runId, tenantId });
  const resumed = run.status !== "pending";
  await audit(resumed ? "run.execution_resumed" : "run.execution_started", { status: run.status });
  log.info(resumed ? "run.execution_resumed" : "run.execution_started", { status: run.status });

  const workflow = await repo.getWorkflow(tenantId, run.workflowId);
  if (!workflow) throw new Error(`Workflow '${run.workflowId}' not found for tenant.`);
  const version = await repo.getVersion(tenantId, run.workflowId, run.version);
  if (!version) throw new Error(`Workflow version ${run.version} not found for tenant.`);
  const definition = version.definition;

  // -- Resume state: what a previous (possibly crashed) execution left us.
  // Attempts still marked "running" belong to a worker that died
  // mid-step (or mid-compensation): it will never finish them. Close
  // them as interrupted so the timeline tells the truth, then resume —
  // the step itself is re-attempted under the retry policy (handlers
  // receive runId+stepId+attempt as their idempotency key), and an
  // interrupted compensation is re-run as the next attempt number.
  for (const attempt of await repo.listStepAttempts(tenantId, runId)) {
    if (attempt.status !== "running") continue;
    await repo.upsertStepAttempt(tenantId, runId, attempt.stepId, attempt.attempt, {
      kind: attempt.kind,
      status: "failed",
      error: { message: "Attempt interrupted: worker stopped before it finished." },
      startedAt: attempt.startedAt,
      finishedAt: now(),
    });
    log.warn("step.attempt_interrupted", { stepId: attempt.stepId, attempt: attempt.attempt, kind: attempt.kind });
    await audit("step.attempt_interrupted", { stepId: attempt.stepId, attempt: attempt.attempt, kind: attempt.kind });
  }

  const stepStates = new Map((await repo.listStepStates(tenantId, runId)).map((s) => [s.stepId, s]));
  const attempts = await repo.listStepAttempts(tenantId, runId);
  const completedOrder: string[] = []; // succeeded steps, in execution order
  const conditionResults = new Map<string, boolean>();
  // Restore execution order deterministically after recovery (integrated
  // from the Week 2-3 audit branch, hardened here): succeeded steps are
  // ordered by their earliest succeeded-attempt finish time, with the
  // graph's topological order as the tie-breaker. Timestamps alone are
  // not enough — fast steps routinely finish within the same
  // millisecond, and step-state storage order is not guaranteed — while
  // execution always follows topological order, so the tie-break makes
  // the restored order (and therefore reverse compensation) exact.
  const topoIndex = new Map(topologicalOrder(definition).map((id, i) => [id, i] as const));
  const succeededAtByStep = new Map<string, number>();
  for (const attempt of attempts) {
    if (attempt.kind === "execute" && attempt.status === "succeeded") {
      const ts = (attempt.finishedAt ?? attempt.startedAt ?? attempt.createdAt).getTime();
      const prev = succeededAtByStep.get(attempt.stepId);
      if (prev === undefined || ts < prev) succeededAtByStep.set(attempt.stepId, ts);
    }
  }
  const succeededStepIds = [...stepStates.entries()]
    .filter(([, state]) => state.status === "succeeded")
    .map(([stepId]) => stepId);
  succeededStepIds.sort((a, b) => {
    const ta = succeededAtByStep.get(a);
    const tb = succeededAtByStep.get(b);
    if (ta !== undefined && tb !== undefined && ta !== tb) return ta - tb;
    return (topoIndex.get(a) ?? 0) - (topoIndex.get(b) ?? 0);
  });
  completedOrder.push(...succeededStepIds);
  // Restore condition outcomes from persisted execute attempts on resume.
  for (const attempt of attempts) {
    if (attempt.kind === "execute" && attempt.status === "succeeded" && attempt.output) {
      const result = attempt.output.result;
      if (typeof result === "boolean") conditionResults.set(attempt.stepId, result);
    }
  }

  const transitionRun = async (
    to: Parameters<typeof assertRunTransition>[1],
    patch?: { error?: { message: string } | null },
  ) => {
    const current = await repo.getRun(tenantId, runId);
    if (!current) throw new Error(`Run '${runId}' disappeared during execution.`);
    assertRunTransition(current.status, to);
    await repo.updateRunStatus(tenantId, runId, to, patch);
  };

  const setStepStatus = async (
    node: WorkflowDefinition["nodes"][number],
    to: Parameters<typeof assertStepTransition>[1],
  ) => {
    const current = stepStates.get(node.id)?.status ?? "pending";
    if (current !== to) assertStepTransition(current, to);
    const saved = await repo.recordStepStatus(tenantId, runId, node.id, node.type, to, node.label);
    if (saved) stepStates.set(node.id, saved);
  };

  // Heartbeat: at every boundary, prove this run is alive so the
  // recovery sweep (which keys off `updatedAt`) never mistakes a
  // long-running execution for a stranded one. Best-effort: a failed
  // heartbeat must not fail the run.
  const heartbeat = async (): Promise<void> => {
    await repo.touchRun(tenantId, runId).catch(() => undefined);
  };

  const cancellationRequested = async (): Promise<boolean> => {
    const fresh = await repo.getRun(tenantId, runId);
    return fresh?.cancelRequested === true;
  };

  const cancelRun = async (): Promise<ExecuteRunOutcome> => {
    await transitionRun("cancelled");
    await audit("run.cancelled");
    log.info("run.cancelled");
    return "cancelled";
  };

  const interrupted = async (): Promise<ExecuteRunOutcome> => {
    await audit("run.execution_interrupted", { reason: "shutdown_signal" });
    log.warn("run.execution_interrupted", { reason: "shutdown_signal" });
    return "interrupted";
  };

  // Run deadline: anchored at the persisted start time so a resumed run
  // keeps its original budget instead of getting a fresh one. A pending
  // run starts its clock now (queue wait is not execution time).
  const maxRunDurationMs = options.maxRunDurationMs ?? DEFAULT_MAX_RUN_DURATION_MS;
  const startedAnchor = run.status === "pending" ? now() : (run.startedAt ?? run.createdAt);
  const deadlineAt = startedAnchor.getTime() + maxRunDurationMs;
  const deadlineExceeded = (): boolean => now().getTime() > deadlineAt;
  const failByDeadline = async (): Promise<ExecuteRunOutcome> => {
    const message = `Run exceeded maximum duration of ${maxRunDurationMs}ms.`;
    await repo.updateRunStatus(tenantId, runId, "running", { error: { message } }).catch(() => null);
    await audit("run.deadline_exceeded", { maxRunDurationMs });
    log.error("run.deadline_exceeded", { maxRunDurationMs });
    return compensate();
  };

  // pending -> running (a resumed run is already running).
  if (run.status === "pending") await transitionRun("running");
  else if (run.status === "failed" || run.status === "compensating") {
    // A failed/compensating run picked up again goes straight to compensation.
    return compensate();
  }

  const nodesById = new Map(definition.nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, WorkflowEdge[]>();
  for (const node of definition.nodes) incoming.set(node.id, []);
  for (const edge of definition.edges) incoming.get(edge.to)?.push(edge);

  // A step is reachable when at least one incoming edge is "live": its
  // source succeeded and, for condition sources, the branch matches.
  // Steps with no incoming edges (triggers/roots) are always reachable.
  const isReachable = (nodeId: string): boolean => {
    const edgesIn = incoming.get(nodeId) ?? [];
    if (edgesIn.length === 0) return true;
    return edgesIn.some((edge) => {
      const sourceState = stepStates.get(edge.from)?.status;
      if (sourceState !== "succeeded") return false;
      const sourceNode = nodesById.get(edge.from);
      if (sourceNode?.type !== "condition") return true;
      if (!edge.branch) return true;
      return conditionResults.get(edge.from) === (edge.branch === "true");
    });
  };

  async function compensate(): Promise<ExecuteRunOutcome> {
    const current = await repo.getRun(tenantId, runId);
    if (!current) throw new Error(`Run '${runId}' disappeared during compensation.`);
    if (current.status === "running" || current.status === "failed") {
      await transitionRun("compensating");
    }
    // Only steps whose handler can undo something need a compensate attempt.
    const compensable = [...completedOrder].reverse().filter((stepId) => {
      const node = nodesByIdLocal(stepId);
      if (!node) return false;
      try {
        return typeof getHandler(node.type, registry).compensate === "function";
      } catch {
        return false;
      }
    });
    if (compensable.length === 0) {
      const failedRun = await repo.getRun(tenantId, runId);
      await repo.updateRunStatus(tenantId, runId, "failed", {
        error: failedRun?.error ?? { message: "Run failed with nothing to compensate." },
      });
      await audit("run.failed", { reason: "step_failure_nothing_to_compensate" });
      log.error("run.failed", { reason: "step_failure_nothing_to_compensate" });
      return "failed";
    }
    for (const stepId of compensable) {
      const node = nodesByIdLocal(stepId)!;
      const handler = getHandler(node.type, registry);
      const priorCompensations = (await repo.listStepAttempts(tenantId, runId)).filter(
        (a) => a.stepId === stepId && a.kind === "compensate",
      );
      if (priorCompensations.some((a) => a.status === "succeeded")) continue; // already undone
      const attemptNo = priorCompensations.length + 1;
      const startedAt = now();
      await repo.upsertStepAttempt(tenantId, runId, stepId, attemptNo, {
        kind: "compensate", status: "running", startedAt,
      });
      const context: StepContext = {
        runId, tenantId, stepId, attempt: attemptNo,
        config: node.config ?? {},
      };
      try {
        const result = await handler.compensate!(context);
        await repo.upsertStepAttempt(tenantId, runId, stepId, attemptNo, {
          kind: "compensate", status: "succeeded",
          output: result?.output, startedAt, finishedAt: now(),
        });
        await setStepStatus(node, "compensated");
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await repo.upsertStepAttempt(tenantId, runId, stepId, attemptNo, {
          kind: "compensate", status: "failed", error: { message }, startedAt, finishedAt: now(),
        });
        await transitionRun("failed", { error: { message: `Compensation failed for step '${stepId}': ${message}` } });
        await audit("run.failed", { reason: "compensation_failed", stepId });
        log.error("run.failed", { reason: "compensation_failed", stepId, error: message });
        return "failed";
      }
    }
    await transitionRun("compensated");
    await audit("run.compensated");
    log.info("run.compensated", { compensatedSteps: compensable.length });
    return "compensated";
  }

  function nodesByIdLocal(stepId: string) {
    return definition.nodes.find((n) => n.id === stepId);
  }

  // -- Main DAG walk ------------------------------------------------------
  for (const nodeId of topologicalOrder(definition)) {
    const node = nodesById.get(nodeId)!;
    const existing = stepStates.get(nodeId)?.status ?? "pending";

    // Resume safety: never re-run a finished step.
    if (existing === "succeeded" || existing === "skipped" || existing === "compensated") {
      continue;
    }

    if (!isReachable(nodeId)) {
      await setStepStatus(node, "skipped");
      continue;
    }

    await heartbeat();
    // Cooperative cancellation: check at the safe boundary before the step.
    if (await cancellationRequested()) return cancelRun();
    // Graceful shutdown: stop before the next step, leaving the run
    // `running` so recovery resumes it — never mark it cancelled.
    if (options.signal?.aborted) return interrupted();
    // Deadline: same safe boundary — never start a step out of budget.
    if (deadlineExceeded()) return failByDeadline();

    // An unregistered step kind is a terminal step failure, not a
    // stranded run: previously this throw escaped executeRun, leaving
    // the run `running` forever while the recovery sweep re-threw on
    // it every cycle. Fail the step, record the reason, compensate.
    let handler: ReturnType<typeof getHandler>;
    try {
      handler = getHandler(node.type, registry);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await setStepStatus(node, "running");
      await setStepStatus(node, "failed");
      await repo.updateRunStatus(tenantId, runId, "running", { error: { message } }).catch(() => null);
      await audit("run.failed", { reason: "unregistered_step_kind", stepId: nodeId });
      log.error("step.unregistered_kind", { stepId: nodeId, kind: node.type, error: message });
      return compensate();
    }
    await setStepStatus(node, "running");

    const priorAttempts = attempts.filter(
      (a) => a.stepId === nodeId && a.kind === "execute",
    ).length;
    let succeeded = false;
    let lastError: Error | null = null;

    for (let attemptNo = priorAttempts + 1; attemptNo <= policy.maxAttempts; attemptNo++) {
      if (attemptNo > priorAttempts + 1) {
        await heartbeat();
        // Check cancellation before each retry as well (contract 5.5/D7).
        if (await cancellationRequested()) return cancelRun();
        if (options.signal?.aborted) return interrupted();
        if (deadlineExceeded()) return failByDeadline();
        await sleep(computeBackoffDelayMs(attemptNo - 1, policy));
      }
      const startedAt = now();
      await repo.upsertStepAttempt(tenantId, runId, nodeId, attemptNo, {
        kind: "execute", status: "running", startedAt,
      });
      const context: StepContext = {
        runId, tenantId, stepId: nodeId, attempt: attemptNo, config: node.config ?? {},
      };
      try {
        const result = await handler.execute(context);
        await repo.upsertStepAttempt(tenantId, runId, nodeId, attemptNo, {
          kind: "execute", status: "succeeded",
          output: result?.output, startedAt, finishedAt: now(),
        });
        if (node.type === "condition" && typeof result?.output?.result === "boolean") {
          conditionResults.set(nodeId, result.output.result);
        }
        succeeded = true;
        break;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        await repo.upsertStepAttempt(tenantId, runId, nodeId, attemptNo, {
          kind: "execute", status: "failed",
          error: { message: lastError.message }, startedAt, finishedAt: now(),
        });
        log.warn("step.attempt_failed", { stepId: nodeId, attempt: attemptNo, maxAttempts: policy.maxAttempts, error: lastError });
        // Loop retries while attempts remain (backoff applied at loop top).
      }
    }

    if (succeeded) {
      await setStepStatus(node, "succeeded");
      log.info("step.succeeded", { stepId: nodeId });
      if (!completedOrder.includes(nodeId)) completedOrder.push(nodeId);
      continue;
    }

    // Terminal step failure: mark failed, record the run error, compensate.
    await setStepStatus(node, "failed");
    const message = lastError?.message ?? `Step '${nodeId}' failed.`;
    await repo.updateRunStatus(tenantId, runId, "running", { error: { message } }).catch(() => null);
    return compensate();
  }

  // Honour cancellation requested while the final step was executing
  // (integrated from the Week 2-3 audit branch): a cancel that lands
  // during the last step must not be overwritten by success.
  if (await cancellationRequested()) return cancelRun();
  await transitionRun("succeeded");
  await audit("run.succeeded");
  log.info("run.succeeded");
  return "succeeded";
}
