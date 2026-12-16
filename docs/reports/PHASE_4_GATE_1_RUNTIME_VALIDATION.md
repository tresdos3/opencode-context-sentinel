# Phase 4 Gate 1 — Runtime Validation

- Date: 2026-12-13
- Status: **PARTIAL** re-verified after the post-reset run; Gate 1 remains OPEN; see the gate4, follow-up pull, and HOME-isolated sections
- Method: the real `opencode` v2.5.1 binary on macOS, observed through tmux. No user session content was read or displayed.

## Environment

Runtime stack: OpenCode v2.5.1 on macOS, `@opencode/plugin` 2.5.1, tmux. Two runs:

| Run | Isolation | Server | Pane |
| --- | --- | --- | --- |
| gate1 | fully isolated `XDG_CONFIG`/`DATA`/`CACHE`/`STATE` | private service port 49123 | 160x45 |
| gate1b | only `XDG_DATA_HOME` and `XDG_CACHE_HOME` isolated; global CONFIG and STATE stayed in place | private server on `127.0.0.1:49125` with a throwaway `OPENCODE_PASSWORD` | 180x50 |

- In gate1b, OpenCode read the global CONFIG and wrote to the global STATE (writes observed at 13:38:48); that is how it found the user's already-running background server. The fully isolated gate1 run did not open the owner's real config or session data.
- No provider prompt and no compaction were made in either run; the authorized budget is unspent.

## Plugin loading (observed)

1. A `tui.json(c)`-only entry did not load the plugin in this build.
2. Listing the package in `opencode.json` `plugins` loaded both parts: the server log shows `loading plugin … src/index.ts`, and the TUI exposed the palette command and `/context` completion.
3. In gate1b the private server independently loaded the plugin (`plugin:…context-sentinel:loaded` key in the isolated DB), with no plugin errors.

## Runtime defect: `topItems` (found in gate1, FIXED)

In gate1, `experimental.session.contextUsage` returned **HTTP 400** with a message that `topItems` must be `>= 1`. The plugin sent `topItems: 0`. The installed type is `topItems?: number` (optional) and the protocol declares it optional, so typechecking and unit fakes could not catch this.

Remediation (owner-authorized, applied): the request now **omits `topItems`**, which is the owner's preferred fix. A regression test asserts the call input contains only `sessionID` and `includeText`. No arbitrary `1` was introduced.

Runtime re-check (fully isolated v2.5.1 server, empty session, no model call):
- `topItems` omitted -> **HTTP 200**, `window.measured: 0`, `window.limit: 0`.
- `topItems=0` and `topItems=1` in the same empty session also returned 200, so the exact trigger of the gate1 400 is context-dependent and remains unexplained. This report does not claim the 400 is fully reproduced.

What this does and does not prove: omission is valid at the type and runtime level; a non-zero measured window limit is still unverified.

## Runtime evidence

| Item | Classification | Evidence |
| --- | --- | --- |
| Plugin loading | OBSERVED | `opencode.json` plugins entry loaded server + TUI parts; gate1b isolated DB key |
| Footer indicator | OBSERVED | `ctx ?` in the bottom bar |
| Details panel | OBSERVED (one state) | Bordered panel with rows, reason, caveat, hint |
| `/context` | OBSERVED | Appears in completion and opens the panel |
| Command palette | OBSERVED | `Context Sentinel: context details` with `ctrl+g` |
| `ctrl+g` toggle | OBSERVED | Toggles open and closed; no conflict in this install |
| `Escape` dismissal | OBSERVED (does not dismiss) | Focus semantics UNVERIFIED |
| Session switching | OBSERVED gap | New session had no indicator; switching back restored `ctx ?`. A limitation, not a PASS of refresh |
| Usage events | INFERRED (high confidence) | `fallback` can only come from an ingested `session.usage.updated` event; no payload was captured |
| `Source: Unavailable` rendering | NOT CAPTURED | — |
| Real measured telemetry | UNVERIFIED | After the fix, omission returned 200 on an isolated empty session, but `window.measured`/`limit` were 0; a non-zero limit and `Source: Measured` are not yet observed |
| Estimated state | UNVERIFIED | Needs a model response with `prompt.source: estimated` |
| Compaction events | UNVERIFIED | A `/compact` attempt in gate1 was refused by the free-limit error; delivery is indistinguishable without instrumentation |
| TUI cleanup invocation | INFERRED / UNPROVEN | Host watchers stopping is not the plugin's cleanup |

