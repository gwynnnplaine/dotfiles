import { defineSpec } from "@vh/pi-effect/manifest"

export const spec = defineSpec({
  name: "daily-retro",
  events: {},
  commands: {
    "daily-retro": {
      description: "Digest a day of sessions into ~/.pi/agent/retro, then run the retro: today, yesterday or YYYY-MM-DD",
      completions: ["yesterday"]
    }
  },
  tools: {},
  wraps: {}
})
