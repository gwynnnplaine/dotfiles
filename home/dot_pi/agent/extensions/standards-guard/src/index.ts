/**
 * standards-guard: a deterministic post-edit gate. After the built-in
 * `edit`/`write` tools touch a `.ts`/`.tsx` file inside an AGENTS.md project, it
 * scans only the text the agent just wrote and appends a report to that tool
 * result, so the model reads its own AGENTS.md violations inline and fixes them
 * before moving on.
 *
 * Two tiers:
 *  - Violations (provable from the text): banned comments, banned casts.
 *  - Smells (judgment, may be intentional): boolean blindness, vague names.
 *
 * The scan is diff-scoped (just-written text only), so the oxlint baseline of
 * grandfathered legacy code never leaks in as noise. Advisory only: `isError`
 * stays false, because the write did happen.
 */
import { defineExtension } from "@vh/pi-effect/manifest"
import { spec } from "./spec.ts"

export default defineExtension(spec, () => import("./program.ts"))
