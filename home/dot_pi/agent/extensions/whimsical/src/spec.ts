import { defineSpec } from "@vh/pi-effect/manifest"

export const spec = defineSpec({
  name: "whimsical",
  events: { turn_start: "awaited", turn_end: "awaited" },
  commands: {},
  tools: {},
  wraps: {}
})
