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

export type RecoveryResult = {
  runId: string;
  tenantId: string;
  outcome: ExecuteRunOutcome | "error";
  error?: string;
};

export async function recoverStaleRuns(
  repository: WorkflowRepository,
  options: { staleAfterMs?: number; now?: () => Date } = {},
): Promise<RecoveryResult[]> {
  const staleAfterMs = options.staleAfterMs ?? 60_000;
  const now = options.now ?? (() => new Date());
  const cutoff = new Date(now().getTime() - staleAfterMs);
  const stale = await repository.listStaleRuns(cutoff);

  const results: RecoveryResult[] = [];
  for (const run of stale) {
    try {
      await repository
        .recordAuditEvent(run.tenantId, {
          actorId: "worker-recovery",
          type: "run.recovery_requested",
          subjectId: run.id,
          payload: { status: run.status, updatedAt: run.updatedAt.toISOString() },
        })
        .catch(() => null);
      const outcome = await executeRun({ repository, runId: run.id, tenantId: run.tenantId });
      results.push({ runId: run.id, tenantId: run.tenantId, outcome });
    } catch (error) {
      results.push({
        runId: run.id,
        tenantId: run.tenantId,
        outcome: "error",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return results;
}
