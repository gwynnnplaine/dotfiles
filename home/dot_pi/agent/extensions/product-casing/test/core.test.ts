import { assert, describe, it } from "@effect/vitest"
import { applyProseCasing } from "../src/core.ts"

describe("applyProseCasing", () => {
  it("rewrites the name in prose, whatever its casing", () => {
    assert.deepStrictEqual(applyProseCasing("Pi helps, pi is fast and PI is fine"), {
      text: "PI helps, PI is fast and PI is fine",
      matches: 3,
      replacements: 2
    })
  })

  it("skips a name before a period: `.` also joins paths, so `pi.` reads as an identifier", () => {
    assert.deepStrictEqual(applyProseCasing("I am pi."), { text: "I am pi.", matches: 0, replacements: 0 })
  })

  it("leaves identifiers alone: packages, paths, env vars, members", () => {
    const text = "Use pi-coding-agent from ~/.pi/agent, $pi, ctx.pi and @pi/x."
    assert.deepStrictEqual(applyProseCasing(text), { text, matches: 0, replacements: 0 })
  })

  it("leaves inline code and fenced blocks byte-identical", () => {
    const text = "Run `pi run --headless`\n```\npi --help\n```\nthen pi again"
    assert.strictEqual(applyProseCasing(text).text, "Run `pi run --headless`\n```\npi --help\n```\nthen PI again")
  })
})
