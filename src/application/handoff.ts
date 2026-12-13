import type { ContextSnapshot } from "../domain/context";

export interface HandoffInput {
  objective: string;
  status: string;
  decisions?: string[];
  completed?: string[];
  files?: string[];
  blockers?: string[];
  nextSteps?: string[];
  snapshot?: ContextSnapshot;
}

export function createHandoff(input: HandoffInput): string {
  const list = (items?: string[]) =>
    items?.length ? items.map((item) => `- ${item}`).join("\n") : "- None provided";

  return [
    "# Session Handoff",
    "",
    "## Objective",
    input.objective || "Not specified",
    "",
    "## Current status",
    input.status || "Not specified",
    "",
    "## Decisions and constraints",
    list(input.decisions),
    "",
    "## Completed work",
    list(input.completed),
    "",
    "## Relevant files",
    list(input.files),
    "",
    "## Blockers",
    list(input.blockers),
    "",
    "## Next steps",
    list(input.nextSteps),
    "",
    "## Session metadata",
    input.snapshot
      ? `- Session: ${input.snapshot.sessionId}\n- Observed: ${new Date(input.snapshot.observedAt).toISOString()}`
      : "- No session metadata supplied",
    "",
  ].join("\n");
}
