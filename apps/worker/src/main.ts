import { Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import { loadWorkerConfig } from "@workflow/config";
import { connectWorkflowRepository } from "@workflow/data";
import { executeRun } from "./orchestrator.js";
import { recoverStaleRuns, startPeriodicRecovery } from "./recovery.js";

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
  // consuming any jobs (docs/DATA_MODEL.md).
  const { repository, close: closeMongo } = await connectWorkflowRepository(config.MONGODB_URI);

  // Restart recovery: resume runs stranded without a live job
  // (lost enqueue / crash mid-run). Non-fatal by design — a recovery
  // failure must never stop the worker from consuming new jobs.
  try {
    const recovered = await recoverStaleRuns(repository);
    if (recovered.length) {
      console.log(`Recovery sweep resumed ${recovered.length} stale run(s): ` +
        recovered.map((r) => `${r.runId}=${r.outcome}`).join(", "));
    }
  } catch (error) {
    console.error("Recovery sweep failed (continuing):", error);
  }

  // Periodic recovery: also catch runs stranded while this worker stays
  // up (lost job after enqueue, Redis flush). Non-overlapping, non-fatal.
  const stopPeriodicRecovery = startPeriodicRecovery(repository, {
    intervalMs: config.RECOVERY_SWEEP_INTERVAL_MS,
    onRecovered: (results) =>
      console.log(`Periodic recovery resumed ${results.length} stale run(s): ` +
        results.map((r) => `${r.runId}=${r.outcome}`).join(", ")),
    onError: (error) => console.error("Periodic recovery sweep failed (continuing):", error),
  });

  const worker = new Worker<RunJob>(
    config.WORKFLOW_QUEUE_NAME,
    async (job: Job<RunJob>) => {
      const { runId, tenantId } = job.data;
      // executeRun is idempotent: already-terminal runs return immediately
      // and succeeded/skipped steps are never re-executed, so BullMQ
      // redelivery after a crash is safe.
      const outcome = await executeRun({ repository, runId, tenantId });
      console.log(`Run ${runId} (tenant ${tenantId}) finished with outcome: ${outcome}`);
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

  worker.on("ready", () => console.log(`Worker listening on queue '${config.WORKFLOW_QUEUE_NAME}'`));
  worker.on("failed", (job, error) => console.error(`Job ${job?.id} failed: ${error.message}`));
  worker.on("error", (error) => console.error(`Worker error: ${error.message}`));

  async function shutdown() {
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
  console.error(`Worker failed to start: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
