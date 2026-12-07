import type { TurnEndEvent } from "@earendil-works/pi-coding-agent"
import { assert, layer } from "@effect/vitest"
import { assistantMessage } from "@vh/pi-effect/testing"
import * as Effect from "effect/Effect"
import { check, resetForPrompt, RewroteThisPrompt } from "../src/program.ts"

const turnEnd = (text: string, fields: Partial<TurnEndEvent> = {}): TurnEndEvent => ({
  type: "turn_end",
  turnIndex: 0,
  message: assistantMessage([{ type: "text", text }]),
  toolResults: [],
  messageEntryId: "reply-1",
  toolResultEntryIds: [],
  entries: [],
  continue: false,
  outcome: "completed",
  context: { contextEntries: [], contextMessages: [], llmMessages: [], pendingMessages: [], canContinue: true },
  ...fields
})

layer(RewroteThisPrompt.layer)("check", (it) => {
  it.effect("sends an agreeing reply back once per prompt, then lets the retry through", () =>
    Effect.gen(function*() {
      yield* resetForPrompt()
      const first = yield* check(turnEnd("You're right, I'll change it."))
      assert.strictEqual(first?.continue, true)
      assert.deepStrictEqual(first?.entries?.[0], { type: "context_edit", targetId: "reply-1", replacement: null })
      assert.strictEqual(yield* check(turnEnd("Agreed, done.")), undefined)

      yield* resetForPrompt()
      assert.strictEqual((yield* check(turnEnd("Agreed."))) !== undefined, true)
    }))

  it.effect("ignores replies that open with a verdict, turns with tool calls, and aborted turns", () =>
    Effect.gen(function*() {
      yield* resetForPrompt()
      assert.strictEqual(yield* check(turnEnd("I disagree: the index exists.")), undefined)
      assert.strictEqual(yield* check(turnEnd("Agreed.", { outcome: "aborted" })), undefined)
      const toolResults: TurnEndEvent["toolResults"] = [
        { role: "toolResult", toolCallId: "call-1", toolName: "read", content: [], isError: false, timestamp: 0 }
      ]
      assert.strictEqual(yield* check(turnEnd("Agreed, checking now.", { toolResults })), undefined)
    }))
})
