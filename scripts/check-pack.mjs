#!/usr/bin/env node
/**
 * Asserts that the packed artifact is exactly the runtime surface:
 * package.json, README.md, SECURITY.md, LICENSE, every .ts/.tsx file under
 * src/, and every path declared in package.json `exports`.
 *
 * Fails on any dev-only file, a missing export target, a test-like file under
 * src/, or an install-time lifecycle script (preinstall/install/postinstall/
 * prepare). Size is printed but not asserted: metadata edits change it
 * harmlessly, while the inventory is what matters.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ALWAYS_SHIPPED = ["LICENSE", "README.md", "SECURITY.md", "package.json"];
const FORBIDDEN_PREFIXES = /^(tests|docs|\.opencode|templates|skills)\//;
const FORBIDDEN_FILES = new Set([
  "opencode.jsonc",
  "package-lock.json",
  "tsconfig.json",
  "vitest.config.ts",
]);
const DEV_ONLY_SOURCE = /(\.test\.|\.spec\.|\.fixture\.|\/__tests__\/)/;
const FORBIDDEN_SCRIPTS = ["preinstall", "install", "postinstall", "prepare"];

function listSourceFiles(dir = join(ROOT, "src")) {
  return readdirSync(dir, { recursive: true })
    .map((entry) => join("src", String(entry)).replaceAll("\\", "/"))
    .filter((entry) => entry.endsWith(".ts") || entry.endsWith(".tsx"))
    .sort();
}

function exportTargets(manifest) {
  const targets = [];
  const walk = (value) => {
    if (typeof value === "string") {
      targets.push(value.replace(/^\.\//, ""));
      return;
    }
    if (value !== null && typeof value === "object") {
      for (const nested of Object.values(value)) {
        walk(nested);
      }
    }
  };
  walk(manifest.exports ?? {});
  return targets;
}

const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const lifecycle = FORBIDDEN_SCRIPTS.filter((name) => manifest.scripts?.[name] !== undefined);
const targets = exportTargets(manifest);
// Decision D6: exactly the two public entrypoints, no "./package.json".
const exportKeys = Object.keys(manifest.exports ?? {}).sort();
const expectedExportKeys = [".", "./tui"];
const exportKeysOk =
  exportKeys.length === expectedExportKeys.length &&
  exportKeys.every((key, index) => key === expectedExportKeys[index]);

const raw = execFileSync(
  "npm",
  ["pack", "--dry-run", "--json", "--ignore-scripts"],
  { cwd: ROOT, encoding: "utf8" },
);
const [{ files, size }] = JSON.parse(raw);
const actual = files.map((file) => file.path).sort();
const sources = listSourceFiles();
const expected = [...new Set([...ALWAYS_SHIPPED, ...sources, ...targets])].sort();

const missing = expected.filter((path) => !actual.includes(path));
const unexpected = actual.filter((path) => !expected.includes(path));
const forbidden = actual.filter(
  (path) => FORBIDDEN_PREFIXES.test(path) || FORBIDDEN_FILES.has(path),
);
const devSource = sources.filter((path) => DEV_ONLY_SOURCE.test(path));
const absentTargets = targets.filter((target) => !actual.includes(target));

if (
  missing.length > 0 ||
  unexpected.length > 0 ||
  forbidden.length > 0 ||
  devSource.length > 0 ||
  absentTargets.length > 0 ||
  lifecycle.length > 0 ||
  !exportKeysOk
) {
  console.error("pack validation failed", {
    missing,
    unexpected,
    forbidden,
    devSource,
    absentTargets,
    lifecycle,
    exportKeys: exportKeysOk ? undefined : exportKeys,
  });
  process.exit(1);
}

console.log(`pack ok: ${actual.length} files, ${size} bytes`);
