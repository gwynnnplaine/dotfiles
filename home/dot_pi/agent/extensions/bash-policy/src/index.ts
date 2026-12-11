/**
 * bash-policy: blocks a bash call that breaks a rule in ./rules.ts (long
 * sleep polls, git hook bypasses) and tells the model what to do instead.
 * /daily-retro replays the same rules over past sessions.
 */
import { defineExtension } from "@vh/pi-effect/manifest"
import { spec } from "./spec.ts"

export default defineExtension(spec, () => import("./program.ts"))
