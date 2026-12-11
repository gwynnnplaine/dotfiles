/**
 * One day of Pi sessions as numbers and evidence. The numbers are the
 * day's metrics line: the retro compares them over days to tell whether a
 * change worked. The evidence (prompts, error samples, rule hits) is what the
 * retro reads to find friction. Pure: the program reads the files.
 */
import type { FileEntry, SessionEntry, SessionHeader } from "@earendil-works/pi-coding-agent"
import type { ToolCall, ToolResultMessage } from "@earendil-works/pi-ai"
import { byRule, RULE_IDS, type RuleId, violations } from "@vh/bash-policy/rules"
import { invocations } from "@vh/bash-policy/shell"
import { absurd } from "effect/Function"

/** A local calendar day: its date, its bounds in epoch ms, and the local UTC offset for clock times. */
export interface Day {
  readonly date: string
  readonly startMs: number
  readonly endMs: number
  readonly offsetMinutes: number
}

export interface SessionFile {
  readonly path: string
  readonly entries: ReadonlyArray<FileEntry>
}

/** The day's numbers; one line of metrics.jsonl. */
export interface Metrics {
  readonly date: string
  /** Sessions with at least one entry in the day. */
  readonly sessions: number
  readonly prompts: number
  readonly toolCalls: number
  readonly toolErrors: number
  readonly compactions: number
  /** Reads that found no file while a bash call of the same batch ran (read-after-bash). */
  readonly readRaces: number
  /** Wall minutes spent in bash calls that run `sleep` (bash-policy long-poll). */
  readonly sleepMinutes: number
  /** Bash calls that break each bash-policy rule, blocked or not. */
  readonly rules: Readonly<Record<RuleId, number>>
}

/** One piece of evidence: where and when, and the text. */
export interface Sample {
  readonly session: string
  readonly time: string
  readonly text: string
}

export interface ToolErrors {
  readonly tool: string
  readonly count: number
  readonly samples: ReadonlyArray<Sample>
}

/** One session's share of the day: where to find it, and how rough it was. */
export interface SessionSummary {
  readonly label: string
  readonly path: string
  readonly prompts: number
  readonly toolErrors: number
  readonly ruleHits: number
}

export interface Digest {
  readonly metrics: Metrics
  /** Active sessions, most friction (tool errors and rule hits) first. */
  readonly sessions: ReadonlyArray<SessionSummary>
  readonly prompts: ReadonlyArray<Sample>
  /** Most errors first. */
  readonly errors: ReadonlyArray<ToolErrors>
  readonly ruleSamples: Readonly<Record<RuleId, ReadonlyArray<Sample>>>
}

/** Samples kept per tool and per rule; the counts are complete. */
export const SAMPLES_PER_KIND = 5

/** Characters kept of a prompt, an error line or a command. */
export const SAMPLE_CHARS = 300

const MISSING_FILE = /ENOENT|no such file/i

const isEntry = (entry: FileEntry): entry is SessionEntry => entry.type !== "session"

const isHeader = (entry: FileEntry): entry is SessionHeader => entry.type === "session"

const clip = (text: string): string => {
  const flat = text.trim().replaceAll("\n", " ⏎ ")
  return flat.length <= SAMPLE_CHARS ? flat : `${flat.slice(0, SAMPLE_CHARS)}…`
}

const textOf = (content: string | ReadonlyArray<{ readonly type: string; readonly text?: string }>): string =>
  typeof content === "string"
    ? content
    : content.flatMap((part) => part.type === "text" && part.text !== undefined ? [part.text] : []).join("\n")

const pad = (n: number): string => String(n).padStart(2, "0")

/** `HH:MM` of `timestamp` in the day's local time. */
const clockTime = (day: Day, timestamp: number): string => {
  const local = new Date(timestamp + day.offsetMinutes * 60_000)
  return `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`
}

