import { assert, describe, it } from "@effect/vitest"
import * as Result from "effect/Result"
import { localDay, MAX_DAYS, namedDay, parsePeriod } from "../src/day.ts"

const now = new Date(2026, 11, 1, 9, 30).getTime()

const datesOf = (args: string) => Result.map(parsePeriod(args, now), (period) => ({
  label: period.label,
  dates: period.days.map((day) => day.date)
}))

describe("local days", () => {
  it("names yesterday across a month boundary, midnight to midnight", () => {
    const yesterday = localDay(now, -1)
    assert.strictEqual(yesterday.date, "2026-11-30")
    assert.strictEqual(yesterday.startMs, new Date(2026, 10, 30).getTime())
    assert.strictEqual(yesterday.endMs, new Date(2026, 11, 1).getTime())
  })

  it("reads a named date as that local day", () => {
    assert.deepStrictEqual(namedDay("2026-12-10"), localDay(new Date(2026, 11, 10, 15).getTime(), 0))
  })
})

describe("parsePeriod", () => {
  it.each([
    ["", "2026-12-01", ["2026-12-01"]],
    ["today", "2026-12-01", ["2026-12-01"]],
    ["yesterday", "2026-11-30", ["2026-11-30"]],
    ["2026-11-20", "2026-11-20", ["2026-11-20"]],
    ["last 3 days", "2026-11-29..2026-12-01", ["2026-11-29", "2026-11-30", "2026-12-01"]],
    ["  Last Week ", "2026-11-25..2026-12-01", [
      "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"
    ]],
    ["2026-11-29..2026-11-30", "2026-11-29..2026-11-30", ["2026-11-29", "2026-11-30"]]
  ])("reads %j as %s", (args, label, dates) => {
    assert.deepStrictEqual(datesOf(args), Result.succeed({ label, dates }))
  })

  it.each([
    ["last fortnight", "Unreadable"],
    ["2026-11-31", "Unreadable"],
    [`last ${MAX_DAYS + 1} days`, "Unreadable"],
    ["last 0 days", "Unreadable"],
    ["2026-12-02", "Future"],
    ["2026-11-30..2026-11-29", "Reversed"],
    ["2026-01-01..2026-11-30", "TooLong"]
  ])("refuses %j as %s", (args, tag) => {
    const result = parsePeriod(args, now)
    assert.strictEqual(Result.isFailure(result) ? result.failure.kind : "decoded", tag)
  })
})
