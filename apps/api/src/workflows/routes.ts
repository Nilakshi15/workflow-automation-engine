import { Router } from "express";
import { validateWorkflowGraph, workflowDefinitionSchema } from "@workflow/shared";

export const workflowRouter = Router();

workflowRouter.post("/validate", (request, response) => {
  const parsed = workflowDefinitionSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({
      error: "invalid_workflow_definition",
      details: parsed.error.issues,
    });
  }

  const issues = validateWorkflowGraph(parsed.data);
  if (issues.length > 0) {
    return response.status(422).json({ valid: false, issues });
  }

  return response.status(200).json({ valid: true, nodeCount: parsed.data.nodes.length });
});
