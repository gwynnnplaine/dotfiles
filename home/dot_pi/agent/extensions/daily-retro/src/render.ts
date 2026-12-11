/** The digest and the metrics trend as markdown, for the retro to read. */
import { RULE_IDS } from "@vh/bash-policy/rules"
import type { Digest, Metrics, Sample } from "./digest.ts"

/** The metrics columns, in table order, each with its header. */
const COLUMNS: ReadonlyArray<readonly [string, (day: Metrics) => number]> = [
  ["sessions", (day) => day.sessions],
  ["prompts", (day) => day.prompts],
  ["tool calls", (day) => day.toolCalls],
  ["tool errors", (day) => day.toolErrors],
  ["compactions", (day) => day.compactions],
  ["read races", (day) => day.readRaces],
  ["sleep min", (day) => day.sleepMinutes],
  ...RULE_IDS.map((rule): readonly [string, (day: Metrics) => number] => [rule, (day) => day.rules[rule]])
]

/** One row per day, oldest first. */
export const trendTable = (history: ReadonlyArray<Metrics>): string =>
  [
    `| date | ${COLUMNS.map(([header]) => header).join(" | ")} |`,
    `|---|${COLUMNS.map(() => "---:").join("|")}|`,
    ...history.map((day) => `| ${day.date} | ${COLUMNS.map(([, value]) => value(day)).join(" | ")} |`)
  ].join("\n")

const sampleLine = (sample: Sample): string => `- ${sample.time} \`${sample.session}\` ${sample.text}`

export const renderDigest = (digest: Digest): string =>
  [
    `# Pi sessions digest, ${digest.metrics.date}`,
    "",
    "## Metrics",
    "",
    trendTable([digest.metrics]),
    "",
    `## Sessions (${digest.sessions.length}), most friction first`,
    "",
    "| session | prompts | tool errors | rule hits | file |",
    "|---|---:|---:|---:|---|",
    ...digest.sessions.map((session) =>
      `| \`${session.label}\` | ${session.prompts} | ${session.toolErrors} | ${session.ruleHits} | ${session.path} |`
    ),
    "",
    "## Tool errors",
    "",
    ...(digest.errors.length === 0
      ? ["None."]
      : digest.errors.flatMap((tool) => [`### ${tool.tool} (${tool.count})`, "", ...tool.samples.map(sampleLine), ""])),
    "",
    "## Bash policy rule hits",
    "",
    ...RULE_IDS.flatMap((rule) => [
      `### ${rule} (${digest.metrics.rules[rule]})`,
      "",
      ...digest.ruleSamples[rule].map(sampleLine),
      ""
    ]),
    `## Prompts (${digest.prompts.length})`,
    "",
    ...digest.prompts.map(sampleLine),
    ""
  ].join("\n")
