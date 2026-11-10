import type { StepKind } from "@workflow/shared";

export type StepGroup = "START" | "ACTIONS";

export type StepDefinition = {
  kind: StepKind;
  label: string;
  description: string;
  group: StepGroup;
  /** Glyph shown in the palette card. */
  glyph: string;
  /** CSS class that tints the palette icon. */
  iconClass: "trigger" | "app-icon" | "logic-icon" | "wait-icon" | "custom-icon";
  /** Svelte Flow node type: triggers render as input nodes, everything else as default nodes. */
  nodeType: "input" | "default";
};

/** Steps available in the palette. Each `kind` must have a registered handler in the worker. */
export const STEP_CATALOG: StepDefinition[] = [
  { kind: "trigger", label: "Trigger", description: "Start a workflow", group: "START", glyph: "↗", iconClass: "trigger", nodeType: "input" },
  { kind: "http_request", label: "HTTP request", description: "Call an external API", group: "ACTIONS", glyph: "▦", iconClass: "app-icon", nodeType: "default" },
  { kind: "condition", label: "Condition", description: "Branch on a rule", group: "ACTIONS", glyph: "⑂", iconClass: "logic-icon", nodeType: "default" },
  { kind: "wait", label: "Wait", description: "Pause for a duration", group: "ACTIONS", glyph: "◷", iconClass: "wait-icon", nodeType: "default" },
  { kind: "custom_task", label: "Custom task", description: "Run a registered action", group: "ACTIONS", glyph: "⌘", iconClass: "custom-icon", nodeType: "default" },
];
