/**
 * Safe, SDK-free theme token resolution.
 *
 * `@opencode/theme` is an optional peer and is not installed in this
 * workspace, so token paths were verified against the OpenCode v2.6.1 host
 * binary only. Resolution walks those paths defensively and returns only
 * usable color values; callers render plain text when a role is absent.
 */

/** Structural subset of OpenTUI's `ColorInput` (string or RGBA-like object). */
export type ThemeColor =
  | string
  | {
      readonly r: number;
      readonly g: number;
      readonly b: number;
      readonly a: number;
    };

export interface ThemeRoles {
  readonly title?: ThemeColor;
  readonly body?: ThemeColor;
  readonly muted?: ThemeColor;
  readonly success?: ThemeColor;
  readonly warning?: ThemeColor;
  readonly danger?: ThemeColor;
  readonly info?: ThemeColor;
  readonly action?: ThemeColor;
  readonly actionFocused?: ThemeColor;
  readonly border?: ThemeColor;
}

/**
 * Documented semantic tokens (verified in the v2.6.1 binary). Each role lists
 * acceptable fallbacks in order; no token name is invented here.
 */
export const THEME_ROLE_PATHS: Readonly<
  Record<keyof ThemeRoles, readonly string[]>
> = {
  title: ["text.base"],
  body: ["text.base"],
  muted: ["text.muted", "text.faint"],
  success: ["text.feedback.success.base"],
  warning: ["text.feedback.warning.base"],
  danger: ["text.feedback.error.base"],
  info: ["text.feedback.info.base"],
  action: ["text.action.primary.base"],
  actionFocused: ["text.action.primary.focused", "text.action.primary.base"],
  border: ["border.base"],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  try {
    return (
      value !== null &&
      (typeof value === "object" || typeof value === "function") &&
      !Array.isArray(value)
    );
  } catch {
    // A revoked proxy can throw on Array.isArray.
    return false;
  }
}

function asThemeColor(value: unknown): ThemeColor | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    // Non-empty strings are passed through trimmed; OpenTUI owns validation
    // of the color format. Callers fall back to plain text if it is rejected.
    return trimmed === "" ? undefined : trimmed;
  }
  if (!isRecord(value)) {
    return undefined;
  }
  try {
    const r = value.r;
    const g = value.g;
    const b = value.b;
    const a = value.a;
    if (
      typeof r === "number" &&
      typeof g === "number" &&
      typeof b === "number" &&
      typeof a === "number" &&
      Number.isFinite(r) &&
      Number.isFinite(g) &&
      Number.isFinite(b) &&
      Number.isFinite(a)
    ) {
      // Snapshot the channels so a stateful getter cannot change or throw on
      // later rendering reads.
      return { r, g, b, a };
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function readPath(root: unknown, path: readonly string[]): unknown {
  let current: unknown = root;
  for (const key of path) {
    if (!isRecord(current)) {
      return undefined;
    }
    try {
      current = current[key];
    } catch {
      return undefined;
    }
  }
  return current;
}

/**
 * Resolves optional semantic roles from an unknown theme object. Missing
 * tokens, malformed values, getters that throw, and unusable inputs all yield
 * omitted roles; this function never throws and never mutates the theme.
 */
export function resolveThemeRoles(theme: unknown): ThemeRoles {
  if (!isRecord(theme)) {
    return {};
  }
  const cache = new Map<string, unknown>();
  const read = (path: string): unknown => {
    if (cache.has(path)) {
      return cache.get(path);
    }
    const value = readPath(theme, path.split("."));
    cache.set(path, value);
    return value;
  };
  const roles: Partial<Record<keyof ThemeRoles, ThemeColor>> = {};
  for (const role of Object.keys(THEME_ROLE_PATHS) as Array<
    keyof ThemeRoles
  >) {
    for (const path of THEME_ROLE_PATHS[role]) {
      const color = asThemeColor(read(path));
      if (color !== undefined) {
        roles[role] = color;
        break;
      }
    }
  }
  return roles;
}

/**
 * Converts a resolved theme color to an OpenTUI-friendly hex string.
 *
 * Non-blank strings are passed through trimmed. RGBA-like snapshots are
 * clamped to 0..1, rounded to bytes, and emitted as `#rrggbb`, or
 * `#rrggbbaa` when the alpha byte is not 255. Malformed, throwing, and
 * revoked inputs yield undefined and never throw.
 */
export function themeColorToHex(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed === "" ? undefined : trimmed;
  }
  if (!isRecord(value)) {
    return undefined;
  }
  try {
    const r = value.r;
    const g = value.g;
    const b = value.b;
    const a = value.a;
    if (
      typeof r !== "number" ||
      typeof g !== "number" ||
      typeof b !== "number" ||
      typeof a !== "number" ||
      !Number.isFinite(r) ||
      !Number.isFinite(g) ||
      !Number.isFinite(b) ||
      !Number.isFinite(a)
    ) {
      return undefined;
    }
    const toByte = (channel: number): number =>
      Math.round(Math.min(1, Math.max(0, channel)) * 255);
    const hex = (byte: number): string =>
      byte.toString(16).padStart(2, "0");
    const red = toByte(r);
    const green = toByte(g);
    const blue = toByte(b);
    const alpha = toByte(a);
    const base = `#${hex(red)}${hex(green)}${hex(blue)}`;
    return alpha === 255 ? base : `${base}${hex(alpha)}`;
  } catch {
    return undefined;
  }
}
