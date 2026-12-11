import { defineProgram, PiContext } from "@vh/pi-effect/program"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Random from "effect/Random"
import { messages } from "./messages.ts"
import { spec } from "./spec.ts"

/** One message from the list; the list is non-empty, so this cannot fail. */
export const pick = Random.choice(messages)

export default defineProgram(spec, Layer.empty, {
  events: {
    turn_start: () =>
      Effect.gen(function*() {
        const ctx = yield* PiContext
        ctx.ui.setWorkingMessage(yield* pick)
      }),
    turn_end: () => PiContext.useSync((ctx) => ctx.ui.setWorkingMessage())
  },
  commands: {},
  tools: {},
  wraps: {}
})
