/**
 * rex: one `rex` tool over the Rex CLI, for work the user should be able to
 * watch or take over (a dev server, a watcher, a REPL, another agent): open
 * it in a Rex tab or a pane beside Pi, read its screen, type into it, close
 * it. Send and close reach only blocks this session opened; read reaches any.
 *
 * lazy-tools keeps it behind `rex_enable`, so its schema costs nothing in the
 * sessions that never need it.
 */
import { defineExtension } from "@vh/pi-effect/manifest"
import { spec } from "./spec.ts"

export default defineExtension(spec, () => import("./program.ts"))
