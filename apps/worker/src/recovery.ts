/**
 * Restart recovery (Member 3, Week 4).
 *
 * A run can be stranded in `pending`/`running`/`compensating` when its
 * BullMQ job is lost: Redis flushed between run-create and enqueue,
 * worker killed after the job was consumed but before it finished, or
 * the API restarted mid-enqueue. MongoDB is the source of truth, so on
 * startup the worker sweeps for runs that have been untouched for a
 * while and resumes them. `executeRun` is idempotent (terminal runs
 * return immediately; succeeded/skipped steps are never re-executed),
 * so recovering a run whose job later arrives anyway is safe.
 */
import type { WorkflowRepository } from "@workflow/data";
import { executeRun, type ExecuteRunOutcome } from "./orchestrator.js";
import type { StructuredLogger } from "./logger.js";

export type RecoveryResult = {
  runId: string;
  tenantId: string;
  outcome: ExecuteRunOutcome | "error";
  error?: string;
};

/** Summary of one sweep, for logs/metrics: how the backlog fared. */
export interface RecoverySweepMetrics {
  /** Stale runs found by this sweep. */
  total: number;
  /** Counts keyed by outcome (succeeded / compensated / error / ...). */
  byOutcome: Record<string, number>;
  /** Wall-clock duration of the sweep itself, in milliseconds. */
  durationMs: number;
}

export function summarizeRecovery(results: RecoveryResult[], durationMs: number): RecoverySweepMetrics {
  const byOutcome: Record<string, number> = {};
  for (const r of results) byOutcome[r.outcome] = (byOutcome[r.outcome] ?? 0) + 1;
  return { total: results.length, byOutcome, durationMs };
}

export async function recoverStaleRuns(
  repository: WorkflowRepository,
  options: {
    staleAfterMs?: number;
    now?: () => Date;
    logger?: StructuredLogger;
    maxRunDurationMs?: number;
    /**
     * How many stale runs to resume in parallel. After an outage the
     * backlog can be large; resuming strictly one-by-one makes the
     * sweep itself the bottleneck, while unbounded parallelism would
     * stampede the database. Default 4, minimum 1 (sequential).
     * Results are always returned in stale-list order.
     */
    concurrency?: number;
    /** Called once per sweep with backlog metrics (logs/dashboards). */
    onMetrics?: (metrics: RecoverySweepMetrics) => void;
  } = {},
): Promise<RecoveryResult[]> {
  const staleAfterMs = options.staleAfterMs ?? 60_000;
  const now = options.now ?? (() => new Date());
  const cutoff = new Date(now().getTime() - staleAfterMs);
  const stale = await repository.listStaleRuns(cutoff);
  const concurrency = Math.max(1, Math.min(Math.floor(options.concurrency ?? 4), 32));

  const recoverOne = async (run: (typeof stale)[number]): Promise<RecoveryResult> => {
    try {
      await repository
        .recordAuditEvent(run.tenantId, {
          actorId: "worker-recovery",
          type: "run.recovery_requested",
          subjectId: run.id,
          payload: { status: run.status, updatedAt: run.updatedAt.toISOString() },
        })
        .catch(() => null);
      const outcome = await executeRun({ repository, runId: run.id, tenantId: run.tenantId, logger: options.logger, maxRunDurationMs: options.maxRunDurationMs });
      return { runId: run.id, tenantId: run.tenantId, outcome };
    } catch (error) {
      return {
        runId: run.id,
        tenantId: run.tenantId,
        outcome: "error",
        error: error instanceof Error ? error.message : String(error),
      };
    }
  };

  // Bounded worker pool: `concurrency` lanes pull from the stale list;
  // each result lands at its original index, so ordering is stable.
  const sweepStartedAt = Date.now();
  const results: RecoveryResult[] = new Array(stale.length);
  let nextIndex = 0;
  const lanes = Array.from({ length: Math.min(concurrency, stale.length) }, async () => {
    while (nextIndex < stale.length) {
      const index = nextIndex++;
      results[index] = await recoverOne(stale[index]);
    }
  });
  await Promise.all(lanes);
  options.onMetrics?.(summarizeRecovery(results, Date.now() - sweepStartedAt));
  return results;
}

/**
 * Periodic recovery: the startup sweep only helps across restarts, but a
 * run can also be stranded while the worker stays up (job lost after
 * enqueue, Redis flushed mid-flight). Runs `recoverStaleRuns` on an
 * interval; sweeps never overlap (a slow sweep skips the next tick
 * instead of piling up), and failures are logged, never thrown — the
 * sweep must not take the worker down. Returns a stop function.
 */
export function startPeriodicRecovery(
  repository: WorkflowRepository,
  options: {
    intervalMs?: number;
    staleAfterMs?: number;
    maxRunDurationMs?: number;
    concurrency?: number;
    onMetrics?: (metrics: RecoverySweepMetrics) => void;
    onError?: (error: unknown) => void;
    onRecovered?: (results: RecoveryResult[]) => void;
  } = {},
): () => void {
  const intervalMs = options.intervalMs ?? 60_000;
  let sweeping = false;
  const timer = setInterval(() => {
    if (sweeping) return; // skip tick: previous sweep still running
    sweeping = true;
    recoverStaleRuns(repository, {
      staleAfterMs: options.staleAfterMs,
      maxRunDurationMs: options.maxRunDurationMs,
      concurrency: options.concurrency,
      onMetrics: options.onMetrics,
    })
      .then((results) => {
        if (results.length) options.onRecovered?.(results);
      })
      .catch((error) => options.onError?.(error))
      .finally(() => {
        sweeping = false;
      });
  }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
