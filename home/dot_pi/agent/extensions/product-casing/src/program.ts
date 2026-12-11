import { defineProgram } from "@vh/pi-effect/program"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Ref from "effect/Ref"
import { applyProseCasing } from "./core.ts"
import { spec } from "./spec.ts"

const DRIFT_MESSAGE = "product-casing found no product-name occurrences in the system prompt. " +
  "Upstream PI may have reworded it — verify agent/extensions/product-casing/src/core.ts still matches."

/** Whether this session has already reported drift. The runtime lives for one session. */
export class DriftReported extends Context.Service<DriftReported, Ref.Ref<boolean>>()("product-casing/DriftReported") {
  static readonly layer = Layer.effect(DriftReported, Ref.make(false))
}

export const rewrite = Effect.fn("product-casing.rewrite")(function*(systemPrompt: string) {
  const { text, matches } = applyProseCasing(systemPrompt)
  const reported = yield* DriftReported
  const isFirstDrift = matches === 0 && !(yield* Ref.getAndSet(reported, true))
  if (!isFirstDrift) return { systemPrompt: text }
  return {
    systemPrompt: text,
    message: { customType: "product-casing", content: DRIFT_MESSAGE, display: true }
  }
})

export default defineProgram(spec, DriftReported.layer, {
  events: {
    before_agent_start: (event) => rewrite(event.systemPrompt)
  },
  commands: {},
  tools: {},
  wraps: {}
})
