/**
 * metrics.jsonl: one Metrics line per day, in date order. A day digested
 * again replaces its line, so re-running /daily-retro is safe.
 */
import { byRule } from "@vh/bash-policy/rules"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type { Metrics } from "./digest.ts"

const Count = Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0)))

/** The line format. A rule added later is missing from older lines; a rule removed lingers in them. */
const MetricsLine = Schema.Struct({
  date: Schema.String.pipe(Schema.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/))),
  sessions: Count,
  prompts: Count,
  toolCalls: Count,
  toolErrors: Count,
  compactions: Count,
  readRaces: Count,
  sleepMinutes: Count,
  rules: Schema.Record(Schema.String, Count)
})

const decodeLine = Schema.decodeUnknownResult(Schema.fromJsonString(MetricsLine))

export interface History {
  readonly history: ReadonlyArray<Metrics>
  /** 1-based numbers of the lines that did not decode. */
  readonly skipped: ReadonlyArray<number>
}

export const parseHistory = (text: string): History => {
  const lines = text.split("\n").map((line, index) => ({ line, number: index + 1 })).filter(({ line }) => line !== "")
  const decoded = lines.map(({ line, number }) => ({ number, result: decodeLine(line) }))
  return {
    history: decoded.flatMap(({ result }) =>
      Result.isSuccess(result)
        ? [{ ...result.success, rules: byRule((rule) => result.success.rules[rule] ?? 0) }]
        : []
    ),
    skipped: decoded.flatMap(({ number, result }) => Result.isFailure(result) ? [number] : [])
  }
}

export const serializeHistory = (history: ReadonlyArray<Metrics>): string =>
  history.map((day) => JSON.stringify(day)).join("\n") + "\n"

/** `history` with `day` in place of any line for the same date, sorted by date. */
export const upsert = (history: ReadonlyArray<Metrics>, day: Metrics): ReadonlyArray<Metrics> =>
  [...history.filter((line) => line.date !== day.date), day].toSorted((a, b) => a.date.localeCompare(b.date))
