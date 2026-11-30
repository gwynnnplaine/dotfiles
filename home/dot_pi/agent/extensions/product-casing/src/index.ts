/**
 * product-casing: rewrites the product name to a preferred casing in the
 * system prompt's prose, every turn, on whatever prompt Pi actually built.
 * This replaces forking the whole built-in prompt into ~/.pi/agent/SYSTEM.md to
 * change one word: that fork went stale on every upgrade and lost the
 * dynamically injected `Available tools:` list.
 *
 * Drift detection: a run that finds zero occurrences means upstream probably
 * reworded the prompt; that is reported once per session instead of silently.
 */
import { defineExtension } from "@vh/pi-effect/manifest"
import { spec } from "./spec.ts"

export default defineExtension(spec, () => import("./program.ts"))
