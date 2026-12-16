import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SCRIPT = join(ROOT, "scripts/audit-policy.mjs");
const GHSA = "GHSA-mhqm-9wj8-w7r4";

const HIGH_AUDIT = {
  auditReportVersion: 2,
  metadata: { vulnerabilities: { total: 1 } },
  vulnerabilities: {
    tar: {
      name: "tar",
      severity: "high",
      via: [{ url: `https://github.com/advisories/${GHSA}` }],
    },
  },
};

const dirs: string[] = [];
const DAY_MS = 86_400_000;
const MAX_VALIDITY_DAYS = 90;

/** ISO date offset from today, so fixtures never expire. */
function isoDay(offset: number): string {
  return new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);
}

/** ISO date offset from a fixed base timestamp, keeping multi-date math exact. */
function isoFrom(baseMs: number, offset: number): string {
  return new Date(baseMs + offset * DAY_MS).toISOString().slice(0, 10);
}

const FIXED_NOW_ISO = "2027-02-25T12:00:00Z";
const FIXED_TODAY_MS = Date.parse("2027-02-25T00:00:00Z");

/**
 * Preload module that pins the child script's clock to FIXED_NOW_ISO so the
 * impossible-date fixtures are deterministic on any calendar day.
 */
const FIXED_CLOCK_PRELOAD = `data:text/javascript,${encodeURIComponent(`
const RealDate = Date;
const fixed = Date.parse(${JSON.stringify(FIXED_NOW_ISO)});
class FixedDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) {
      super(fixed);
    } else {
      super(...args);
    }
  }
  static now() {
    return fixed;
  }
}
globalThis.Date = FixedDate;
`)}`;

function impossibleSignedAtFixture(): {
  signedAt: string;
  expires: string;
  review: string;
} {
  // "2026-11-31" rolls to 2026-12-01; the validity window is derived from it.
  const rolledMs = Date.parse("2026-12-01T00:00:00Z");
  return {
    signedAt: "2026-11-31",
    expires: isoFrom(rolledMs, MAX_VALIDITY_DAYS - 1),
    review: isoFrom(FIXED_TODAY_MS, 30),
  };
}

function impossibleExpiresFixture(): {
  signedAt: string;
  expires: string;
  review: string;
} {
  return {
    signedAt: isoFrom(FIXED_TODAY_MS, 0),
    // Non-leap February rolls "2027-02-29" to 2027-03-01.
    expires: "2027-02-29",
    review: isoFrom(FIXED_TODAY_MS, 30),
  };
}

function impossibleReviewFixture(): {
  signedAt: string;
  expires: string;
  review: string;
} {
  return {
    signedAt: isoFrom(FIXED_TODAY_MS, 0),
    expires: isoFrom(FIXED_TODAY_MS, 60),
    // Non-leap February rolls "2027-02-29" to 2027-03-01.
    review: "2027-02-29",
  };
}

function fixtureDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "audit-policy-"));
  dirs.push(dir);
  return dir;
}

interface RegisterOptions {
  signed?: boolean;
  expires?: string;
  review?: string;
  signedAt?: string;
  document?: string;
  documentContent?: string | null;
  documentSha256?: string;
  advisories?: string[];
}

function writeFixture(options: RegisterOptions = {}): {
  audit: string;
  register: string;
} {
  const dir = fixtureDir();
  const documentName = options.document ?? "EXC.md";
  const content = options.documentContent ?? "# Exception\n";
  if (documentName.length > 0 && options.documentContent !== null) {
    writeFileSync(join(dir, documentName), content);
  }
  const register = {
    exceptions: [
      {
        package: "tar",
        signed: options.signed ?? true,
        signature: "test-signature",
        signedAt: options.signedAt ?? isoDay(-1),
        expires: options.expires ?? isoDay(60),
        review: options.review ?? isoDay(30),
        document: documentName,
        documentSha256:
          options.documentSha256 ??
          createHash("sha256").update(content).digest("hex"),
        advisories: options.advisories ?? [GHSA],
      },
    ],
  };
  const audit = join(dir, "audit.json");
  const registerPath = join(dir, "register.json");
  writeFileSync(audit, JSON.stringify(HIGH_AUDIT));
  writeFileSync(registerPath, JSON.stringify(register));
  return { audit, register: registerPath };
}

