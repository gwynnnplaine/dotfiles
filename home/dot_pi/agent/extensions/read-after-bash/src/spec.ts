import { defineSpec } from "@vh/pi-effect/manifest"

export const spec = defineSpec({
  name: "read-after-bash",
  events: { tool_execution_start: "awaited", tool_execution_end: "awaited" },
  commands: {},
  tools: {},
  wraps: { read: true }
})
