import { isToolCallEventType } from "@earendil-works/pi-coding-agent"
import { defineProgram } from "@vh/pi-effect/program"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { blockReason, violations } from "./rules.ts"
import { spec } from "./spec.ts"

export default defineProgram(spec, Layer.empty, {
  events: {
    /** Cost per bash call: one parse and a walk of its commands, ~5 µs for a one-liner, ~75 µs at 1.7 KB. */
    tool_call: (event) =>
      Effect.sync(() => {
        if (!isToolCallEventType("bash", event)) return undefined
        const found = violations({ command: event.input.command, timeout: event.input.timeout })
        return found.length === 0 ? undefined : { block: true, reason: blockReason(found) }
      })
  },
  commands: {},
  tools: {},
  wraps: {}
})
