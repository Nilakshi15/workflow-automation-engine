import express, { type NextFunction, type Request, type Response } from "express";
import { InMemoryWorkflowRepository } from "@workflow/data";
import { sendError } from "./http.js";
import { createRunsRouter, createWorkflowRouter, type ApiDependencies } from "./workflows/routes.js";

/**
 * Create the Express app. Dependencies are injectable for tests: by
 * default an in-memory repository and a logging enqueue are used, while
 * server.ts injects the MongoDB repository and the real BullMQ queue.
 */
export function createApp(deps?: Partial<ApiDependencies> & { corsOrigin?: string }) {
  const dependencies: ApiDependencies = {
    repository: deps?.repository ?? new InMemoryWorkflowRepository(),
    enqueueRun:
      deps?.enqueueRun ??
      (async ({ runId, tenantId }) => {
        console.log(`Enqueued run ${runId} for tenant ${tenantId} (in-memory dev mode)`);
      }),
    authMode: deps?.authMode ?? "header",
  };

  const allowedOrigins = (deps?.corsOrigin ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  const app = express();
  app.disable("x-powered-by");

  if (allowedOrigins.length > 0) {
    app.use((request, response, next) => {
      const origin = request.header("origin");
      if (origin && (allowedOrigins.includes("*") || allowedOrigins.includes(origin))) {
        response.setHeader("Access-Control-Allow-Origin", allowedOrigins.includes("*") ? "*" : origin);
        response.setHeader("Vary", "Origin");
        response.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
        response.setHeader(
          "Access-Control-Allow-Headers",
          "Content-Type, X-Tenant-Id, X-User-Id, Authorization, Idempotency-Key",
        );
      }
      if (request.method === "OPTIONS") {
        response.status(204).end();
        return;
      }
      next();
    });
  }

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

  app.use((_request, response) => {
    sendError(response, 404, "not_found", "API route not found.");
  });

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    if (
      error instanceof SyntaxError &&
      "status" in error &&
      (error as { status?: number }).status === 400
    ) {
      sendError(response, 400, "invalid_request", "Malformed JSON request body.");
      return;
    }
    console.error(`Unhandled API error: ${error instanceof Error ? error.message : String(error)}`);
    sendError(response, 500, "internal_error", "An unexpected internal error occurred.");
  });

  return app;
}