## Observed panel (sanitized excerpt)

```text
╭─Context Sentinel─────────────────────────────╮
│ ctx ?                                        │
│ Context: 475 tokens (window limit unknown)    │
│ Source: Token fallback (estimate)             │
│ Confidence: Medium (estimate)                │
│ Assessment: Unknown                          │
│ Recommendation: Inspect context details      │
│ Compaction: None                             │
│ - Context usage unavailable: OpenCode did not │
│   provide enough context-window telemetry …   │
│ Derived from session token totals, not a      │
│ measured context window.                     │
│ ctrl+g toggles this panel                     │
╰──────────────────────────────────────────────╯
```

`475 tokens` is event-derived, and the window limit is unknown. The claim that the install "reports no window limit" is **not supported**.

## Reconciliation outcome

- Status reconciled from five independent subagent reviews: **PARTIAL** (not PASS, not fully BLOCKED). The owner accepted PARTIAL only; Gate 1 remains OPEN.
- The test-strategy review recommends not closing the gate on surface evidence. Measured telemetry and compaction delivery remain open items blocking release and Gate 2.

## Blocked provider states (gate1b)

- The TUI connects to the private isolated server, whose credential/account tables are empty, so the picker offers only free models ("Connect a provider for access to more models").
- The CLI `opencode models` lists 31 opencode-go models because it talks to the user's already-running background server, discovered through the real STATE.
- Without violating the constraints, there is no clean option for a provider-backed call right now; the only clean option is synthetic/test-harness validation.
- Free quota resets at 20:32 local (pinned, not re-verified).

## Security and hygiene

- No material risk found: no credentials, session IDs, prompt text, or home paths in the docs or gate temp dirs; the plugin source has no console/network/fs/persistence; `package.json` is unchanged.
- Hygiene: remove the gate temp dirs when done (they contain a throwaway service password at mode 600) and stop lingering gate processes.

## Owner decisions (2026-12-13)

- The owner accepted the report as **PARTIAL only**. Gate 1 stays OPEN; Gate 2 is NOT authorized.
- **A. `topItems`:** fixed by omission (see above), with a regression test and doc updates.
- **B. Provider-backed validation:** may be attempted only after the free-quota reset, in a genuinely isolated environment (no real CONFIG/STATE access, no real sessions, no paid calls, exactly one prompt and one compaction, no retries). It could not be attempted in this session: the quota resets at 20:32 local and the isolated server has no connected provider. No budget was spent.
- **C. Host logs:** future runs may capture narrowly scoped host logs, redacting credentials/tokens, session IDs, message contents, private paths and provider metadata, and deleting them afterwards unless a sanitized excerpt is needed.
- **D. Gate 1 exit criteria:** (1) a successful measured telemetry response with a valid window limit, (2) correct measured-source rendering, (3) a successful manual compaction lifecycle with observed plugin event delivery, (4) correct post-compaction state, (5) no stuck or stale state. Synthetic tests are supplementary only.
- **E. Recorded:** `Escape`-to-dismiss is not a Gate 1 requirement; packed-package installation belongs to Gate 3; Gate 1 is a hard prerequisite for Gate 2.

## Verification after remediation

- `npx tsc --noEmit` - PASS
- `npx vitest run` - PASS (12 files, 261 tests; one regression test added)

## Remaining blockers

- Measured telemetry with a non-zero limit, estimated state, and compaction lifecycle/delivery: blocked by the free-quota reset and the absence of an isolated provider connection. The next permitted attempt is after 20:32 local in a fully isolated environment.

## Post-reset runtime run (gate4, 2026-12-13 22:1x local; HOME not isolated)

