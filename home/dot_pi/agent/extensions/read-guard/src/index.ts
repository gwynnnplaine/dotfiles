/**
 * read-guard: blocks a bash `cat` that would dump large files into context.
 * A dump is re-read on every later request of the session; `read` with
 * offset/limit, or `rg -n` first, takes only the part the task needs.
 * Small files pass: the guard blocks only above LIMIT_BYTES in total.
 */
import { defineExtension } from "@vh/pi-effect/manifest"
import { spec } from "./spec.ts"

export default defineExtension(spec, () => import("./program.ts"))
