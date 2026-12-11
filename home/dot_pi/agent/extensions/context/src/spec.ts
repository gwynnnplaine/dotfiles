import { defineSpec } from "@vh/pi-effect/manifest"

export const spec = defineSpec({
  name: "context",
  events: { tool_result: "awaited" },
  commands: {
    context: { description: "Show loaded context overview", completions: [] }
  },
  tools: {},
  wraps: {}
})
