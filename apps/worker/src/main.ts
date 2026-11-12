import { Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import { loadWorkerConfig } from "@workflow/config";
import { getHandler } from "./handlers.js";
import { computeBackoffDelayMs, shouldRetry, DEFAULT_RETRY_POLICY } from "./backoff.js";

const config = loadWorkerConfig();

// BullMQ workers require maxRetriesPerRequest: null on their Redis connection.
const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });

type StepJob = {
  runId: string;
  tenantId: string;
  stepId: string;
  kind: string;
  config?: Record<string, unknown>;
};

/**
 * Consumes step jobs and runs them through the registered-handler registry
 * (see handlers.ts). State transitions follow state.ts and retries follow
 * backoff.ts. Persistence of runs/attempts in MongoDB lands in Week 3
 * (see docs/DATA_MODEL.md); until then the worker proves the queue wiring,
 * the handler contract, and the retry schedule.
 *
 * Note for Member 2: when the API enqueues step jobs (Week 3), set the
 * BullMQ job options `attempts` and `backoff` from DEFAULT_RETRY_POLICY so
 * the queue schedule matches computeBackoffDelayMs().
 */
const worker = new Worker<StepJob>(
  config.WORKFLOW_QUEUE_NAME,
  async (job: Job<StepJob>) => {
    const { runId, tenantId, stepId, kind } = job.data;
    const handler = getHandler(kind);
    try {
      return await handler.execute({
        runId,
        tenantId,
        stepId,
        attempt: job.attemptsMade + 1,
        config: job.data.config ?? {},
      });
    } catch (error) {
      // Log the retry decision here so a failing step is observable even
      // before run/attempt persistence exists. BullMQ performs the actual
      // retry; this message must agree with backoff.ts, which is the
      // single source of truth for the schedule.
      const attempt = job.attemptsMade + 1;
      const willRetry = shouldRetry(attempt, DEFAULT_RETRY_POLICY);
      const delayMs = computeBackoffDelayMs(attempt, DEFAULT_RETRY_POLICY);
      console.error(
        `Step job ${job.id} (run ${runId}, step ${stepId}, attempt ${attempt}) failed: ` +
          `${error instanceof Error ? error.message : String(error)}. ` +
          (willRetry ? `Will retry after ~${delayMs}ms.` : "No retries left; run should compensate."),
      );
      throw error;
    }
  },
  { connection, concurrency: config.WORKER_CONCURRENCY },
);

worker.on("ready", () => console.log(`Worker listening on queue '${config.WORKFLOW_QUEUE_NAME}'`));
worker.on("failed", (job, error) => console.error(`Job ${job?.id} failed: ${error.message}`));
worker.on("error", (error) => console.error(`Worker error: ${error.message}`));

async function shutdown() {
  await worker.close();
  await connection.quit();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
