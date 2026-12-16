# Phase 4 Gate 1 — Anomaly Investigation

- Date: 2026-12-13
- Status: **Gate 1 remains OPEN.** Investigation only; no source, test or existing documentation was changed.
- Scope: consolidation of four read-only reviews. No provider prompt or compaction was run for this document, and no plugin lifecycle event delivery is claimed.
- Reconciliation (2026-12-13): the owner later approved the shared percent formatter and the unverified-zero display policy; both are now implemented and tested (ADR-010). Notes below distinguish the original proposals from what was implemented.
- Labels: **observed** (captured at runtime or read from source), **SDK/type fact** (installed types or binary strings), **inference** (hypothesis), **unverified** (not checked).

## Environment

OpenCode v2.5.1 with isolated XDG directories but a **shared HOME**, as recorded in `docs/reports/PHASE_4_GATE_1_RUNTIME_VALIDATION.md` (gate4 section): exactly one free-model prompt and one manual compaction. Evidence figures:

- Pre-compaction: `usedTokens` 4,960, `contextLimit` 160,000; panel/footer 3%; host sidebar 2%.
- Assistant message tokens: input 3,549 + cache read 1,408 + output 3 = 4,960.
- Post-compaction: measured 0, limit 160,000; panel 0%; `Compaction: 1`.

## Anomaly 1 — Plugin 3% vs host sidebar 2%

### Observed facts

- The plugin ratio is exactly 4,960 / 160,000 = 0.031, truncated to 3% (`src/application/context-status.ts:105-114`, `Math.floor` at :113; `src/domain/evaluator.ts:30-41`).
- Rounding cannot explain 2%: both floor and round of 3.1 give 3.

### Code path and SDK contract

- Installed-binary source strings (read-only extraction from OpenCode v2.5.1) show the host sidebar computes: numerator = input + output + reasoning + cache.read + cache.write of the last assistant message after the last completed compaction; denominator = `model.limit.context` only; percent = `Math.round(numerator / denominator * 100)`. It does **not** use `limit.input` or an effective window.
- The same strings show `contextUsage`: measured = last step's prompt = input + cache.read + cache.write (excludes output/reasoning), default 0; limit = `min(limit.context, limit.input)` when both exist; reserve = limit − compactionTrigger.
- SDK/type facts: `window.measured/limit/reserve/compactionTrigger` are `NonNegativeInt` with no semantic doc comments (`session-context-usage.d.ts`); `Model.Info.limit` is `{ context: required, input?: }`.

### Hypotheses

- **H6 (most likely, high confidence):** the host divides by raw `limit.context` (~200k) while the plugin divides by the effective `min(context, input)` = 160k.
- **H7 (alternative, medium):** the TUI model entry differs from the server registry entry.

### Evidence

- For the same 4,960 numerator under `Math.round`, a host 2% implies a denominator in (198,400, 330,667]; 200,000 gives 2.48 → 2%.
- Refuted: rounding alone (H3); host excluding cache read (H8; the host code includes it); reserve-adjusted window (H9; would give 4%); effective 160k in the host (H10; would give 3%).
- H6 is an inference from binary strings, not a runtime-verified fact. H7 is unverified.

### Defect assessment

No defect demonstrated. The two percentages use different denominators (H6, inferred from binary strings, not runtime-verified) and are not comparable; no code change is proposed. Documentation should state the distinction.

### Proposed regression tests (not written)

- Truncation: 4,960 / 160,000 → 3%.
- Threshold-alignment sweep: displayed percentage vs evaluator level at 70% and 85%.
- Gate 1 fixture rows: 5k / 160k → 3%.

### Is another runtime test necessary?

Only to confirm H6: in one session, capture the sidebar model entry's `limit.context`/`limit.input` and the full `contextUsage` window fields. No prompt is needed.

## Anomaly 2 — Measured 4,960 → 0 after compaction

### Observed facts

- Post-compaction panel: `0 / 160k (0%)`, Source Measured, `Compaction: 1`, no in-progress flag.
- The host retained a ~394-character summary.

### Code path and SDK contract

- `src/adapters/opencode/context-usage.ts:29-31` prefers `measured` over `estimatedTotal` (0 is not nullish).
- `src/domain/evaluator.ts:13-19,30-41` treats 0 as usable → utilization 0 → Healthy.
- `src/application/context-telemetry.ts:115-118` no-downgrade guard covers only `undefined`, so 0 overwrites 4,960; `throughSeq` then advances (`src/application/telemetry-store.ts:352-374` rejects only a lower sequence).
- SDK facts from installed-binary strings: measured = `lastStep?.prompt ?? 0`; a step exists only for an assistant message whose prompt > 0; `estimatedTotal` still allocates pending parts (including the summary) when there is no step; after compaction the host sidebar's own selector skips messages before the last completed compaction, so the host shows no context row until a new assistant message.

### Hypotheses

- **H11 (most likely, high confidence):** 0 is a no-step sentinel for the new post-compaction epoch, not an empty context.
- **H12:** `estimatedTotal` was still > 0 and was hidden by preferring `measured`.
- Ranked alternatives: stale snapshot (less plausible); genuine empty measurement (least plausible).

### Evidence

- The SDK contract only says `NonNegativeInt`, so 0 is legal but semantically undefined.
- H11 and H12 are inferences from binary strings; the pull payload was not captured, so both remain unverified.

### Defect assessment

