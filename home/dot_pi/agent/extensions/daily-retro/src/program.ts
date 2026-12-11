import { getAgentDir, parseSessionEntries } from "@earendil-works/pi-coding-agent"
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import { defineProgram, PiApi, PiCommandContext } from "@vh/pi-effect/program"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Result from "effect/Result"
import { homedir } from "node:os"
import { localDay, parsePeriod, type Period, periodErrorMessage } from "./day.ts"
import { type SessionFacts, sessionFacts, summarize } from "./digest.ts"
import { parseHistory, serializeHistory, upsert } from "./metrics.ts"
import { retroPrompt } from "./prompt.ts"
import { renderDigest } from "./render.ts"
import { PERIOD_USAGE, spec } from "./spec.ts"

/** Days of metrics the retro prompt shows, at least. */
const TREND_DAYS = 7

/**
 * Each session file touched since the period began, as its facts per day of
 * the period. A file's entries are dropped once its facts are taken, so memory
 * holds one file per reader. Cost: one stat per session file (~3.8k files,
 * ~30 ms), and one read of each file kept (one busy day: ~30 files, ~160 MB,
 * ~400 ms; a week reads more files, each once).
 */
const periodFacts = Effect.fn("daily-retro.periodFacts")(function*(period: Period, first: Period["days"][number]) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = path.join(getAgentDir(), "sessions")
  const names = (yield* fs.readDirectory(root, { recursive: true })).filter((name) => name.endsWith(".jsonl"))
  const recent = yield* Effect.filter(
    names.map((name) => path.join(root, name)),
    (file) =>
      fs.stat(file).pipe(
        Effect.map((info) => Option.getOrElse(info.mtime, () => new Date(0)).getTime() >= first.startMs),
        Effect.orElseSucceed(() => false)
      ),
    { concurrency: 16 }
  )
  return yield* Effect.forEach(
    recent,
    (file) =>
      Effect.map(fs.readFileString(file), (text): ReadonlyArray<SessionFacts> => {
        const session = { path: file, entries: parseSessionEntries(text) }
        return period.days.map((day) => sessionFacts(day, session))
      }),
    { concurrency: 4 }
  )
})

const dailyRetro = (args: string) =>
  Effect.gen(function*() {
    const pi = yield* PiApi
    const ctx = yield* PiCommandContext
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    const nowMs = yield* Clock.currentTimeMillis
    const parsed = parsePeriod(args, nowMs)
    if (Result.isFailure(parsed)) {
      ctx.ui.notify(`daily-retro: ${periodErrorMessage(parsed.failure)}. Use ${PERIOD_USAGE}.`, "warning")
      return
    }
    const period = parsed.success
    const [first, last] = [period.days[0], period.days.at(-1)]
    if (first === undefined || last === undefined) return

    ctx.ui.notify(`daily-retro: digesting ${period.label}…`, "info")
    const perFile = yield* periodFacts(period, first)
    const digests = period.days.map((day, index) =>
      summarize(day, perFile.flatMap((days) => days[index] === undefined ? [] : [days[index]]))
    )

    const retroHome = path.join(getAgentDir(), "retro")
    const metricsPath = path.join(retroHome, "metrics.jsonl")
    yield* fs.makeDirectory(path.join(retroHome, "digests"), { recursive: true })
    yield* fs.makeDirectory(path.join(retroHome, "reports"), { recursive: true })
    const digestPaths = yield* Effect.forEach(digests, (result) => {
      const digestPath = path.join(retroHome, "digests", `${result.metrics.date}.md`)
      return Effect.as(fs.writeFileString(digestPath, renderDigest(result)), digestPath)
    })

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
    const history = digests.reduce((lines, result) => upsert(lines, result.metrics), previous?.history ?? [])
    yield* fs.writeFileString(metricsPath, serializeHistory(history))

    const trendStart = localDay(last.startMs, -Math.max(TREND_DAYS, period.days.length)).date
    const trend = history.filter((line) => line.date <= last.date && line.date > trendStart)
    const pruneLog = path.join(homedir(), "Library", "Logs", "wt-cleanup.log")
    const lensesPath = path.join(homedir(), ".agents", "skills", "vh-retro", "SKILL.md")
    yield* Effect.promise(() => ctx.waitForIdle())
    pi.sendUserMessage(
      retroPrompt({ label: period.label, lastDate: last.date, digestPaths, retroHome, trend, lensesPath, pruneLog })
    )
  })

export const layer = Layer.mergeAll(NodeFileSystem.layer, Path.layer)

export default defineProgram(spec, layer, {
  events: {},
  commands: { "daily-retro": dailyRetro },
  tools: {},
  wraps: {}
})
