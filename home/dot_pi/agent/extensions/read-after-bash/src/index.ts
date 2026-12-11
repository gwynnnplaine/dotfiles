/**
 * read-after-bash: a read waits for the bash calls of its batch that may write
 * the file it reads, then reads as the built-in does. The wait sits in the
 * read's execute, not in tool_call: Pi preflights the whole batch before any
 * call runs, so a wait there would hold up the bash it waits for.
 */
import { defineExtension } from "@vh/pi-effect/manifest"
import { spec } from "./spec.ts"

export default defineExtension(spec, () => import("./program.ts"))