/** `cwd-basename id-prefix`, enough to find the session file again. */
const sessionLabel = (header: SessionHeader | undefined, path: string): string => {
  const cwd = header?.cwd.split("/").findLast((part) => part !== "") ?? "?"
  const id = header?.id.slice(0, 8) ?? path.split("/").at(-1) ?? path
  return `${cwd} ${id}`
}

const stringArg = (call: ToolCall, key: string): string | undefined => {
  const value = call.arguments[key]
  return typeof value === "string" ? value : undefined
}

const numberArg = (call: ToolCall, key: string): number | undefined => {
  const value = call.arguments[key]
  return typeof value === "number" ? value : undefined
}

/** What one entry tells the digest. */
export type Fact =
  | { readonly kind: "prompt"; readonly sample: Sample }
  | { readonly kind: "call" }
  | { readonly kind: "rule"; readonly rule: RuleId; readonly sample: Sample }
  | { readonly kind: "error"; readonly tool: string; readonly sample: Sample }
  | { readonly kind: "read-race" }
  | { readonly kind: "sleep"; readonly ms: number }
  | { readonly kind: "compaction" }

/** What a tool result needs from the call it answers. */
interface CallFacts {
  readonly hasBashInBatch: boolean
  readonly isSleepingBash: boolean
}

const callFacts = (batch: ReadonlyArray<ToolCall>): ReadonlyMap<string, CallFacts> => {
  const hasBashInBatch = batch.some((call) => call.name === "bash")
  return new Map(batch.map((call) => {
    const command = call.name === "bash" ? stringArg(call, "command") : undefined
    const isSleepingBash = command !== undefined && invocations(command).some((inv) => inv.args[0] === "sleep")
    return [call.id, { hasBashInBatch, isSleepingBash }]
  }))
}

const callFactsOf = (call: ToolCall, sample: (text: string) => Sample): ReadonlyArray<Fact> => {
  const command = call.name === "bash" ? stringArg(call, "command") : undefined
  const broken = command === undefined ? [] : violations({ command, timeout: numberArg(call, "timeout") })
  return [
    { kind: "call" },
    ...broken.map((violation): Fact => ({ kind: "rule", rule: violation.rule, sample: sample(command ?? "") }))
  ]
}

const resultFacts = (
  result: ToolResultMessage,
  call: CallFacts | undefined,
  sample: (text: string) => Sample
): ReadonlyArray<Fact> => {
  const text = textOf(result.content)
  return [
    ...(result.isError ? [{ kind: "error", tool: result.toolName, sample: sample(text.split("\n")[0] ?? "") } as const] : []),
    ...(result.isError && result.toolName === "read" && call?.hasBashInBatch === true && MISSING_FILE.test(text)
      ? [{ kind: "read-race" } as const]
      : []),
    ...(call?.isSleepingBash === true && result.durationMs !== undefined
      ? [{ kind: "sleep", ms: result.durationMs } as const]
      : [])
  ]
}

const isInDay = (day: Day, entry: SessionEntry): boolean => {
  const time = Date.parse(entry.timestamp)
  return time >= day.startMs && time < day.endMs
}

/** The facts of one session file's entries inside the day. */
const factsOf = (day: Day, file: SessionFile, label: string): ReadonlyArray<Fact> => {
  const calls = new Map<string, CallFacts>()
  return file.entries.filter(isEntry).filter((entry) => isInDay(day, entry)).flatMap((entry): ReadonlyArray<Fact> => {
    const sample = (text: string): Sample => ({
      session: label,
      time: clockTime(day, Date.parse(entry.timestamp)),
      text: clip(text)
    })
    if (entry.type === "compaction") return [{ kind: "compaction" }]
    if (entry.type !== "message") return []
    const message = entry.message
    switch (message.role) {
      case "user":
        return [{ kind: "prompt", sample: sample(textOf(message.content)) }]
      case "assistant": {
        const batch = message.content.filter((part): part is ToolCall => part.type === "toolCall")
        for (const [id, facts] of callFacts(batch)) calls.set(id, facts)
        return batch.flatMap((call) => callFactsOf(call, sample))
      }
      case "toolResult":
        return resultFacts(message, calls.get(message.toolCallId), sample)
      case "system":
      case "custom":
      case "bashExecution":
      case "branchSummary":
      case "compactionSummary":
        return []
      default:
        return absurd(message)
    }
  })
}

