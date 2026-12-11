import { getAgentDir, parseSessionEntries } from "@earendil-works/pi-coding-agent"
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import { defineProgram, PiApi, PiCommandContext } from "@vh/pi-effect/program"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import { homedir } from "node:os"
import { localDay, namedDay } from "./day.ts"
import { type Day, digest, type SessionFile } from "./digest.ts"
import { parseHistory, serializeHistory, upsert } from "./metrics.ts"
import { retroPrompt } from "./prompt.ts"
import { renderDigest } from "./render.ts"
import { spec } from "./spec.ts"

/** Days of metrics the retro prompt shows. */
const TREND_DAYS = 7

/** `/daily-retro` arguments: none (today), `yesterday`, or a date. */
const DayArgument = Schema.Union([
  Schema.Literals(["", "today", "yesterday"]),
  Schema.String.pipe(Schema.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)))
])
const decodeDayArgument = Schema.decodeUnknownOption(DayArgument)

/**
 * The session files with entries possibly in `day`: those modified since it
 * began. Cost: one stat per session file (~3.8k files, ~40 ms ~), and one read
 * of each file kept (~15 files, ~30 MB on a busy day ~).
 */
const sessionFiles = Effect.fn("daily-retro.sessionFiles")(function*(day: Day) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = path.join(getAgentDir(), "sessions")
  const names = (yield* fs.readDirectory(root, { recursive: true })).filter((name) => name.endsWith(".jsonl"))
  const recent = yield* Effect.filter(
    names.map((name) => path.join(root, name)),
    (file) =>
      fs.stat(file).pipe(
        Effect.map((info) => Option.getOrElse(info.mtime, () => new Date(0)).getTime() >= day.startMs),
        Effect.orElseSucceed(() => false)
      ),
    { concurrency: 16 }
  )
  return yield* Effect.forEach(
    recent,
    (file) =>
      Effect.map(fs.readFileString(file), (text): SessionFile => ({ path: file, entries: parseSessionEntries(text) })),
    { concurrency: 4 }
  )
})

const dailyRetro = (args: string) =>
  Effect.gen(function*() {
    const pi = yield* PiApi
    const ctx = yield* PiCommandContext
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    const argument = decodeDayArgument(args.trim())
    if (Option.isNone(argument)) {
      ctx.ui.notify(
        `daily-retro: "${args.trim()}" is not a day. Use /daily-retro, /daily-retro yesterday or /daily-retro YYYY-MM-DD.`,
        "warning"
      )
      return
    }
    const nowMs = yield* Clock.currentTimeMillis
    const day = argument.value === "" || argument.value === "today"
      ? localDay(nowMs, 0)
      : argument.value === "yesterday"
      ? localDay(nowMs, -1)
      : namedDay(argument.value)

    const result = digest(day, yield* sessionFiles(day))

    const retroHome = path.join(getAgentDir(), "retro")
    const digestPath = path.join(retroHome, "digests", `${day.date}.md`)
    const metricsPath = path.join(retroHome, "metrics.jsonl")
    yield* fs.makeDirectory(path.join(retroHome, "digests"), { recursive: true })
    yield* fs.makeDirectory(path.join(retroHome, "reports"), { recursive: true })
    yield* fs.writeFileString(digestPath, renderDigest(result))

    const previous = (yield* fs.exists(metricsPath)) ? parseHistory(yield* fs.readFileString(metricsPath)) : undefined
    if (previous !== undefined && previous.skipped.length > 0) {
      const backup = `${metricsPath}.bad-${nowMs}`
      yield* fs.copyFile(metricsPath, backup)
      ctx.ui.notify(
        `daily-retro: ${metricsPath} lines ${previous.skipped.join(", ")} did not decode. ` +
          `The file is copied to ${backup}, and those lines are left out of the new one.`,
        "warning"
      )
    }
    const history = upsert(previous?.history ?? [], result.metrics)
    yield* fs.writeFileString(metricsPath, serializeHistory(history))

    const trend = history.filter((line) => line.date <= day.date && line.date > localDay(day.startMs, -TREND_DAYS).date)
    const pruneLog = path.join(homedir(), "Library", "Logs", "wt-cleanup.log")
    yield* Effect.promise(() => ctx.waitForIdle())
    pi.sendUserMessage(retroPrompt({ date: day.date, digestPath, retroHome, trend, pruneLog }))
  })

export const layer = Layer.mergeAll(NodeFileSystem.layer, Path.layer)

export default defineProgram(spec, layer, {
  events: {},
  commands: { "daily-retro": dailyRetro },
  tools: {},
  wraps: {}
})
