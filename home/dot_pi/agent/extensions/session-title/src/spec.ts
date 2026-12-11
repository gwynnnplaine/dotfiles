import { defineSpec } from "@vh/pi-effect/manifest"

export const spec = defineSpec({
  name: "session-title",
  events: { session_start: "detached", agent_settled: "detached" },
  commands: {},
  tools: {},
  wraps: {}
})