- Environment: fully isolated `XDG_CONFIG`/`DATA`/`CACHE`/`STATE` under `/private/var/folders/.../T/opencode/gate4`; private server on `127.0.0.1:49127` with a throwaway password; TUI connected to it; plugin loaded from the working tree via the project `opencode.json` (server log `loading plugin ... src/index.ts`; no plugin errors). `HOME` was NOT isolated, so the runtime watched the real `~/.claude/CLAUDE.md` (contents not inspected). The user's real service was untouched (it was observed on `127.0.0.1:49124` during the run; port 49374 was not listening, so the earlier port figure is stale host state).
- Models and quota: free models only (12 listed; no Go provider connected); quota was available after the 20:32 reset; DB metadata shows cost 0.0 and empty credential tables.
- Budget: exactly ONE short prompt (`Reply with exactly: OK`; assistant replied `OK`) and exactly one `session.compact` call (`/compact`; host completed it with header `Compaction · 5.5K in · 100 out` and a summary). Zero retries, zero additional prompts or compactions.
- Measured telemetry (before compaction): panel `ctx 3%`, `Context: 5k / 160k (3%)`, `Source: Measured`, `Confidence: High (measured)`, `Assessment: Healthy`, `Recommendation: Continue working`, `Compaction: None`; footer `ctx 3%`; host sidebar `Context 4,960 tokens | 2% used`. So `window.limit` was 160000 (>0) and `window.measured` 4960 (>0), and `prompt.source` was not `estimated` (live is not proven).
- Post-compaction: panel `ctx 0%`, `Context: 0 / 160k (0%)`, `Source: Measured`, `Compaction: 1`, footer `ctx 0%`, no in-progress flag. **Captured before the unverified-zero remediation** (ADR-010): with the current code the same measured zero plus `compactionCount` 1 would display `ctx 0%?`, assessment Unknown, recommendation Inspect, and a Context row suffixed ` - unverified`. The excerpt is kept as the historical observation, not as current behavior.

### Criterion verdicts

