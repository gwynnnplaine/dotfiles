import { defineSpec } from "@vh/pi-effect/manifest"

export const spec = defineSpec({
  name: "bash-policy",
  events: { tool_call: "awaited" },
  commands: {},
  tools: {},
  wraps: {}
})
