import { defineSpec } from "@vh/pi-effect/manifest"

export const spec = defineSpec({
  name: "pt-words",
  events: { session_start: "detached", agent_end: "awaited" },
  commands: {
    pt: { description: "Portuguese words: stats, skip (I know it), on, off", completions: ["skip", "on", "off"] }
  },
  tools: {},
  wraps: {}
})
