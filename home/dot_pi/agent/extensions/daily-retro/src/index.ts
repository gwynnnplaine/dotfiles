/**
 * daily-retro: `/daily-retro [yesterday|YYYY-MM-DD]` digests a day of Pi
 * sessions into numbers (~/.pi/agent/retro/metrics.jsonl) and evidence
 * (digests/<date>.md), then starts the retro loop: verify the changes applied
 * earlier against the numbers, find the day's friction, propose fixes.
 */
import { defineExtension } from "@vh/pi-effect/manifest"
import { spec } from "./spec.ts"

export default defineExtension(spec, () => import("./program.ts"))