1. **PASS** (measured response, non-zero limit).
2. **PASS for measured-source labelling only**: the rendering was measured with no estimate marker, but this is NOT a PASS for numeric correctness - the host 2% vs panel 3% discrepancy is unexplained (possible different denominator or metric). Defensible for the source label, not for the numbers.
3. **UNVERIFIED**: the compaction completed but plugin event delivery was NOT observed (the in-progress transient is event-only and was missed because the panel was closed; the host server log has ZERO compaction-event lines; `Compaction: 1` is ambiguous because the pull's `compactionCount` can supply it, and `session.idle` deletes the entry).
4. **PARTIAL/UNVERIFIED**: the settled state is self-consistent, but the exact measured 0 with a 160k limit is implausible next to the retained summary and was not cross-checked against the host; do not call it correct.
5. **PARTIAL/UNVERIFIED**: no stuck marker at the end, but the transition was unobserved, so "not stuck" cannot be distinguished from "events never arrived".

### Open questions (not defects)

- Our 3% (truncated 3.1%) vs host 2% cannot be explained by rounding; a 2% host value implies a different denominator or metric (H6, inferred from installed binary strings, not runtime-verified).
- Measured 4,960 -> 0 after compaction.
- A measured 0 is accepted by the adapter as "measured" (documented limitation); the display layer now marks a zero after compaction as unverified (ADR-010), which is a presentation safeguard, not a measurement fix.

### Isolation and security

- No material risk from the security review. XDG isolation held (process env, debug paths, lsof, DB all agree; no real XDG path in the gate4 log). HOME-based discovery is the only leak vector. Cleanup of the temp tree and gate processes is being done by the orchestrator after this report.

### Agents invoked

- api-specialist (measured-source contract)
- integration-tester (isolation verification)
- e2e-tester (evidence classification)
- security-auditor (privacy/isolation audit)
- test-strategist (exit-criteria assessment)
- documentation-writer (this consolidation)

Gate 1 status: PARTIAL; not submitted as PASS

Owner decisions still open:
- Authorize another isolated compaction with the panel kept open to observe event delivery.
- Accept PARTIAL.
- Investigate the 2% vs 3% discrepancy and the post-compaction 0.

## Follow-up pull (read-only, no prompt, no compaction)

- One `contextUsage` pull against an API-created empty session.
- Payload values: `steps` 0, `estimatedTotal` 5248, `window.measured` 0, `window.limit` 0, `compactionCount` 0, `throughSeq` 6, `prompt.source` `"live"`.
- H11 (measured 0 is the no-step sentinel `lastStep?.prompt ?? 0`, not an empty context): sentinel semantics are **CONFIRMED for this payload** (steps 0 with `estimatedTotal` > 0). The specifically post-compaction instance remains **INCONCLUSIVE**: this session had no compaction, and the previously compacted session no longer exists. The `limit` 0 says nothing about the earlier 160k case.

## HOME-isolated runtime (separate run, run id not recorded here; distinct from gate4 and gate6; one execution, panel kept open)

- Environment: fresh HOME plus all four XDG directories and TMPDIR under a temp gate, `env -i`, `OPENCODE_DISABLE_CLAUDE_CODE=1`, dedicated tmux socket. Caveat: the actual socket path was `/private/tmp/tmux-502`, because tmux uses `TMUX_TMPDIR`. No real CONFIG/STATE/HOME contents or sessions were accessed (verified by process env, lsof, clean logs/DB, real directory mtimes that predate the run, and a separate port).
- One manual compaction was triggered through the public `session.compact` API on the empty session. The host refused: `"Nothing to compact yet"`. The panel stayed open and was polled every second for 18 s: always `Compaction: None`, `Source: Unavailable`, `ctx ?`; `compactionCount` stayed 0. **No lifecycle event was observed.** The API returned a compaction message object, but this must NOT be cited as a successful compaction.
- Criterion 3 (successful manual compaction with observed lifecycle event delivery) remains **UNVERIFIED**. This is host behavior on an empty session plus a test-setup limitation, not a plugin defect.
- Isolation verdict from two reviewers: held with caveats (tmux socket outside the gate; the tmux server cwd references the real repo). Cleanup completed: gate processes stopped, temp tree removed, the user's default tmux socket and real service untouched.

## Verification of the current tree

- `npx tsc --noEmit` - PASS
- `npx vitest run` - PASS (14 files, 305 tests)

## Final content-bearing run (gate6, 2026-12-13 23:2x local)

Environment and isolation:
- Fresh temporary HOME, all four XDG dirs and TMPDIR under a temp gate; `env -i`; dedicated tmux socket; `OPENCODE_DISABLE_CLAUDE_CODE=1`; private server on `127.0.0.1:49129`. Isolation verified by security and integration reviews: process env fully under the gate, real CONFIG/STATE mtimes predate the run, no real session/DB/port access, real service on 49124 untouched. Caveats: the tmux server inherited the real repo as its cwd, and the tmux socket lives under `/private/tmp` (tmux uses `TMUX_TMPDIR`). Cleanup was completed after the run.

Setup and disclosure (important):
- A session was created via the public API, then one `session.shell` call ran a non-sensitive 120-line command. This call triggered ONE unintended model turn (assistant message; free model; 36 output and 38 reasoning tokens; cost 0; 5283 input tokens). Therefore the claim "no provider prompt" is NOT supported for this run: there was one unintended prompt caused by the shell API's agent continuation. It was not retried, and no other provider call was made. This is a process limitation, recorded here, not hidden.

The one compaction attempt:
- Exactly one `session.compact` call was made. The host refused it with "Nothing to compact yet". `compactionCount` stayed 0. The panel was kept open and captured every 0.25 s (100 captures): every capture showed `Compaction: None`. No `session.compaction.started/ended/failed` delivery was observed. The API returned a compaction message object, which is NOT a compaction and must not be cited as one.

Telemetry:
- Before the compaction call: pull steps 0, measured 0, limit 0, estimatedTotal 5248, throughSeq 1.
- After: pull steps 1, measured 5283, limit 160000, estimatedTotal 6369, compactionCount 0, throughSeq 19. Refreshed panel: `ctx 3%`, `Context: 5.3k / 160k (3%)`, Source Measured, Confidence High (measured), Assessment Healthy, Recommendation Continue working, Compaction None. Host footer `5.4K (3%)` (the host token figure differs slightly from the panel's rounded 5.3k).

Criterion verdicts (reconciled from three reviewers):
1. PASS - measured response with a non-zero limit (5283 / 160000), step-derived.
2. PASS for source/labels/percent - measured rendering without an estimate marker; exact numeric cross-check incomplete (host 5.4K vs panel 5.3k; the earlier host 2% vs panel 3% remains an open denominator question).
3. UNVERIFIED - the compaction did not execute; no lifecycle event observed.
4. UNVERIFIED - not exercised; there is no post-compaction state. The earlier gate4 post-compaction `measured 0` remains unexplained and uncross-checked.
5. PARTIAL - no stuck or in-progress marker in 100 captures and a self-consistent settled state, but with no compaction transition this cannot be distinguished from "events never arrived".

Overclaim corrections applied elsewhere in this document:
- The gate4 run is now described as "exactly one `session.compact` call", not "exactly one manual compaction".
- The earlier gate4 criterion 3 is now UNVERIFIED, not PARTIAL.
- The earlier gate4 criterion 2 is now marked defensible for measured-source labelling only, not for numeric correctness (2% vs 3% unexplained).
- HOME-isolated sections are labelled by run; they belong to different runs and must not be conflated.

Privacy/cleanup:
- No credentials, private messages or real-home data left the isolate. The gate workspace clone contained the user's git identity (name/email in .git config and reflog) and pre-existing node_modules .pyc files embed home paths; the gate tree, including these, was removed during cleanup. A local pty IPC token existed in the isolated state dir and was removed with it. The throwaway password appeared only in the gate wrapper and process env.

Gate 1 status: OPEN / PARTIAL. Criterion 3 requires a future authorized run in which the host actually compacts, with the panel polled at <=0.25 s and/or redacted host-log event capture.

## Final prompt+compaction run (gate7, 2026-12-13 23:4x local)

Run and budget:
- Fully HOME-isolated runtime: fresh HOME, all four XDG dirs and TMPDIR under the gate, env -i, dedicated tmux socket, OPENCODE_DISABLE_CLAUDE_CODE=1, private server on 127.0.0.1:49130.
- Exactly one prompt ("Reply with exactly: OK" -> assistant "OK") and exactly one `session.compact` call. No retries. Note: the compaction is itself an additional model call (561 output tokens); "one prompt" is not "one model call".
- Session title and model were set explicitly when the session was created, to avoid an automatic title call; whether the host made any other internal call cannot be proven.

Pre-compaction (panel):
- `ctx 2%`, `Context: 4.4k / 160k (2%)`, Source Measured, Confidence High (measured), Assessment Healthy, Recommendation Continue working, Compaction None. Footer `ctx 2%`; host sidebar `4.4K (2%)`.

During the compaction (panel captured every ~250 ms; cadence rests on the capture script, captures are untimestamped):
- 5 x `Compaction: None`; 29 x `Compaction: In progress` (one capture also shows the host spinner); then 56 x `Compaction: None`. The panel never displayed `Compaction: 1` during the capture window.
- The in-progress row is the event-only discriminator: `compactionInProgress` is set only by `session.compaction.started`. Therefore STARTED-event delivery to the plugin is observed. ENDED-event delivery is NOT: both `compaction_ended` and `compaction_failed` clear the flag, and `session.idle` deletes the entry, so the clearing is ambiguous. The later count 1 cannot be attributed to event delivery; the pull's `compactionCount` alone can supply it.

Host completion (host-side, not plugin evidence):
- Host header `Compaction · 5.0K in · 561 out` and a retained summary; the compact call exited 0 and returned a compaction message object. Completion is host-UI evidence, not an observed ended event.

Post-compaction:
- Pull: steps 0, estimatedTotal 5405, measured 0, limit 160000, compactionCount 1, throughSeq 22.
- Panel after refresh: `ctx 0%?`, `Context: 0 / 160k (0%) - unverified`, Source Measured, Confidence High (measured), Assessment Unknown, Recommendation Inspect context details, Compaction 1.
- The ADR-010 unverified-zero policy renders exactly as designed and avoids Healthy 0%.

Criterion verdicts (reconciled):
1. Measured response with non-zero limit - PASS (`4.4k / 160k`, post limit 160000).
2. Measured TUI rendering - PASS for the captured state (source/labels/percent; host agrees at 2%).
3. Successful manual compaction with observed lifecycle event delivery - PARTIAL: host completion is evidenced and started-event delivery is observed, but ended-event delivery is unverified. A counter increment alone is not proof.
4. Correct post-compaction state - PASS as a display-policy criterion (ADR-010 applied exactly); the measured 0 itself is host-sentinel behavior consistent with H11 (steps 0, estimatedTotal 5405 > 0) but H11 remains an inference from installed binary strings, not a verified contract.
5. No stuck or inconsistent state - PASS with note: the settled state has no in-progress flag and count 1, but the ~14 s window showing None after host completion is unexplained (idle-triggered pull timing), and ended vs failed vs idle deletion cannot be distinguished.

Overall: PARTIAL. Gate 1 remains OPEN unless the owner explicitly decides that "started-event delivery plus host-proven completion" satisfies criterion 3.

Isolation and privacy (two reviews):
- Isolation held with caveats: process env fully redirected; no real-home handles except the tmux server's cwd; log/DB contain only gate paths and the gate session; real CONFIG/STATE mtimes predate the run; real service on 49124 untouched. Caveats: tmux socket under /private/tmp, real PATH inherited by the TUI, and a second gate-owned loopback listener (49374) besides 49130.
- Security verdict: no material risk. The gate DB contains the test prompt, the "OK" reply, the compaction summary and token aggregates; cleanup removes them. Cleanup is performed by the orchestrator after this report.

Overclaim corrections applied:
- The host header is host-UI completion, not "event evidence".
- `Compaction: 1` is pull-sourced and is not cited as lifecycle proof.
- The capture cadence comes from the capture script, not from timestamped evidence.
- "Exactly one prompt" is accurate, but the compaction is an additional model call.
- The number of In-progress captures is 29, not 28.
- H11 is not described as verified.

Gate 1 status: OPEN / PARTIAL. Criterion 3 is the only remaining gap: ended-event delivery, or an explicit owner decision scoping criterion 3 to started-event delivery plus host-proven completion.

## Owner-scoped acceptance (ACCEPTED AS PARTIAL, 2026-12-14)

- Reduced criterion 3 scope accepted by the owner, verbatim: "Compaction started-event delivery is verified; host-side completion is verified; compaction ended-event delivery remains unverified."
- This is **not** a PASS, and it does not imply that `session.compaction.ended` was observed: ended-event delivery is **not observed**.
- Basis (gate7): exactly one prompt and one `session.compact` call (the compaction is itself an additional model call), no retries. The panel captured `Compaction: In progress` 29 times (~250 ms cadence; cadence from the capture script, captures untimestamped), which proves `session.compaction.started` was delivered to the plugin. The host header `Compaction · 5.0K in · 561 out` proves host-side completion only.
- Criterion 3 under this accepted scope: PARTIAL - started-event delivery verified; host-side completion verified; ended-event delivery unverified.
- Other criterion verdicts: 1 PASS; 2 PASS; 4 PASS as a display-policy criterion; 5 PASS with note.
- Acceptance: the owner formally ACCEPTED Gate 1 as PARTIAL on 2026-12-14, with the verbatim scope above. This is not a PASS: ended-event delivery remains unverified.

Preserved discrepancies (must stay visible):

- Ended vs failed vs idle-deletion ambiguity: both `compaction_ended` and `compaction_failed` clear the in-progress flag, and `session.idle` deletes the entry; the final `Compaction: 1` cannot be attributed to event delivery, since the pull's `compactionCount` alone can supply it.
- Pull-vs-event counter provenance: `Compaction: 1` can be supplied by the pull's `compactionCount`; it is not lifecycle proof.
- Measured-zero sentinel semantics: H11 is inferred from installed binary strings, not a verified contract.
- The unexplained ~14 s `None` window after host completion.
- The earlier host-vs-panel percentage discrepancy: host 2% vs panel 3% on the gate4 run; the gate7 run agreed at 2%.
