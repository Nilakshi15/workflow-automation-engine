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
  {
    kind: "trigger",
    label: "Trigger",
    description: "Start a workflow run",
    group: "START",
    glyph: "↗",
    iconClass: "trigger",
    nodeType: "input",
  },
  {
    kind: "http_request",
    label: "HTTP request",
    description: "Call an external endpoint",
    group: "ACTIONS",
    glyph: "▦",
    iconClass: "app-icon",
    nodeType: "default",
  },
  {
    kind: "condition",
    label: "Condition",
    description: "Branch execution logic",
    group: "ACTIONS",
    glyph: "⑂",
    iconClass: "logic-icon",
    nodeType: "default",
  },
  {
    kind: "wait",
    label: "Wait delay",
    description: "Pause for milliseconds",
    group: "ACTIONS",
    glyph: "◷",
    iconClass: "wait-icon",
    nodeType: "default",
  },
  {
    kind: "custom_task",
    label: "Custom task",
    description: "Run registered task handler",
    group: "ACTIONS",
    glyph: "⌘",
    iconClass: "custom-icon",
    nodeType: "default",
  },
];

export function getDefaultConfig(kind: StepKind): Record<string, unknown> {
  switch (kind) {
    case "trigger":
      return { event: "manual" };
    case "http_request":
      return {
        method: "GET",
        url: "https://api.example.com/data",
        mockStatus: 200,
        shouldFail: false,
        failureMessage: "Simulated HTTP error",
        compensateShouldFail: false,
      };
    case "condition":
      return {
        result: true,
        expression: "context.status === 'valid'",
      };
    case "wait":
      return {
        durationMs: 1000,
      };
    case "custom_task":
      return {
        taskName: "order_task",
        shouldFail: false,
        failureMessage: "Simulated task failure",
        compensateShouldFail: false,
      };
    default:
      return {};
  }
}
