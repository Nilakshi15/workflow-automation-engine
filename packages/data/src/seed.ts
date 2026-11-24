import type { WorkflowRepository } from "./repository.js";

/**
 * Seeded demo tenant for local development (contract D4). The API server
 * ensures this organization + membership exist on startup in dev auth
 * mode, so the frontend can send X-Tenant-Id: demo-tenant and
 * X-User-Id: demo-user and be a verified member out of the box.
 */
export const DEMO_TENANT_ID = "demo-tenant";
export const DEMO_USER_ID = "demo-user";

export async function seedDemoTenant(repository: WorkflowRepository): Promise<void> {
  if (!(await repository.getOrganization(DEMO_TENANT_ID))) {
    await repository.createOrganization("Demo Organization", DEMO_TENANT_ID);
  }
  await repository.createMembership(DEMO_TENANT_ID, DEMO_USER_ID, "owner");
}
