import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { connectWorkflowRepository, InMemoryWorkflowRepository, type WorkflowRepository } from "@workflow/data";
import { createApp } from "./app.js";
import { config } from "./config.js";

/**
 * Production-style startup: MongoDB repository (source of truth) plus a
 * BullMQ queue that receives run-level { runId, tenantId } jobs
 * (contract Section 5.2). If MongoDB is unreachable (e.g. Docker not
 * started), fall back to the in-memory repository with a loud warning so
 * the API still serves validate/CRUD locally — runs then stay in-process.
 */
async function start(): Promise<void> {
  let repository: WorkflowRepository;
  try {
    const connected = await connectWorkflowRepository(config.MONGODB_URI);
    repository = connected.repository;
    console.log("Connected to MongoDB; workflow repository ready.");
  } catch (error) {
    console.warn(
      `MongoDB unavailable (${error instanceof Error ? error.message : String(error)}); ` +
        "falling back to in-memory repository. Start Docker Compose for persistence.",
    );
    repository = new InMemoryWorkflowRepository();
  }

  const queueName = process.env.WORKFLOW_QUEUE_NAME ?? "workflow-runs";
  const connection = new Redis(process.env.REDIS_URL ?? config.REDIS_URL, { maxRetriesPerRequest: null });
  const queue = new Queue(queueName, { connection });

  const app = createApp({
    repository,
    enqueueRun: async ({ runId, tenantId }) => {
      // jobId = runId makes a repeated enqueue of the same run a no-op.
      await queue.add("run", { runId, tenantId }, { jobId: runId, attempts: 1 });
    },
  });

  app.listen(config.PORT, () => {
    console.log(`Workflow API listening on port ${config.PORT}`);
  });
}

start().catch((error) => {
  console.error(`API failed to start: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
