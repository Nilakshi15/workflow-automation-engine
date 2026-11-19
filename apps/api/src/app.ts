import express from "express";
import { InMemoryWorkflowRepository } from "@workflow/data";
import { createRunsRouter, createWorkflowRouter, type ApiDependencies } from "./workflows/routes.js";

/**
 * Create the Express app. Dependencies are injectable for tests: by
 * default an in-memory repository and a logging enqueue are used, while
 * server.ts injects the MongoDB repository and the real BullMQ queue.
 */
export function createApp(deps?: Partial<ApiDependencies>) {
  const dependencies: ApiDependencies = {
    repository: deps?.repository ?? new InMemoryWorkflowRepository(),
    enqueueRun:
      deps?.enqueueRun ??
      (async ({ runId, tenantId }) => {
        console.log(`Enqueued run ${runId} for tenant ${tenantId} (in-memory dev mode)`);
      }),
    authMode: deps?.authMode ?? "header",
  };

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "256kb" }));
  app.use("/api/workflows", createWorkflowRouter(dependencies));
  app.use("/api/runs", createRunsRouter(dependencies));

  app.get("/health/live", (_request, response) => {
    response.status(200).json({ status: "ok" });
  });

  app.get("/health/ready", async (_request, response) => {
    // Real readiness: the API is ready only when its source of truth
    // (the workflow repository / MongoDB) answers a ping. Liveness
    // above stays unconditional so orchestrators can restart us.
    const storeOk = await dependencies.repository.ping().catch(() => false);
    if (storeOk) {
      response.status(200).json({ status: "ready", checks: { store: "ok" } });
    } else {
      response.status(503).json({ status: "not_ready", checks: { store: "unreachable" } });
    }
  });

  return app;
}
