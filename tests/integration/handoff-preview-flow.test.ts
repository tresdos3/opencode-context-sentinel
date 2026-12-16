import { describe, expect, it } from "vitest";
import {
  buildHandoffProvenance,
  createHandoffPreview,
  reduceHandoffDialog,
} from "../../src/application/handoff-preview";
import type { ContextSnapshot } from "../../src/domain/context";

const OBSERVED_AT = 1_700_000_000_000;
const OBSERVED_AT_ISO = "2023-11-14T22:13:20.000Z";
const SESSION_ID = "ses_integration_SECRET_ID";

const measured: ContextSnapshot = {
  sessionId: SESSION_ID,
  observedAt: OBSERVED_AT,
  usedTokens: 120_000,
  contextLimit: 200_000,
  source: "measured",
};

describe("handoff preview flow", () => {
  it("carries a measured snapshot through provenance, preview, edit and confirm", () => {
    const provenance = buildHandoffProvenance(measured);
    expect(provenance.status.source).toBe("measured");
    expect(provenance.status.indicator).toBe("ctx 60%");
    expect(provenance.rows.find((row) => row.label === "Context")?.value).toBe(
      "120k / 200k (60%)",
    );
    expect(provenance.caveat).toBeUndefined();

    const preview = createHandoffPreview({ objective: "Ship Gate 2", snapshot: measured });
    const generated = preview.state().generated;
    expect(generated).toContain("## Objective\nShip Gate 2");
    expect(generated).toContain(
      "ctx 60% · Healthy · Continue working · source: Measured",
    );

    const edited = `${generated.trimEnd()}\n\n- Follow-up: verify the Gate 2 suite.`;
    const editedState = preview.edit(edited);
    expect(editedState.current).toBe(edited);
    expect(editedState.modified).toBe(true);

    const outcome = reduceHandoffDialog(preview, "confirm");
    expect(outcome.close).toBe(true);
    expect(outcome.preview.status).toBe("confirmed");
    expect(outcome.confirmed).toBe(edited);
    expect(outcome.toast?.variant).toBe("info");

    expect(outcome.confirmed).not.toContain(SESSION_ID);
    expect(outcome.confirmed).not.toContain(String(OBSERVED_AT));
    expect(outcome.confirmed).not.toContain(OBSERVED_AT_ISO);
  });
});
