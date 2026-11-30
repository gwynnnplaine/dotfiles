import { assert, describe, it } from "@effect/vitest"
import { assistantMessage, userMessage } from "@vh/pi-effect/testing"
import { formatNotification, lastAssistantText, MAX_BODY, osc777 } from "../src/core.ts"

const assistant = assistantMessage
const user = userMessage

describe("lastAssistantText", () => {
  it("joins the text parts of the last assistant message", () => {
    const messages = [assistant([{ type: "text", text: "old" }]), user("q"), assistant([
      { type: "thinking", thinking: "hmm" },
      { type: "text", text: "first" },
      { type: "text", text: "second" }
    ])]
    assert.strictEqual(lastAssistantText(messages), "first\nsecond")
  })

  it("is undefined when the last reply has no text", () => {
    assert.isUndefined(lastAssistantText([assistant([{ type: "thinking", thinking: "hmm" }])]))
    assert.isUndefined(lastAssistantText([user("q")]))
  })
})

describe("formatNotification", () => {
  it("says ready when there is nothing to show", () => {
    assert.deepStrictEqual(formatNotification("  \n "), { title: "Ready for input", body: "" })
  })

  it("collapses whitespace and truncates to MAX_BODY with an ellipsis", () => {
    const { body } = formatNotification("a\n\n" + "b".repeat(300))
    assert.strictEqual(body.length, MAX_BODY)
    assert.isTrue(body.startsWith("a b"))
    assert.isTrue(body.endsWith("…"))
  })

  it("drops control characters that would end the escape sequence", () => {
    assert.strictEqual(formatNotification("done\x07\x1b]0;x").body, "done ]0;x")
  })
})

describe("osc777", () => {
  it("frames title and body", () => {
    assert.strictEqual(osc777({ title: "π", body: "hi" }), "\x1b]777;notify;π;hi\x07")
  })
})
