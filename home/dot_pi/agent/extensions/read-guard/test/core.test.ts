import { assert, describe, it } from "@effect/vitest"
import { catTargets, expandHome, LIMIT_BYTES, verdict } from "../src/core.ts"

describe("catTargets", () => {
  it("returns the file of a bare cat", () => {
    assert.deepStrictEqual(catTargets("cat src/index.ts"), { dir: undefined, files: ["src/index.ts"] })
  })

  it("keeps flags out of the files and reads every file", () => {
    assert.deepStrictEqual(catTargets("cat -n a.ts b.ts"), { dir: undefined, files: ["a.ts", "b.ts"] })
  })

  it("follows a leading cd, as agents write `cd dir && cat file`", () => {
    assert.deepStrictEqual(catTargets("cd /repo/apps && cat package.json"), {
      dir: "/repo/apps",
      files: ["package.json"]
    })
    assert.deepStrictEqual(catTargets("cd /repo; cat a.md; cat b.md"), { dir: "/repo", files: ["a.md", "b.md"] })
  })

  it("unquotes quoted paths", () => {
    assert.deepStrictEqual(catTargets(`cat "apps/funnel/app/[locale]/page.tsx"`), {
      dir: undefined,
      files: ["apps/funnel/app/[locale]/page.tsx"]
    })
  })

  it("ignores a cat whose output is piped, redirected, or fed by a heredoc", () => {
    assert.isUndefined(catTargets("cat big.log | head -50"))
    assert.isUndefined(catTargets("cat a.ts > b.ts"))
    assert.isUndefined(catTargets("cat <<'EOF' > note.md\nhello\nEOF"))
    assert.isUndefined(catTargets("cat"))
  })

  it("ignores globs, substitutions, and other commands", () => {
    assert.isUndefined(catTargets("cat src/*.ts"))
    assert.isUndefined(catTargets("cat $(git ls-files)"))
    assert.isUndefined(catTargets("rg -n cat src"))
    assert.isUndefined(catTargets("git diff && cat a.ts"))
  })
})

describe("expandHome", () => {
  it("expands ~ and ~/x but not ~user", () => {
    assert.strictEqual(expandHome("~", "/h"), "/h")
    assert.strictEqual(expandHome("~/src", "/h"), "/h/src")
    assert.strictEqual(expandHome("~bob/src", "/h"), "~bob/src")
  })
})

describe("verdict", () => {
  it("lets a total at the limit through", () => {
    assert.isUndefined(verdict([{ file: "a", bytes: LIMIT_BYTES / 2 }, { file: "b", bytes: LIMIT_BYTES / 2 }]))
  })

  it("blocks above the limit and names every file with its size", () => {
    assert.deepStrictEqual(verdict([{ file: "a.log", bytes: 40_960 }, { file: "b.ts", bytes: 2048 }]), {
      block: true,
      reason: "read-guard: cat would put ~11k tokens into context: a.log (40KB), b.ts (2KB). " +
        "Use read with offset/limit for the part you need, or rg -n to locate it first."
    })
  })
})
