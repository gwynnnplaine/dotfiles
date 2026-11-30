import { assert, describe, it } from "@effect/vitest"
import { assistantMessage, messageEntry, userMessage } from "@vh/pi-effect/testing"
import { cleanTitle, firstExchange, MAX_TITLE_CHARS, stripBlobs } from "../src/core.ts"

const text = (t: string) => [{ type: "text" as const, text: t }]

describe("firstExchange", () => {
  it("pairs the first user message with the first assistant text after it", () => {
    const entries = [
      messageEntry(userMessage("fix <skill name=x>long body</skill> the build")),
      messageEntry(assistantMessage([{ type: "thinking", thinking: "…" }])),
      messageEntry(assistantMessage(text(" On it. "))),
      messageEntry(userMessage("later"))
    ]
    assert.deepStrictEqual(firstExchange(entries), { user: "fix the build", assistant: "On it." })
  })

  it("is undefined until the assistant has replied with text", () => {
    assert.isUndefined(firstExchange([messageEntry(userMessage(text("hi")))]))
    assert.isUndefined(firstExchange([]))
  })
})

describe("stripBlobs", () => {
  it("drops skill, file and context blocks and collapses whitespace", () => {
    assert.strictEqual(stripBlobs("a <file path=x>\nbody\n</file>\n b <context>c</context>"), "a b")
  })
})

describe("cleanTitle", () => {
  it("keeps the first line without quotes, marks or a trailing period", () => {
    assert.strictEqual(cleanTitle(`"# Fix flaky tests."\nextra`), "Fix flaky tests")
  })

  it("caps the length and rejects an empty reply", () => {
    assert.strictEqual(cleanTitle("x".repeat(100))?.length, MAX_TITLE_CHARS)
    assert.isUndefined(cleanTitle(` "" `))
  })
})
