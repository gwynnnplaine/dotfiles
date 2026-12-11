import { defineSpec } from "@vh/pi-effect/manifest"

export const spec = defineSpec({
  name: "read-guard",
  events: { tool_call: "awaited" },
  commands: {},
  tools: {},
  wraps: {}
})
