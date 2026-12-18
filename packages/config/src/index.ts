import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

// Load the repository-root .env regardless of which workspace the process starts in.
// (npm workspace scripts run with the workspace directory as cwd, so plain `dotenv/config`
// would miss a root-level .env file.)
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
dotenv.config({ path: path.join(repoRoot, ".env"), quiet: true });

const baseEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  MONGODB_URI: z.string().url().default("mongodb://localhost:27017/workflow_engine?replicaSet=rs0"),
  REDIS_URL: z.string().url().default("redis://localhost:6379"),
  WORKFLOW_QUEUE_NAME: z.string().min(1).default("workflow-runs"),
});

const apiEnvSchema = baseEnvSchema.extend({
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  AUTH_MODE: z.enum(["dev", "header"]).default("dev"),
  CORS_ORIGIN: z.string().optional(),
  SEED_DEMO_DATA: z.enum(["true", "false"]).default("true"),
});

const workerEnvSchema = baseEnvSchema.extend({
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
  // How often the worker re-sweeps for stranded runs while it stays up.
  RECOVERY_SWEEP_INTERVAL_MS: z.coerce.number().int().min(1_000).max(3_600_000).default(60_000),
  // Maximum wall-clock duration of a single run before it compensates and ends.
  RUN_DEADLINE_MS: z.coerce.number().int().min(1_000).max(86_400_000).default(600_000),
  // How many stale runs the recovery sweep resumes in parallel.
  RECOVERY_SWEEP_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(4),
});

export type ApiConfig = z.infer<typeof apiEnvSchema>;
export type WorkerConfig = z.infer<typeof workerEnvSchema>;

export function loadApiConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  return apiEnvSchema.parse(env);
}

export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  return workerEnvSchema.parse(env);
}
