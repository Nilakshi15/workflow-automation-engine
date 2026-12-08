import { z } from "zod";
import { workflowDefinitionSchema, workflowDraftSchema, RUN_STATUSES, STEP_STATUSES, ATTEMPT_STATUSES } from "@workflow/shared";

/**
 * Zod schemas for the persisted documents in docs/modules/data.md (Member 4).
 * The repository validates definitions with the shared graph contract on
 * writes; these schemas validate full documents on reads from MongoDB so a
 * corrupt or hand-edited document fails loudly instead of propagating.
 */

export const runStatusSchema = z.enum(RUN_STATUSES);
export const stepStatusSchema = z.enum(STEP_STATUSES);
export const attemptStatusSchema = z.enum(ATTEMPT_STATUSES);
export const attemptKindSchema = z.enum(["execute", "compensate"]);

const id = z.string().min(1);
const tenantId = z.string().min(1);

export const organizationSchema = z.object({
  id,
  name: z.string().min(1).max(200),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export const membershipSchema = z.object({
  id,
  tenantId,
  userId: id,
  role: z.enum(["owner", "member"]),
  createdAt: z.coerce.date(),
});

export const workflowDocSchema = z.object({
  id,
  tenantId,
  name: z.string().min(1).max(200),
  draft: workflowDraftSchema,
  latestVersion: z.number().int().min(0),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export const workflowVersionDocSchema = z.object({
  id,
  tenantId,
  workflowId: id,
  version: z.number().int().min(1),
  definition: workflowDefinitionSchema,
  publishedAt: z.coerce.date(),
  publishedBy: id,
});

export const runDocSchema = z.object({
  id,
  tenantId,
  workflowId: id,
  version: z.number().int().min(1),
  status: runStatusSchema,
  idempotencyKey: z.string().min(1).max(200),
  cancelRequested: z.boolean(),
  error: z.object({ message: z.string() }).nullable(),
  startedAt: z.coerce.date().optional(),
  finishedAt: z.coerce.date().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export const stepAttemptDocSchema = z.object({
  id,
  tenantId,
  runId: id,
  stepId: id,
  kind: attemptKindSchema,
  attempt: z.number().int().min(1),
  status: attemptStatusSchema,
  output: z.record(z.string(), z.unknown()).optional(),
  error: z.object({ message: z.string() }).optional(),
  startedAt: z.coerce.date().optional(),
  finishedAt: z.coerce.date().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export const stepStateDocSchema = z.object({
  id,
  tenantId,
  runId: id,
  stepId: id,
  stepKind: z.string().min(1),
  label: z.string().optional(),
  status: stepStatusSchema,
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export const auditEventDocSchema = z.object({
  id,
  tenantId,
  actorId: id,
  type: z.string().min(1).max(100),
  subjectId: id,
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.coerce.date(),
});
