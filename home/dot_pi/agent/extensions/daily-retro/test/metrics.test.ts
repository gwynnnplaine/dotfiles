import { assert, describe, it } from "@effect/vitest"
import type { Metrics } from "../src/digest.ts"
import { parseHistory, upsert } from "../src/metrics.ts"

const metrics = (date: string, prompts: number): Metrics => ({
  date,
  sessions: 1,
  prompts,
  toolCalls: 10,
  toolErrors: 1,
  compactions: 0,
  readRaces: 0,
  sleepMinutes: 0,
  rules: { "long-poll": 0, "hook-bypass": 0 }
})

describe("metrics history", () => {
  it("replaces the line for a day already recorded and keeps the days in order", () => {
    const history = [metrics("2026-12-09", 3), metrics("2026-12-11", 5)]
    assert.deepStrictEqual(
      upsert(upsert(history, metrics("2026-12-10", 4)), metrics("2026-12-11", 6)).map((day) => [day.date, day.prompts]),
      [["2026-12-09", 3], ["2026-12-10", 4], ["2026-12-11", 6]]
    )
  })

  it("reads a line written before a rule existed with that rule at 0", () => {
    const { rules, ...older } = metrics("2026-12-08", 2)
    const line = JSON.stringify({ ...older, rules: { "long-poll": rules["long-poll"] } })
    assert.deepStrictEqual(parseHistory(line).history, [metrics("2026-12-08", 2)])
  })

  it("reads back what it writes, and reports a line it cannot decode", () => {
    const text = [JSON.stringify(metrics("2026-12-09", 3)), "{not json", ""].join("\n")
    const { history, skipped } = parseHistory(text)
    assert.deepStrictEqual(history, [metrics("2026-12-09", 3)])
    assert.deepStrictEqual(skipped, [2])
  })
})