function run(audit: string, register: string, cwd: string): number {
  try {
    execFileSync(process.execPath, [SCRIPT, audit, register], {
      cwd,
      stdio: "pipe",
    });
    return 0;
  } catch (error) {
    return (error as { status?: number }).status ?? -1;
  }
}

function runWithFixedClock(audit: string, register: string, cwd: string): number {
  try {
    execFileSync(
      process.execPath,
      ["--import", FIXED_CLOCK_PRELOAD, SCRIPT, audit, register],
      { cwd, stdio: "pipe" },
    );
    return 0;
  } catch (error) {
    return (error as { status?: number }).status ?? -1;
  }
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("audit policy exit codes", () => {
  it("accepts a signed, valid exception", () => {
    const { audit, register } = writeFixture();
    expect(run(audit, register, ROOT)).toBe(0);
  });

  it("resolves the document from an unrelated working directory", () => {
    const { audit, register } = writeFixture();
    expect(run(audit, register, tmpdir())).toBe(0);
  });

  it("rejects an unsigned exception", () => {
    const { audit, register } = writeFixture({ signed: false });
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects an incorrect document hash", () => {
    const { audit, register } = writeFixture({ documentSha256: "0".repeat(64) });
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects an expired exception", () => {
    const { audit, register } = writeFixture({ expires: "2020-01-01" });
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects a missing exception document", () => {
    const { audit, register } = writeFixture({ documentContent: null });
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("matches a string-via advisory case-insensitively", () => {
    const dir = fixtureDir();
    const audit = join(dir, "audit.json");
    writeFileSync(
      audit,
      JSON.stringify({
        ...HIGH_AUDIT,
        vulnerabilities: {
          tar: { name: "tar", severity: "high", via: ["some-pkg"] },
        },
      }),
    );
    const { register } = writeFixture({ advisories: ["pkg:some-pkg"] });
    expect(run(audit, register, tmpdir())).toBe(0);
  });

  it("rejects a signed exception that names no document", () => {
    const { audit, register } = writeFixture({ document: "" });
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects a signed exception that lists no advisories", () => {
    const { audit, register } = writeFixture({ advisories: [] });
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects a null register instead of throwing", () => {
    const { audit, register } = writeFixture();
    writeFileSync(register, "null");
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects a non-array advisory list", () => {
    const { audit, register } = writeFixture();
    const data = JSON.parse(readFileSync(register, "utf8"));
    data.exceptions[0].advisories = "GHSA-mhqm-9wj8-w7r4";
    writeFileSync(register, JSON.stringify(data));
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects a high entry that carries no advisory ids", () => {
    const dir = fixtureDir();
    const audit = join(dir, "audit.json");
    writeFileSync(
      audit,
      JSON.stringify({
        ...HIGH_AUDIT,
        vulnerabilities: { tar: { name: "tar", severity: "high", via: [] } },
      }),
    );
    const { register } = writeFixture();
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects a signed exception that omits the document key", () => {
    const { audit, register } = writeFixture();
    const data = JSON.parse(readFileSync(register, "utf8"));
    delete data.exceptions[0].document;
    writeFileSync(register, JSON.stringify(data));
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects a truncated audit report instead of passing vacuously", () => {
    const dir = fixtureDir();
    const audit = join(dir, "audit.json");
    writeFileSync(
      audit,
      JSON.stringify({
        auditReportVersion: 2,
        metadata: { vulnerabilities: { total: 5 } },
      }),
    );
    const { register } = writeFixture();
    expect(run(audit, register, ROOT)).toBe(2);
  });

  it("rejects an audit report whose total contradicts its entries", () => {
    const dir = fixtureDir();
    const audit = join(dir, "audit.json");
    writeFileSync(
      audit,
      JSON.stringify({ ...HIGH_AUDIT, metadata: { vulnerabilities: { total: 5 } } }),
    );
    const { register } = writeFixture();
    expect(run(audit, register, ROOT)).toBe(2);
  });

  it("fails closed on an invalid audit report", () => {
    const dir = fixtureDir();
    const audit = join(dir, "audit.json");
    writeFileSync(audit, JSON.stringify({ message: "registry unavailable" }));
    const { register } = writeFixture();
    expect(run(audit, register, ROOT)).toBe(2);
  });

  it("rejects a future signedAt", () => {
    const base = Date.now();
    const { audit, register } = writeFixture({
      signedAt: isoFrom(base, 2),
      expires: isoFrom(base, 60),
      review: isoFrom(base, 30),
    });
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects a malformed signedAt", () => {
    const { audit, register } = writeFixture({ signedAt: "2026-1-01" });
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects a non-date signedAt", () => {
    const { audit, register } = writeFixture({ signedAt: "not-a-date" });
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects an impossible signedAt calendar date that would pass if rolled over", () => {
    const { audit, register } = writeFixture(impossibleSignedAtFixture());
    expect(runWithFixedClock(audit, register, ROOT)).toBe(1);
  });

  it("rejects a malformed expires date", () => {
    const { audit, register } = writeFixture({ expires: "not-a-date" });
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects an impossible expires calendar date within an otherwise-valid window", () => {
    const { audit, register } = writeFixture(impossibleExpiresFixture());
    expect(runWithFixedClock(audit, register, ROOT)).toBe(1);
  });

  it("rejects an impossible review calendar date", () => {
    const { audit, register } = writeFixture(impossibleReviewFixture());
    expect(runWithFixedClock(audit, register, ROOT)).toBe(1);
  });

  it("rejects expires equal to signedAt", () => {
    const base = Date.now();
    const { audit, register } = writeFixture({
      signedAt: isoFrom(base, 0),
      expires: isoFrom(base, 0),
      review: isoFrom(base, 30),
    });
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects expires earlier than signedAt", () => {
    const base = Date.now();
    const { audit, register } = writeFixture({
      signedAt: isoFrom(base, 5),
      expires: isoFrom(base, 3),
      review: isoFrom(base, 30),
    });
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("accepts an exactly 90-day valid duration", () => {
    const base = Date.now();
    const { audit, register } = writeFixture({
      signedAt: isoFrom(base, -1),
      expires: isoFrom(base, 89),
      review: isoFrom(base, 30),
    });
    expect(run(audit, register, ROOT)).toBe(0);
  });

  it("rejects a 91-day duration", () => {
    const base = Date.now();
    const { audit, register } = writeFixture({
      signedAt: isoFrom(base, -1),
      expires: isoFrom(base, 90),
      review: isoFrom(base, 30),
    });
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("accepts signedAt equal to today with a valid duration", () => {
    const base = Date.now();
    const { audit, register } = writeFixture({
      signedAt: isoFrom(base, 0),
      expires: isoFrom(base, 60),
      review: isoFrom(base, 30),
    });
    expect(run(audit, register, ROOT)).toBe(0);
  });

  it("rejects an explicit critical severity with consistent metadata total", () => {
    const dir = fixtureDir();
    const audit = join(dir, "audit.json");
    writeFileSync(
      audit,
      JSON.stringify({
        auditReportVersion: 2,
        metadata: { vulnerabilities: { total: 1 } },
        vulnerabilities: {
          tar: {
            name: "tar",
            severity: "critical",
            via: [{ url: `https://github.com/advisories/${GHSA}` }],
          },
        },
      }),
    );
    const { register } = writeFixture();
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects an uncovered high with a well-formed exception for a different advisory", () => {
    const { audit, register } = writeFixture({
      advisories: ["GHSA-aaaa-bbbb-cccc"],
    });
    expect(run(audit, register, ROOT)).toBe(1);
  });

  it("rejects an uncovered high with a well-formed exception for a different package", () => {
    const dir = fixtureDir();
    const audit = join(dir, "audit.json");
    writeFileSync(
      audit,
      JSON.stringify({
        auditReportVersion: 2,
        metadata: { vulnerabilities: { total: 1 } },
        vulnerabilities: {
          lodash: {
            name: "lodash",
            severity: "high",
            via: [{ url: `https://github.com/advisories/${GHSA}` }],
          },
        },
      }),
    );
    const { register } = writeFixture();
    expect(run(audit, register, ROOT)).toBe(1);
  });
});
