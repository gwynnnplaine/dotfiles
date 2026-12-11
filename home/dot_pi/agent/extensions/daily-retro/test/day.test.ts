import { assert, describe, it } from "@effect/vitest"
import { localDay, namedDay } from "../src/day.ts"

describe("local days", () => {
  it("names yesterday across a month boundary, midnight to midnight", () => {
    const yesterday = localDay(new Date(2026, 11, 1, 9, 30).getTime(), -1)
    assert.strictEqual(yesterday.date, "2026-11-30")
    assert.strictEqual(yesterday.startMs, new Date(2026, 10, 30).getTime())
    assert.strictEqual(yesterday.endMs, new Date(2026, 11, 1).getTime())
  })

  it("reads a named date as that local day", () => {
    assert.deepStrictEqual(namedDay("2026-12-10"), localDay(new Date(2026, 11, 10, 15).getTime(), 0))
  })
})
