/**
 * agreement-guard: when the agent's final reply opens by agreeing with the
 * user ("You're right", "Agreed"), drops that reply from the model's context
 * and asks for it again, starting with a verdict. At most once per prompt.
 *
 * The user still sees the first reply (it streamed); the second one follows it.
 */
import { defineExtension } from "@vh/pi-effect/manifest"
import { spec } from "./spec.ts"

export default defineExtension(spec, () => import("./program.ts"))
