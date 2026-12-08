import { Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import { loadWorkerConfig } from "@workflow/config";
import { connectWorkflowRepository } from "@workflow/data";
import { executeRun } from "./orchestrator.js";
import { recoverStaleRuns, startPeriodicRecovery, type RecoverySweepMetrics } from "./recovery.js";
import { createStructuredLogger } from "./logger.js";

const log = createStructuredLogger({ context: { service: "worker" } });

const config = loadWorkerConfig();

// BullMQ workers require maxRetriesPerRequest: null on their Redis connection.
const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });

/**
 * Run-level job payload (API Contract v1.1 Section 5.2). The API creates
 * the run record in MongoDB first, then enqueues exactly this shape; the
 * worker loads the run and its immutable published version from the data
 * layer and walks the whole DAG (see orchestrator.ts). Per-step payloads
 * are gone: the worker owns graph traversal.
 */
type RunJob = {
  runId: string;
  tenantId: string;
};

async function start(): Promise<void> {
  // MongoDB is the source of truth; connect and create indexes before
  // consuming any jobs (docs/modules/data.md).
  const { repository, close: closeMongo } = await connectWorkflowRepository(config.MONGODB_URI);

  // Restart recovery: resume runs stranded without a live job
  // (lost enqueue / crash mid-run). Non-fatal by design — a recovery
  // failure must never stop the worker from consuming new jobs.
  try {
    const recovered = await recoverStaleRuns(repository, {
      logger: log,
      maxRunDurationMs: config.RUN_DEADLINE_MS,
      concurrency: config.RECOVERY_SWEEP_CONCURRENCY,
      onMetrics: (m: RecoverySweepMetrics) => log.info("recovery.sweep_metrics", { ...m }),
    });
    if (recovered.length) {
      log.info("recovery.sweep_completed", {
        recovered: recovered.map((r) => ({ runId: r.runId, tenantId: r.tenantId, outcome: r.outcome })),
      });
    }
  } catch (error) {
    log.error("recovery.sweep_failed", { error });
  }

  // Periodic recovery: also catch runs stranded while this worker stays
  // up (lost job after enqueue, Redis flush). Non-overlapping, non-fatal.
  const stopPeriodicRecovery = startPeriodicRecovery(repository, {
    intervalMs: config.RECOVERY_SWEEP_INTERVAL_MS,
    maxRunDurationMs: config.RUN_DEADLINE_MS,
    concurrency: config.RECOVERY_SWEEP_CONCURRENCY,
    onMetrics: (m) => log.info("recovery.sweep_metrics", { ...m, periodic: true }),
    onRecovered: (results) =>
      log.info("recovery.periodic_completed", {
        recovered: results.map((r) => ({ runId: r.runId, tenantId: r.tenantId, outcome: r.outcome })),
      }),
    onError: (error) => log.error("recovery.periodic_failed", { error }),
  });

  // Graceful shutdown: SIGINT/SIGTERM aborts in-flight executions at
  // the next step boundary (runs stay `running` and resumable), then
  // the worker drains and closes cleanly.
  const shutdownController = new AbortController();

  const worker = new Worker<RunJob>(
    config.WORKFLOW_QUEUE_NAME,
    async (job: Job<RunJob>) => {
      const { runId, tenantId } = job.data;
      // executeRun is idempotent: already-terminal runs return immediately
      // and succeeded/skipped steps are never re-executed, so BullMQ
      // redelivery after a crash is safe.
      const outcome = await executeRun({ repository, runId, tenantId, logger: log, maxRunDurationMs: config.RUN_DEADLINE_MS, signal: shutdownController.signal });
      log.info("run.job_completed", { runId, tenantId, outcome });
      return { outcome };
    },
    {
      connection,
      concurrency: config.WORKER_CONCURRENCY,
      // A run may include wait steps of up to 30s each plus backoff, so the
      // job lock must comfortably outlive a whole DAG walk. BullMQ renews
      // the lock every lockRenewTime while the processor is alive, which
      // prevents false stalled-job redeliveries mid-run.
      lockDuration: 120_000,
      lockRenewTime: 30_000,
    },
  );

  worker.on("ready", () => log.info("worker.ready", { queue: config.WORKFLOW_QUEUE_NAME }));
  worker.on("failed", (job, error) => log.error("worker.job_failed", { jobId: job?.id, runId: job?.data?.runId, tenantId: job?.data?.tenantId, error }));
  worker.on("error", (error) => log.error("worker.error", { error }));

  let shuttingDown = false;
  async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    shutdownController.abort();
    stopPeriodicRecovery();
    await worker.close();
    await closeMongo();
    await connection.quit();
    process.exit(0);
  }
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((error) => {
  log.error("worker.start_failed", { error: error instanceof Error ? error : new Error(String(error)) });
  process.exit(1);
});