const count = (facts: ReadonlyArray<Fact>, kind: Fact["kind"]): number =>
  facts.filter((fact) => fact.kind === kind).length

/** What one session file tells one day's digest: small enough to keep after the file's entries are dropped. */
export interface SessionFacts {
  readonly label: string
  readonly path: string
  readonly facts: ReadonlyArray<Fact>
  readonly isActive: boolean
}

export const sessionFacts = (day: Day, file: SessionFile): SessionFacts => {
  const label = sessionLabel(file.entries.find(isHeader), file.path)
  return {
    label,
    path: file.path,
    facts: factsOf(day, file, label),
    isActive: file.entries.some((entry) => isEntry(entry) && isInDay(day, entry))
  }
}

const summaryOf = (session: SessionFacts): SessionSummary => ({
  label: session.label,
  path: session.path,
  prompts: count(session.facts, "prompt"),
  toolErrors: count(session.facts, "error"),
  ruleHits: count(session.facts, "rule")
})

const friction = (session: SessionSummary): number => session.toolErrors + session.ruleHits

export const digest = (day: Day, sessions: ReadonlyArray<SessionFile>): Digest =>
  summarize(day, sessions.map((file) => sessionFacts(day, file)))

export const summarize = (day: Day, perSession: ReadonlyArray<SessionFacts>): Digest => {
  const facts = perSession.flatMap((session) => session.facts)

  const errors = new Map<string, { count: number; samples: Array<Sample> }>()
  const ruleHits = new Map<RuleId, { count: number; samples: Array<Sample> }>(
    RULE_IDS.map((rule) => [rule, { count: 0, samples: [] }])
  )
  const keep = (bucket: { count: number; samples: Array<Sample> }, sample: Sample): void => {
    bucket.count++
    if (bucket.samples.length < SAMPLES_PER_KIND) bucket.samples.push(sample)
  }
  for (const fact of facts) {
    if (fact.kind === "error") {
      const bucket = errors.get(fact.tool) ?? { count: 0, samples: [] }
      errors.set(fact.tool, bucket)
      keep(bucket, fact.sample)
    }
    if (fact.kind === "rule") {
      const bucket = ruleHits.get(fact.rule)
      if (bucket !== undefined) keep(bucket, fact.sample)
    }
  }
  const hitsOf = (rule: RuleId) => ruleHits.get(rule) ?? { count: 0, samples: [] }

  const errorList = [...errors].map(([tool, bucket]) => ({ tool, ...bucket })).toSorted((a, b) => b.count - a.count)
  return {
    sessions: perSession.filter((session) => session.isActive).map(summaryOf)
      .toSorted((a, b) => friction(b) - friction(a)),
    metrics: {
      date: day.date,
      sessions: perSession.filter((session) => session.isActive).length,
      prompts: count(facts, "prompt"),
      toolCalls: count(facts, "call"),
      toolErrors: count(facts, "error"),
      compactions: count(facts, "compaction"),
      readRaces: count(facts, "read-race"),
      sleepMinutes: Math.round(facts.reduce((sum, fact) => sum + (fact.kind === "sleep" ? fact.ms : 0), 0) / 60_000),
      rules: byRule((rule) => hitsOf(rule).count)
    },
    prompts: facts.flatMap((fact) => fact.kind === "prompt" ? [fact.sample] : []),
    errors: errorList,
    ruleSamples: byRule((rule) => hitsOf(rule).samples)
  }
}
