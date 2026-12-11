/** Local calendar days, so a retro covers the user's day, midnight to midnight. */
import type { Day } from "./digest.ts"

const pad = (n: number): string => String(n).padStart(2, "0")

/** The local calendar day `offsetDays` from the one holding `nowMs`. */
export const localDay = (nowMs: number, offsetDays: number): Day => {
  const now = new Date(nowMs)
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays)
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)
  return {
    date: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    startMs: start.getTime(),
    endMs: end.getTime(),
    offsetMinutes: -start.getTimezoneOffset()
  }
}

/** The local calendar day named `date` (YYYY-MM-DD). */
export const namedDay = (date: string): Day => {
  const [year = 0, month = 1, dayOfMonth = 1] = date.split("-").map(Number)
  return localDay(new Date(year, month - 1, dayOfMonth).getTime(), 0)
}
