import { Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import { loadWorkerConfig } from "@workflow/config";
import { getHandler } from "./handlers.js";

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
 * Consumes step jobs. Persistence, retry policy, and compensation are implemented in Week 3;
 * for now the worker proves the queue wiring and the registered-handler contract.
 */
const worker = new Worker<StepJob>(
  config.WORKFLOW_QUEUE_NAME,
  async (job: Job<StepJob>) => {
    const { runId, tenantId, stepId, kind } = job.data;
    const handler = getHandler(kind);
    return handler.execute({
      runId,
      tenantId,
      stepId,
      attempt: job.attemptsMade + 1,
      config: job.data.config ?? {},
    });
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
