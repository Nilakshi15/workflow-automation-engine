import { Queue } from "bullmq";
import { Redis } from "ioredis";
import {
  connectWorkflowRepository,
  InMemoryWorkflowRepository,
  seedDemoData,
  seedDemoTenant,
  type WorkflowRepository,
} from "@workflow/data";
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
  let closeMongo: (() => Promise<void>) | null = null;
  try {
    const connected = await connectWorkflowRepository(config.MONGODB_URI);
    repository = connected.repository;
    closeMongo = connected.close;
    console.log("Connected to MongoDB; workflow repository ready.");
  } catch (error) {
    console.warn(
      `MongoDB unavailable (${error instanceof Error ? error.message : String(error)}); ` +
        "falling back to in-memory repository. Start Docker Compose for persistence.",
    );
    repository = new InMemoryWorkflowRepository();
  }

  const queueName = config.WORKFLOW_QUEUE_NAME;
  const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
  connection.on("error", (error) => {
    console.warn(`Redis connection warning: ${error.message}`);
  });
  const queue = new Queue(queueName, { connection });

  // Contract D4 dev auth: require membership-checked tenant headers and
  // seed the demo tenant/user (plus demo workflows/runs unless disabled).
  // AUTH_MODE=header disables membership checks (trusted X-Tenant-Id).
  if (config.AUTH_MODE === "dev") {
    if (config.SEED_DEMO_DATA === "true") {
      await seedDemoData(repository);
    } else {
      await seedDemoTenant(repository);
    }
  }

  const app = createApp({
    authMode: config.AUTH_MODE,
    corsOrigin: config.CORS_ORIGIN,
    repository,
    enqueueRun: async ({ runId, tenantId }) => {
      // jobId = runId makes a repeated enqueue of the same run a no-op.
      await queue.add("run", { runId, tenantId }, {
        jobId: runId,
        attempts: 1,
        // Redis hygiene: MongoDB is the source of truth for runs, so
        // finished jobs only need to linger briefly for debugging —
        // without retention, completed job hashes accumulate forever.
        removeOnComplete: { count: 1_000, age: 24 * 3_600 },
        removeOnFail: { count: 5_000, age: 7 * 24 * 3_600 },
      });
    },
  });

  const server = app.listen(config.PORT, () => {
    console.log(`Workflow API listening on port ${config.PORT}`);
  });

  let shuttingDown = false;
  async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await queue.close().catch(() => undefined);
    await connection.quit().catch(() => undefined);
    await closeMongo?.().catch(() => undefined);
    process.exit(0);
  }
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((error) => {
  console.error(`API failed to start: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
