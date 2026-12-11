import { defineSpec } from "@vh/pi-effect/manifest"

export const spec = defineSpec({
  name: "notify",
  events: { agent_end: "detached" },
  commands: {},
  tools: {},
  wraps: {}
})
