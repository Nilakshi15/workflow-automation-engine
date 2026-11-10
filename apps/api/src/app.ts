import express from "express";
import { workflowRouter } from "./workflows/routes.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "256kb" }));
  app.use("/api/workflows", workflowRouter);

  app.get("/health/live", (_request, response) => {
    response.status(200).json({ status: "ok" });
  });

  app.get("/health/ready", (_request, response) => {
    // Readiness will include MongoDB and Redis checks once those connections are added.
    response.status(200).json({ status: "ready" });
  });

  return app;
}
