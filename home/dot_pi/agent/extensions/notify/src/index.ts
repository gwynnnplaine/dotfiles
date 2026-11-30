/**
 * notify: a desktop notification when the agent finishes and waits for input,
 * carrying the start of the last reply. Uses the OSC 777 escape sequence, so it
 * needs no dependencies: Rex, iTerm2, WezTerm and rxvt-unicode show it;
 * Kitty (OSC 99), Terminal.app, Windows Terminal and Alacritty do not.
 */
import { defineExtension } from "@vh/pi-effect/manifest"
import { spec } from "./spec.ts"

export default defineExtension(spec, () => import("./program.ts"))
