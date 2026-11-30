/**
 * session-title: session titles, as Claude Code gives its conversations.
 *
 * An unnamed session gets a short title from a small model once it has its
 * first exchange; `/name` still wins and is never overwritten.
 */
import { defineExtension } from "@vh/pi-effect/manifest"
import { spec } from "./spec.ts"

export default defineExtension(spec, () => import("./program.ts"))
