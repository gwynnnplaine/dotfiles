import { defineSpec } from "@vh/pi-effect/manifest"

export const spec = defineSpec({
  name: "agreement-guard",
  events: { before_agent_start: "awaited", turn_end: "awaited" },
  commands: {},
  tools: {},
  wraps: {}
})
