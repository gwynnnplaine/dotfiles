import { assert, describe, it } from "@effect/vitest"
import { formatReport, isSupportedFile, locate, scanStandards } from "../src/core.ts"

const rules = (text: string) => scanStandards(text).map((f) => `${f.tier}:${f.rule}`)

describe("scanStandards", () => {
  it("flags plain comments but allows SAFETY, lint directives and JSDoc", () => {
    assert.deepStrictEqual(rules("// explain\n/* block */"), ["violation:comment", "violation:comment"])
    assert.deepStrictEqual(rules("// SAFETY: checked\n// eslint-disable-line\n/** Docs. */"), [])
  })

  it("flags escape-hatch casts and ts directives", () => {
    assert.deepStrictEqual(rules("const x = y as any"), ["violation:cast"])
    assert.deepStrictEqual(rules("const s = v as string"), [])
    assert.deepStrictEqual(rules("// @ts-ignore"), ["violation:cast"])
  })

  it("smells boolean fields, but not return types", () => {
    assert.deepStrictEqual(rules("  enabled: boolean"), ["smell:boolean"])
    assert.deepStrictEqual(rules("const f = (x: string): boolean => true"), [])
  })

  it("smells vague names and unprefixed boolean assignments", () => {
    assert.deepStrictEqual(rules("const data = load()"), ["smell:naming"])
    assert.deepStrictEqual(rules("function handle() {}"), ["smell:naming"])
    assert.deepStrictEqual(rules("let done = false"), ["smell:naming"])
    assert.deepStrictEqual(rules("let isDone = false"), [])
  })

  it("reports a repeated line once", () => {
    assert.strictEqual(scanStandards("// x\n// x").length, 1)
  })
})

describe("locate and formatReport", () => {
  it("points at the first matching line and groups by tier", () => {
    const findings = scanStandards("// note\nconst data = 1")
    const report = formatReport("src/a.ts", locate("import x\n  // note\nconst data = 1\n", findings))
    assert.strictEqual(
      report,
      [
        "⚠ standards-guard — you just wrote code that trips AGENTS.md. Fix before continuing.",
        "",
        "Violations (provable):",
        "  src/a.ts:2  comment  →  // note",
        "     Express intent in code or delete. Only `// SAFETY:` above a cast or JSDoc on exports is allowed.",
        "",
        "Smells (judgment — say why if you keep them):",
        "  src/a.ts:3  naming  →  const data = 1",
        "     \"data\" says nothing — name what it holds."
      ].join("\n")
    )
  })

  it("falls back to the bare path when the file is unreadable", () => {
    const [finding] = locate(undefined, scanStandards("// x"))
    assert.isUndefined(finding?.lineNo)
  })
})

describe("isSupportedFile", () => {
  it("takes .ts and .tsx, not .d.ts", () => {
    assert.deepStrictEqual(["a.ts", "a.tsx", "a.d.ts", "a.js"].map(isSupportedFile), [true, true, false, false])
  })
})
