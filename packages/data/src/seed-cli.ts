import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectWorkflowRepository } from "./mongo.js";
import { seedDemoData } from "./seed.js";

/**
 * Standalone CLI to seed MongoDB with the demonstration tenant, workflows,
 * published versions, and sample execution runs. Safe to run repeatedly.
 */
async function main(): Promise<void> {
  const mongodbUri =
    process.env.MONGODB_URI ?? "mongodb://localhost:27017/workflow_engine?replicaSet=rs0";
  const { repository, close } = await connectWorkflowRepository(mongodbUri);
  try {
    const summary = await seedDemoData(repository);
    console.log(
      `Seeded tenant '${summary.tenantId}': +${summary.workflowsCreated} workflows (${summary.totalWorkflows} total), ` +
        `+${summary.runsCreated} runs (${summary.totalRuns} total).`,
    );
  } finally {
    await close();
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main().catch((error) => {
    console.error(`Demo seed failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