The adapter mapping is faithful and a true zero is a valid state. The product concern is that the UI showed Healthy 0% after compaction, which can mislead. **Implemented (owner-approved, ADR-010):** at the status layer, `src/application/context-status.ts` treats a measured `usedTokens` 0 (or a resolved utilization of 0) with `compactionCount` > 0 as an "unverified zero": a healthy assessment becomes Unknown/Inspect with exactly one `unverified_zero_after_compaction` reason, indicator `ctx 0%?` (or `ctx ?` when utilization is unresolved), and a ` - unverified` Context-row suffix, while a true zero without compaction stays healthy end-to-end and the snapshot is never mutated. The alternative (prefer `estimatedTotal` when `measured` is 0 and `compactionCount` > 0) was **not** implemented: it would substitute an estimate for a measurement. H11 remains an inference, so this is conservative display behavior, not proof of the sentinel.

### Proposed regression tests (not written)

- Zero overwrites stored 4,960 and advances `throughSeq`.
- Zero after idle.
- True zero remains healthy end-to-end.
- Pull-only count ambiguity.
- Sentinel policy tests (now written: `tests/unit/context-status.test.ts` and `tests/unit/context-status-hardening.test.ts` cover the override, the true zero, stronger signals, and the epsilon limit).

### Is another runtime test necessary?

Yes: a follow-up pull (no prompt) capturing `steps.length`, `estimatedTotal`, `window.measured`, `compactionCount` and `throughSeq` after compaction and after a later response. It could confirm H11/H12 and is cheaper than another compaction.

**Follow-up (2026-12-13):** one read-only pull on an API-created empty session returned `steps` 0, `estimatedTotal` 5248, `window.measured` 0, `window.limit` 0, `compactionCount` 0, `throughSeq` 6, `prompt.source` "live". This is consistent with H11's sentinel semantics for this payload, but it does not confirm the post-compaction instance: that session had no compaction and the previously compacted session no longer exists. H12 remains unverified.

## Anomaly 3 — Compaction counter without observed events

### Observed facts

- The panel displayed `Compaction: 1`.
- No event delivery was observed; the host log had zero compaction-event lines.

### Code path and SDK contract

- `src/application/context-telemetry.ts:123-129` merges `Math.max(pulled, stored, eventCount)`; `src/application/telemetry-store.ts` stores it.
- `snapshot()` surfaces the event count only when the stored snapshot has none (`telemetry-store.ts:345-347`).
- Only `compaction_ended` increments the event counter (`telemetry-store.ts:315-318`); `session.idle` deletes the entry (`telemetry-store.ts:262-265`).
- SDK fact: `contextUsage.compactionCount` is the number of completed compaction records in the host DB, so pull and event are delivery-channel differences.

### Hypotheses

- **H14:** after the merge, provenance is lost; the displayed value cannot say whether it came from a pull, a stored pull or an event.
- No hypothesis is needed for the counter itself: an event count cannot produce 1 without an event.

### Evidence

- Yes, the displayed count can increment from the pull alone (or a stored pull), and `session.idle` can erase an event-only count. This is consistent with the observed value and the zero event lines; the channel used at that moment is unverified.

### Defect assessment

No defect; it is an observability limitation. Document `Compaction` as a merged lower bound, not proof of event delivery.

### Proposed regression tests (not written)

- Pull-only vs event-only produce the same row.
- Idle drops an event-only count; a later pull restores it.
- Wiring `started` → `ended` → `failed` transitions (`In progress` → 1 → 1).

### Is another runtime test necessary?

Yes, for criterion 3: keep the panel open during an authorized compaction, or capture redacted host logs.

## HOME isolation

- Verdict: **risks to address (low-moderate)**.
- Observed: HOME was shared; the runtime watched the real `~/.claude/CLAUDE.md` (contents never inspected). No credential, session or write exposure was found.
- Inference: with an empty isolated CONFIG, the documented fallback makes instruction injection plausible and unprovable; if that file was loaded, its text would have been sent to the free-model provider. This is not proof that it was loaded.
- Next run should isolate HOME too: `env -i` with HOME, all four XDG directories and TMPDIR under the gate directory, a fresh tmux socket, `OPENCODE_DISABLE_CLAUDE_CODE=1`, no copied credentials, and pre-flight checks (process env, lsof for real-home handles, listening ports, zero real-path/instruction-file references in logs, mtime checks).
- Follow-up (2026-12-13): a later run implemented this setup. Isolation held with caveats: the tmux socket was actually `/private/tmp/tmux-502` (tmux uses `TMUX_TMPDIR`), and the tmux server cwd references the real repo. No real CONFIG/STATE/HOME contents or sessions were accessed. Details in `docs/reports/PHASE_4_GATE_1_RUNTIME_VALIDATION.md`.
- Full details and cleanup/redaction rules are in the security report.

## Minor evaluator inconsistency (resolved)

The evaluator's reason detail used to format with `(u * 100).toFixed(0)` (rounds; `src/domain/evaluator.ts:99,114,131`) while the indicator truncated (`src/application/context-status.ts:105-114`). At `u = 0.6999` the level was Healthy but the detail said 70% while the indicator said 69%. **Resolved (owner-approved, ADR-010):** both now use the shared truncating `formatPercent` from `src/domain/percent.ts` (1e-9 epsilon). Documented limit: within ~1e-11 of a threshold the display can show the threshold while the assessment uses the exact value (`0.6999999999999998` displays 70% and is Healthy).

## Agent contributions

- api-specialist — telemetry semantics.
- typescript-specialist — percent/zero/counter code paths.
- test-strategist — gaps and proposed tests.
- security-auditor — HOME isolation.
