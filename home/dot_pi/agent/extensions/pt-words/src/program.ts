/**
 * pt-words
 *
 * Passive European Portuguese vocabulary. One word sits in a widget under the
 * editor; after each agent reply it moves on. Words come from a fixed
 * high-frequency list, at most NEW_WORDS_PER_DAY new ones per day, and each
 * word returns on a spaced schedule (10 min, 1 d, 3 d, 7 d, 21 d) until it is
 * retired as learned. No model involvement: replies stay clean.
 *
 * Progress lives in ~/.pi/agent/pt-words.json, outside any session, and is
 * re-read before every update so parallel Pi sessions do not clobber it badly.
 * Cost per update: one read, one write and one rename of a ~10-100 KB file.
 */
import type { ExtensionContext } from "@earendil-works/pi-coding-agent"
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import { truncateToWidth } from "@earendil-works/pi-tui"
import { defineProgram, PiCommandContext, PiContext } from "@vh/pi-effect/program"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { homedir } from "node:os"
import {
  dayKeyOf,
  emptyProgress,
  expose,
  NEW_WORDS_PER_DAY,
  parseProgress,
  pickNext,
  type Progress,
  serializeProgress,
  skipCurrent,
  statsOf
} from "./core.ts"
import { hintOf } from "./hints.ts"
import { spec } from "./spec.ts"
import { WORDS } from "./words.ts"

const WIDGET_KEY = "pt-words"

const statePath = Effect.map(Path.Path, (path) => path.join(homedir(), ".pi", "agent", "pt-words.json"))

/**
 * The saved progress. A file that does not decode is moved aside and reported,
 * and progress starts fresh; a missing file is fresh progress.
 */
const load = Effect.fn("pt-words.load")(function*(ctx: ExtensionContext) {
  const fs = yield* FileSystem.FileSystem
  const file = yield* statePath
  if (!(yield* fs.exists(file))) return emptyProgress
  const parsed = parseProgress(yield* fs.readFileString(file))
  if (Result.isSuccess(parsed)) return parsed.success
  const backup = `${file}.corrupt-${yield* Clock.currentTimeMillis}`
  yield* fs.rename(file, backup)
  ctx.ui.notify(
    `pt-words: progress file was invalid (${parsed.failure.message}); moved to ${backup}, starting fresh.`,
    "warning"
  )
  return emptyProgress
})

/** Written to a per-process temp file, then renamed over the old one, so a reader never sees half a file. */
const save = Effect.fn("pt-words.save")(function*(progress: Progress) {
  const fs = yield* FileSystem.FileSystem
  const file = yield* statePath
  const temp = `${file}.${process.pid}.tmp`
  yield* fs.writeFileString(temp, serializeProgress(progress))
  yield* fs.rename(temp, file)
})

const render = (ctx: ExtensionContext, progress: Progress): void => {
  const word = WORDS.find((candidate) => candidate.id === progress.current)
  if (progress.display === "off" || word === undefined) {
    ctx.ui.setWidget(WIDGET_KEY, undefined)
    return
  }
  const { theme } = ctx.ui
  const gap = "  "
  const sounds = [word.ipa, `[${word.say}]`].filter((part) => part !== undefined).join(gap)
  const hint = hintOf(word)
  const parts = [
    theme.fg("dim", "PT"),
    theme.fg("accent", word.id),
    theme.fg("dim", sounds),
    theme.fg("muted", `—${gap}${word.uk}`)
  ]
  const line = [...parts, ...(hint === undefined ? [] : [theme.fg("dim", `·${gap}${hint}`)])].join(gap)
  ctx.ui.setWidget(
    WIDGET_KEY,
    () => ({ render: (width: number) => [truncateToWidth(` ${line}`, width)], invalidate: () => {} }),
    { placement: "aboveEditor" }
  )
}

const advance = (progress: Progress) =>
  Effect.map(Clock.currentTimeMillis, (nowMs) => {
    const today = dayKeyOf(new Date(nowMs))
    return expose(progress, pickNext(WORDS, progress, nowMs, today), nowMs, today)
  })

const update = Effect.fn("pt-words.update")(function*<E, R>(
  ctx: ExtensionContext,
  change: (progress: Progress) => Effect.Effect<Progress, E, R>
) {
  const progress = yield* change(yield* load(ctx))
  yield* save(progress)
  render(ctx, progress)
})

const isShownIn = (ctx: ExtensionContext): boolean => ctx.mode === "tui" && ctx.hasUI

const onSessionStart = () =>
  Effect.gen(function*() {
    const ctx = yield* PiContext
    if (!isShownIn(ctx)) return
    yield* update(ctx, (progress) => progress.current === undefined ? advance(progress) : Effect.succeed(progress))
  })

const onAgentEnd = () =>
  Effect.gen(function*() {
    const ctx = yield* PiContext
    if (!isShownIn(ctx)) return
    yield* update(ctx, (progress) => progress.display === "off" ? Effect.succeed(progress) : advance(progress))
  })

/** `/pt` arguments; the spec's completions offer the same values. */
const PtArgument = Schema.Literals(["", "skip", "on", "off"])
const decodePtArgument = Schema.decodeUnknownOption(PtArgument)

const pt = (args: string) =>
  Effect.gen(function*() {
    const ctx = yield* PiCommandContext
    const argument = decodePtArgument(args.trim())
    if (Option.isNone(argument)) {
      ctx.ui.notify(`pt-words: unknown argument "${args.trim()}". Use: /pt, /pt skip, /pt on, /pt off.`, "warning")
      return
    }
    switch (argument.value) {
      case "": {
        const stats = statsOf(WORDS, yield* load(ctx), dayKeyOf(new Date(yield* Clock.currentTimeMillis)))
        ctx.ui.notify(
          `pt-words: ${stats.learning} learning, ${stats.learned} learned, ${stats.skipped} skipped, ` +
            `${stats.unseen} unseen; new today ${stats.newToday}/${NEW_WORDS_PER_DAY}.`,
          "info"
        )
        return
      }
      case "skip":
        yield* update(ctx, (progress) => advance(skipCurrent(progress)))
        return
      case "on":
      case "off": {
        const display = argument.value
        yield* update(ctx, (progress) => {
          const toggled: Progress = { ...progress, display }
          return display === "on" && toggled.current === undefined ? advance(toggled) : Effect.succeed(toggled)
        })
        return
      }
    }
  })

export const layer = Layer.mergeAll(NodeFileSystem.layer, Path.layer)

export default defineProgram(spec, layer, {
  events: { session_start: onSessionStart, agent_end: onAgentEnd },
  commands: { pt },
  tools: {},
  wraps: {}
})
