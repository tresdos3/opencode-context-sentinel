import { describe, expect, it } from "vitest";
import {
  THEME_ROLE_PATHS,
  resolveThemeRoles,
  themeColorToHex,
} from "../../src/application/theme-roles";

function fullTheme(): Record<string, unknown> {
  return {
    text: {
      base: "#base",
      muted: "#muted",
      faint: "#faint",
      feedback: {
        success: { base: "#success" },
        warning: { base: "#warning" },
        error: { base: "#error" },
        info: { base: "#info" },
      },
      action: { primary: { base: "#action", focused: "#focused" } },
    },
    border: { base: "#border" },
  };
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

describe("resolveThemeRoles", () => {
  it("resolves all documented roles from the documented paths", () => {
    expect(Object.keys(THEME_ROLE_PATHS).sort()).toStrictEqual([
      "action",
      "actionFocused",
      "body",
      "border",
      "danger",
      "info",
      "muted",
      "success",
      "title",
      "warning",
    ]);
    expect(THEME_ROLE_PATHS.title).toStrictEqual(["text.base"]);
    expect(THEME_ROLE_PATHS.body).toStrictEqual(["text.base"]);
    expect(THEME_ROLE_PATHS.muted).toStrictEqual(["text.muted", "text.faint"]);
    expect(THEME_ROLE_PATHS.actionFocused).toStrictEqual([
      "text.action.primary.focused",
      "text.action.primary.base",
    ]);

    expect(resolveThemeRoles(fullTheme())).toStrictEqual({
      title: "#base",
      body: "#base",
      muted: "#muted",
      success: "#success",
      warning: "#warning",
      danger: "#error",
      info: "#info",
      action: "#action",
      actionFocused: "#focused",
      border: "#border",
    });
  });

  it("falls back to text.faint for muted and action.primary.base for actionFocused", () => {
    expect(resolveThemeRoles({ text: { faint: "#faint" } })).toStrictEqual({
      muted: "#faint",
    });
    expect(
      resolveThemeRoles({
        text: { action: { primary: { base: "#base" } } },
      }),
    ).toStrictEqual({
      action: "#base",
      actionFocused: "#base",
    });
    expect(
      resolveThemeRoles({
        text: {
          muted: "#muted",
          faint: "#faint",
          action: { primary: { base: "#base", focused: "#focused" } },
        },
      }),
    ).toStrictEqual({
      muted: "#muted",
      action: "#base",
      actionFocused: "#focused",
    });
    expect(
      resolveThemeRoles({
        text: { muted: "   ", faint: "#faint" },
      }),
    ).toStrictEqual({ muted: "#faint" });
    expect(
      resolveThemeRoles({
        text: { action: { primary: { focused: "", base: "#base" } } },
      }),
    ).toStrictEqual({ action: "#base", actionFocused: "#base" });
  });

  it("maps title and body to the same text.base value and invents no absent roles", () => {
    const result = resolveThemeRoles({ text: { base: "#abc" } });
    expect(result).toStrictEqual({ title: "#abc", body: "#abc" });
    expect("muted" in result).toBe(false);
    expect("success" in result).toBe(false);

    const borderOnly = resolveThemeRoles({ border: { base: "#border" } });
    expect(borderOnly).toStrictEqual({ border: "#border" });
    expect(Object.keys(borderOnly)).toStrictEqual(["border"]);
    expect(resolveThemeRoles({})).toStrictEqual({});
  });

  it("accepts RGBA-like color objects with finite numeric channels", () => {
    const color = { r: 0.1, g: 0.2, b: 0.3, a: 1 };
    const border = { r: 0, g: 0, b: 0, a: 1 };
    expect(
      resolveThemeRoles({ text: { base: color }, border: { base: border } }),
    ).toStrictEqual({
      title: color,
      body: color,
      border,
    });
  });

  it("trims non-blank color strings", () => {
    expect(
      resolveThemeRoles({
        text: {
          base: "  #abc  ",
          muted: "\t#muted\n",
        },
        border: { base: " #border " },
      }),
    ).toStrictEqual({
      title: "#abc",
      body: "#abc",
      muted: "#muted",
      border: "#border",
    });
  });

  it("snapshots stateful getter colors so later reads cannot throw", () => {
    const reads = { r: 0, g: 0, b: 0, a: 0 };
    const hostileColor = {
      get r() {
        reads.r += 1;
        if (reads.r > 1) throw new Error("r getter changed");
        return 0.1;
      },
      get g() {
        reads.g += 1;
        if (reads.g > 1) throw new Error("g getter changed");
        return 0.2;
      },
      get b() {
        reads.b += 1;
        if (reads.b > 1) throw new Error("b getter changed");
        return 0.3;
      },
      get a() {
        reads.a += 1;
        if (reads.a > 1) throw new Error("a getter changed");
        return 1;
      },
    };

    const roles = resolveThemeRoles({
      border: { base: hostileColor },
      text: { muted: "#muted" },
    });
    expect(roles.muted).toBe("#muted");
    const border = roles.border;
    expect(Object.is(border, hostileColor)).toBe(false);
    expect(border).toStrictEqual({ r: 0.1, g: 0.2, b: 0.3, a: 1 });
    expect(() => {
      if (typeof border === "object" && border !== null) {
        expect([border.r, border.g, border.b, border.a]).toStrictEqual([
          0.1, 0.2, 0.3, 1,
        ]);
      }
    }).not.toThrow();
    expect(() => hostileColor.r).toThrow();
  });

  it("returns {} for missing, malformed, non-object, null and array themes without throwing", () => {
    const inputs: unknown[] = [
      undefined,
      null,
      "theme",
      42,
      true,
      [],
      [{ text: { base: "#abc" } }],
      { text: "#not-an-object" },
      { text: null },
      { text: [] },
      { border: 123 },
    ];
    for (const input of inputs) {
      expect(() => resolveThemeRoles(input)).not.toThrow();
      expect(resolveThemeRoles(input)).toStrictEqual({});
    }
  });

  it("omits malformed color values and never throws", () => {
    const malformed: unknown[] = [
      "",
      "   ",
      "\t\n",
      0,
      42,
      true,
      null,
      [],
      ["#fff"],
      () => "#fff",
      { r: 1, g: 1, b: 1 },
      { r: 1, g: 1, b: 1, a: "1" },
      { r: Number.NaN, g: 0, b: 0, a: 1 },
      { r: 0, g: Number.POSITIVE_INFINITY, b: 0, a: 1 },
      { r: 0, g: 0, b: 0, a: undefined },
    ];
    for (const value of malformed) {
      expect(() =>
        resolveThemeRoles({ text: { base: value }, border: { base: value } }),
      ).not.toThrow();
      expect(
        resolveThemeRoles({ text: { base: value }, border: { base: value } }),
      ).toStrictEqual({});
    }
  });

  it("swallows throwing getters on the root and nested paths", () => {
    const rootGetter: Record<string, unknown> = {};
    Object.defineProperty(rootGetter, "text", {
      enumerable: true,
      get() {
        throw new Error("root getter failure");
      },
    });
    expect(() => resolveThemeRoles(rootGetter)).not.toThrow();
    expect(resolveThemeRoles(rootGetter)).toStrictEqual({});

    const nestedGetter = {
      text: {
        get base() {
          throw new Error("nested getter failure");
        },
        muted: "#muted",
      },
      border: { base: "#border" },
    };
    expect(() => resolveThemeRoles(nestedGetter)).not.toThrow();
    expect(resolveThemeRoles(nestedGetter)).toStrictEqual({
      muted: "#muted",
      border: "#border",
    });
  });

  it("swallows throwing proxy traps on the root and nested objects", () => {
    const throwingRoot = new Proxy(
      {},
      {
        get() {
          throw new Error("root proxy trap");
        },
      },
    );
    expect(() => resolveThemeRoles(throwingRoot)).not.toThrow();
    expect(resolveThemeRoles(throwingRoot)).toStrictEqual({});

    const nestedProxy = {
      text: new Proxy(
        {},
        {
          get() {
            throw new Error("nested proxy trap");
          },
        },
      ),
      border: { base: "#border" },
    };
    expect(() => resolveThemeRoles(nestedProxy)).not.toThrow();
    expect(resolveThemeRoles(nestedProxy)).toStrictEqual({
      border: "#border",
    });
  });

  it("swallows revoked proxies as root, nested nodes and color values", () => {
    const revokedRoot = Proxy.revocable({}, {});
    revokedRoot.revoke();
    expect(() => resolveThemeRoles(revokedRoot.proxy)).not.toThrow();
    expect(resolveThemeRoles(revokedRoot.proxy)).toStrictEqual({});

    const revokedNested = Proxy.revocable({}, {});
    revokedNested.revoke();
    const nestedTheme = {
      text: revokedNested.proxy,
      border: { base: "#border" },
    };
    expect(() => resolveThemeRoles(nestedTheme)).not.toThrow();
    expect(resolveThemeRoles(nestedTheme)).toStrictEqual({
      border: "#border",
    });

    const revokedColor = Proxy.revocable({}, {});
    revokedColor.revoke();
    const colorTheme = {
      text: { base: revokedColor.proxy, muted: "#muted" },
      border: { base: "#border" },
    };
    expect(() => resolveThemeRoles(colorTheme)).not.toThrow();
    expect(resolveThemeRoles(colorTheme)).toStrictEqual({
      muted: "#muted",
      border: "#border",
    });
  });

  it("does not mutate a frozen theme object", () => {
    const theme = deepFreeze(fullTheme());
    const before = JSON.stringify(theme);
    expect(() => resolveThemeRoles(theme)).not.toThrow();
    expect(resolveThemeRoles(theme)).toStrictEqual({
      title: "#base",
      body: "#base",
      muted: "#muted",
      success: "#success",
      warning: "#warning",
      danger: "#error",
      info: "#info",
      action: "#action",
      actionFocused: "#focused",
      border: "#border",
    });
    expect(Object.isFrozen(theme)).toBe(true);
    expect(JSON.stringify(theme)).toBe(before);
  });
});

describe("themeColorToHex", () => {
  it("passes through trimmed non-blank strings and rejects blank strings", () => {
    expect(themeColorToHex("  #abc  ")).toBe("#abc");
    expect(themeColorToHex("\t#muted\n")).toBe("#muted");
    expect(themeColorToHex("rgb(1, 2, 3)")).toBe("rgb(1, 2, 3)");
    expect(themeColorToHex("")).toBeUndefined();
    expect(themeColorToHex("   ")).toBeUndefined();
    expect(themeColorToHex("\t\n")).toBeUndefined();
  });

  it("converts RGBA-like objects to lowercase hex with rounding and alpha", () => {
    expect(themeColorToHex({ r: 0, g: 0, b: 0, a: 1 })).toBe("#000000");
    expect(themeColorToHex({ r: 1, g: 1, b: 1, a: 1 })).toBe("#ffffff");
    expect(themeColorToHex({ r: 0.1, g: 0.2, b: 0.3, a: 1 })).toBe("#1a334d");
    expect(themeColorToHex({ r: 0.5, g: 0, b: 0, a: 1 })).toBe("#800000");
    expect(themeColorToHex({ r: 0.5, g: 0.5, b: 0.5, a: 0.5 })).toBe(
      "#80808080",
    );
    expect(themeColorToHex({ r: 1, g: 0, b: 0, a: 0 })).toBe("#ff000000");
  });

  it("clamps channels to 0..1 before rounding", () => {
    expect(themeColorToHex({ r: -1, g: 2, b: 0.5, a: 1 })).toBe("#00ff80");
    expect(themeColorToHex({ r: -0.25, g: 1.5, b: -2, a: 1.5 })).toBe(
      "#00ff00",
    );
    expect(themeColorToHex({ r: 0, g: 0, b: 0, a: -1 })).toBe("#00000000");
  });

  it("returns undefined for non-string non-object and malformed color values", () => {
    const malformed: unknown[] = [
      undefined,
      null,
      0,
      42,
      true,
      [],
      ["#fff"],
      () => "#fff",
      {},
      { r: 1, g: 1, b: 1 },
      { r: 1, g: 1, b: 1, a: "1" },
      { r: 1, g: 1, b: 1, a: null },
      { r: "0", g: 0, b: 0, a: 1 },
      { r: Number.NaN, g: 0, b: 0, a: 1 },
      { r: 0, g: Number.POSITIVE_INFINITY, b: 0, a: 1 },
      { r: 0, g: 0, b: Number.NEGATIVE_INFINITY, a: 1 },
      { r: 0, g: 0, b: 0, a: Number.NaN },
      { r: 0, g: 0, b: 0, a: Number.POSITIVE_INFINITY },
    ];
    for (const value of malformed) {
      expect(() => themeColorToHex(value)).not.toThrow();
      expect(themeColorToHex(value)).toBeUndefined();
    }
  });

  it("returns undefined without throwing for throwing getters and revoked proxies", () => {
    const throwingGetter = {
      get r(): number {
        throw new Error("r getter failure");
      },
      g: 0,
      b: 0,
      a: 1,
    };
    expect(() => themeColorToHex(throwingGetter)).not.toThrow();
    expect(themeColorToHex(throwingGetter)).toBeUndefined();

    const throwingProxy = new Proxy(
      {},
      {
        get() {
          throw new Error("proxy trap failure");
        },
      },
    );
    expect(() => themeColorToHex(throwingProxy)).not.toThrow();
    expect(themeColorToHex(throwingProxy)).toBeUndefined();

    const revokedObject = Proxy.revocable({}, {});
    revokedObject.revoke();
    expect(() => themeColorToHex(revokedObject.proxy)).not.toThrow();
    expect(themeColorToHex(revokedObject.proxy)).toBeUndefined();

    const revokedArray = Proxy.revocable([], {});
    revokedArray.revoke();
    expect(() => themeColorToHex(revokedArray.proxy)).not.toThrow();
    expect(themeColorToHex(revokedArray.proxy)).toBeUndefined();
  });

  it("converts colors resolved by resolveThemeRoles", () => {
    const roles = resolveThemeRoles({
      text: {
        base: { r: 0.1, g: 0.2, b: 0.3, a: 1 },
        muted: "  #muted  ",
      },
      border: { base: { r: 1, g: 0, b: 0, a: 0.5 } },
    });
    expect(themeColorToHex(roles.title)).toBe("#1a334d");
    expect(themeColorToHex(roles.muted)).toBe("#muted");
    expect(themeColorToHex(roles.border)).toBe("#ff000080");
    expect(themeColorToHex(roles.success)).toBeUndefined();
  });
});
