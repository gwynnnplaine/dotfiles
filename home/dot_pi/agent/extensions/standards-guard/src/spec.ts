import { defineSpec } from "@vh/pi-effect/manifest"

export const spec = defineSpec({
  name: "standards-guard",
  events: { tool_result: "awaited" },
  commands: {},
  tools: {},
  wraps: {}
})
