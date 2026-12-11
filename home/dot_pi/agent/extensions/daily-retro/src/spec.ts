import { defineSpec } from "@vh/pi-effect/manifest"

/** What `/daily-retro` accepts, for the command description and the refusal. */
export const PERIOD_USAGE = "today (default), yesterday, last week, last N days, YYYY-MM-DD, or YYYY-MM-DD..YYYY-MM-DD"

export const spec = defineSpec({
  name: "daily-retro",
  events: {},
  commands: {
    "daily-retro": {
      description: `Digest sessions into ~/.pi/agent/retro, then run the retro: ${PERIOD_USAGE}`,
      completions: ["yesterday", "last week", "last 3 days"]
    }
  },
  tools: {},
  wraps: {}
})
