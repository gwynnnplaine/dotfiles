import { defineSpec } from "@vh/pi-effect/manifest"

export const spec = defineSpec({
  name: "product-casing",
  events: { before_agent_start: "awaited" },
  commands: {},
  tools: {},
  wraps: {}
})
