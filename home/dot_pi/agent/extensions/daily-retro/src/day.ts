/**
 * Local calendar days, so a retro covers the user's day, midnight to midnight.
 * `/daily-retro <args>` decodes into a PeriodRequest (the grammar), which
 * `resolve` turns into days once today is known.
 */
import { absurd } from "effect/Function"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import * as SchemaTransformation from "effect/SchemaTransformation"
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

/** The longest period one run digests: each day costs a read of every session file touched since. */
export const MAX_DAYS = 31

const DateString = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/),
    Schema.makeFilter((date: string) => namedDay(date).date === date || `${date} is not a calendar date`)
  )
)

const DayCount = Schema.NumberFromString.pipe(
  Schema.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: MAX_DAYS }))
)

/** A period before today is known: days counted back from today, or two dates. */
export const PeriodRequest = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("trailing"), days: Schema.Int, endOffset: Schema.Int }),
  Schema.Struct({ kind: Schema.Literal("between"), from: Schema.String, to: Schema.String })
])
export type PeriodRequest = typeof PeriodRequest.Type

const trailing = (days: number, endOffset: number): PeriodRequest => ({ kind: "trailing", days, endOffset })

const PeriodName = Schema.Literals(["", "today", "yesterday", "last week"])

/** The periods known by name; a name without its period is a compile error. */
export const NAMED_PERIODS: { readonly [Name in typeof PeriodName.Type]: PeriodRequest } = {
  "": trailing(1, 0),
  today: trailing(1, 0),
  yesterday: trailing(1, -1),
  "last week": trailing(7, 0)
}

/** A grammar rule: text matching `form` decodes to the request `read` builds from its parts. */
const rule = <S extends Schema.Top>(form: S, read: (parts: S["Type"]) => PeriodRequest) =>
  form.pipe(Schema.decodeTo(PeriodRequest, { decode: SchemaGetter.transform(read), encode: SchemaGetter.forbiddenEncoding }))

/** The grammar, tried in order. */
const Period = Schema.String.pipe(
  Schema.decode(SchemaTransformation.trim()),
  Schema.decode(SchemaTransformation.toLowerCase()),
  Schema.decodeTo(Schema.Union([
    rule(PeriodName, (name) => NAMED_PERIODS[name]),
    rule(Schema.TemplateLiteralParser(["last ", DayCount, " days"]), ([, days]) => trailing(days, 0)),
    rule(Schema.TemplateLiteralParser([DateString, "..", DateString]), ([from, , to]) => ({ kind: "between", from, to })),
    rule(DateString, (date) => ({ kind: "between", from: date, to: date }))
  ]))
)

const decodePeriod = Schema.decodeUnknownResult(Period)

/** Consecutive local days, oldest first, and the name reports and messages use for them. */
export interface Period {
  readonly label: string
  readonly days: ReadonlyArray<Day>
}

export type PeriodError =
  | { readonly kind: "Unreadable"; readonly text: string }
  | { readonly kind: "Future"; readonly label: string }
  | { readonly kind: "Reversed"; readonly label: string }
  | { readonly kind: "TooLong"; readonly label: string; readonly days: number }

export const periodErrorMessage = (error: PeriodError): string => {
  switch (error.kind) {
    case "Unreadable":
      return `"${error.text}" is not a period`
    case "Future":
      return `${error.label} ends after today`
    case "Reversed":
      return `${error.label} ends before it starts`
    case "TooLong":
      return `${error.label} is ${error.days} days; at most ${MAX_DAYS} fit in one run`
    default:
      return absurd(error)
  }
}

const span = (first: Day, last: Day): Period => {
  const days: Array<Day> = []
  for (let day = first; day.startMs <= last.startMs; day = localDay(day.startMs, 1)) days.push(day)
  return { label: first.date === last.date ? first.date : `${first.date}..${last.date}`, days }
}

/** The days `request` names, counted from the day holding `nowMs`. */
export const resolve = (request: PeriodRequest, nowMs: number): Result.Result<Period, PeriodError> => {
  switch (request.kind) {
    case "trailing":
      return Result.succeed(span(localDay(nowMs, request.endOffset + 1 - request.days), localDay(nowMs, request.endOffset)))
    case "between": {
      const label = request.from === request.to ? request.from : `${request.from}..${request.to}`
      const first = namedDay(request.from)
      const last = namedDay(request.to)
      if (last.startMs > localDay(nowMs, 0).startMs) return Result.fail({ kind: "Future", label })
      if (first.startMs > last.startMs) return Result.fail({ kind: "Reversed", label })
      const period = span(first, last)
      return period.days.length > MAX_DAYS
        ? Result.fail({ kind: "TooLong", label, days: period.days.length })
        : Result.succeed(period)
    }
    default:
      return absurd(request)
  }
}

/** The period `/daily-retro <args>` names, or why it names none. */
export const parsePeriod = (args: string, nowMs: number): Result.Result<Period, PeriodError> =>
  Result.flatMap(
    Result.mapError(decodePeriod(args), (): PeriodError => ({ kind: "Unreadable", text: args.trim() })),
    (request) => resolve(request, nowMs)
  )
