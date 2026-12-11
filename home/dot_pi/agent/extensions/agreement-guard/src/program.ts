import type { TurnEndEvent, TurnEndEventResult } from "@earendil-works/pi-coding-agent"
import { defineProgram } from "@vh/pi-effect/program"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Ref from "effect/Ref"
import { agreementOpener, rewriteInstruction } from "./core.ts"
import { spec } from "./spec.ts"

/**
 * Whether this prompt has already been sent back once. Reset by each new
 * prompt; a second agreeing reply is let through, so the guard cannot loop.
 */
export class RewroteThisPrompt
  extends Context.Service<RewroteThisPrompt, Ref.Ref<boolean>>()("agreement-guard/RewroteThisPrompt")
{
  static readonly layer = Layer.effect(RewroteThisPrompt, Ref.make(false))
}

export const resetForPrompt = Effect.fn("agreement-guard.resetForPrompt")(function*() {
  yield* Ref.set(yield* RewroteThisPrompt, false)
  return undefined
})

/** The text of a final assistant reply: a completed turn with no tool calls. `undefined` for any other turn. */
const finalReplyText = (event: TurnEndEvent): string | undefined => {
  const { message } = event
  if (event.outcome !== "completed" || event.toolResults.length > 0 || message.role !== "assistant") return undefined
  return message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n")
}

/** Drops an agreeing final reply from context and asks for it again, once per prompt. */
export const check = Effect.fn("agreement-guard.check")(function*(event: TurnEndEvent) {
  const text = finalReplyText(event)
  const phrase = text === undefined ? undefined : agreementOpener(text)
  if (phrase === undefined) return undefined
  if (yield* Ref.getAndSet(yield* RewroteThisPrompt, true)) return undefined
  const result: TurnEndEventResult = {
    entries: [
      ...event.entries,
      { type: "context_edit", targetId: event.messageEntryId, replacement: null },
      { type: "custom_message", customType: "agreement-guard", content: rewriteInstruction(phrase), display: false }
    ],
    continue: true
  }
  return result
})

export default defineProgram(spec, RewroteThisPrompt.layer, {
  events: {
    before_agent_start: () => resetForPrompt(),
    turn_end: (event) => check(event)
  },
  commands: {},
  tools: {},
  wraps: {}
})
