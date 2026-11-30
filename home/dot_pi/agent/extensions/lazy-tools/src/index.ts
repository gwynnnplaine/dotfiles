/**
 * lazy-tools: rarely used extension tools start undeclared, and a small
 * `<group>_enable` loader declares them on demand, the way pi-web-access does
 * with `web_enable`. Each declared tool sends its JSON schema on every request,
 * and Anthropic reports tool choice degrading past 30–50 tools.
 *
 * Trade-off: enabling a group mid-session changes the tool list, which costs
 * one full prompt-cache rewrite. Keep a group here only while it is used in a
 * minority of sessions.
 */
import { defineExtension } from "@vh/pi-effect/manifest"
import { spec } from "./spec.ts"

export default defineExtension(spec, () => import("./program.ts"))
