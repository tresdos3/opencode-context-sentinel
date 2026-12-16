#!/usr/bin/env node
/**
 * Applies decision D7 to an npm audit JSON report.
 *
 * - critical: always fails;
 * - high: fails unless every high package and advisory is named by a signed,
 *   unexpired exception (with a review date, a signature reference and a
 *   maximum 90-day validity) in the register;
 * - moderate/low: reported, not gated (their dispositions live in the
 *   register and release reports).
 *
 * An audit report that is not a real npm audit payload (for example a network
 * error object) fails with exit 2 instead of passing vacuously.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";

const DAY_MS = 86_400_000;
const MAX_VALIDITY_DAYS = 90;

const [auditPath, registerPath = "docs/reports/security-exceptions.json"] =
  process.argv.slice(2);
if (auditPath === undefined) {
  console.error("usage: audit-policy.mjs <audit.json> [exceptions.json]");
  process.exit(2);
}

const parseDay = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return undefined;
  }
  const time = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(time)) return undefined;
  return new Date(time).toISOString().slice(0, 10) === value ? time : undefined;
};

let audit;
try {
  audit = JSON.parse(readFileSync(auditPath, "utf8"));
} catch (error) {
  console.error("audit policy: unreadable audit report", String(error));
  process.exit(2);
}

const summary = audit?.metadata?.vulnerabilities;
if (
  typeof audit?.auditReportVersion !== "number" ||
  audit?.error !== undefined ||
  audit?.vulnerabilities === null ||
  typeof audit?.vulnerabilities !== "object" ||
  summary === null ||
  typeof summary !== "object" ||
  typeof summary.total !== "number"
) {
  console.error(
    "audit policy: invalid audit report (expected npm audit --json with metadata.vulnerabilities.total)",
  );
  process.exit(2);
}

const entries = Object.values(audit.vulnerabilities);
if (typeof summary.total === "number" && summary.total !== entries.length) {
  console.error(
    "audit policy: inconsistent audit report (metadata total does not match entries)",
  );
  process.exit(2);
}
const critical = entries.filter((entry) => entry.severity === "critical");
if (critical.length > 0) {
  console.error(
    "audit policy: production critical",
    critical.map((entry) => entry.name),
  );
  process.exit(1);
}

const high = entries.filter((entry) => entry.severity === "high");
if (high.length === 0) {
  console.log("audit policy: no production critical/high");
  process.exit(0);
}

/** Advisory identifiers a high entry carries (GHSA when available). */
const advisoryIds = (entry) => {
  const ids = new Set();
  for (const via of entry.via ?? []) {
    if (typeof via === "string") {
      ids.add(`pkg:${via}`);
      continue;
    }
    const url = typeof via?.url === "string" ? via.url : "";
    const ghsa = url.match(/GHSA-[a-z0-9-]+/i)?.[0]?.toUpperCase();
    ids.add(ghsa ?? `title:${via?.title ?? "unknown"}`);
  }
  return [...ids];
};

let register = { exceptions: [] };
try {
  register = JSON.parse(readFileSync(registerPath, "utf8"));
} catch {
  // A missing or unreadable register means no exception can cover a high.
}

const now = new Date();
const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
const problems = [];

for (const entry of high) {
  const ids = advisoryIds(entry);
  const candidates = (register?.exceptions ?? []).filter(
    (exception) => exception.package === entry.name,
  );
  const accepted = candidates.find((exception) => {
    if (exception.signed !== true) return false;
    if (typeof exception.signature !== "string" || exception.signature.length === 0) return false;
    if (typeof exception.documentSha256 !== "string" || !/^[0-9a-f]{64}$/.test(exception.documentSha256)) return false;    // The signature must cover the exact document blob. Document paths are
    // resolved against the register's directory (or used as-is when absolute),
    // never against the process working directory.
    if (typeof exception.document !== "string" || exception.document.length === 0) {
      return false;
    }
    try {
      const documentPath = isAbsolute(exception.document)
        ? exception.document
        : resolve(dirname(registerPath), exception.document);
      const actual = createHash("sha256")
        .update(readFileSync(documentPath))
        .digest("hex");
      if (actual !== exception.documentSha256) return false;
    } catch {
      return false;
    }
    const signedAt = parseDay(exception.signedAt);
    const expires = parseDay(exception.expires);
    const review = parseDay(exception.review);
    if (signedAt === undefined || expires === undefined || review === undefined) return false;
    if (signedAt > today) return false;
    if (expires <= signedAt) return false;
    if (expires < today || review < today) return false;
    if (expires - signedAt > MAX_VALIDITY_DAYS * DAY_MS) return false;
    const listed = new Set(
      (Array.isArray(exception.advisories) ? exception.advisories : []).map((id) =>
        String(id).toUpperCase(),
      ),
    );
    return ids.length > 0 && ids.every((id) => listed.has(id.toUpperCase()));
  });
  if (accepted === undefined) {
    problems.push(`${entry.name}: ${ids.join(", ")}`);
  }
}

if (problems.length > 0) {
  console.error(
    "audit policy: production high without a signed, unexpired, advisory-matched exception:",
    problems,
  );
  process.exit(1);
}

const moderate = entries.filter((entry) => entry.severity === "moderate");
console.log(
  `audit policy: ${high.length} production high covered by a signed exception; ${moderate.length} moderate reported (see dispositions)`,
);
