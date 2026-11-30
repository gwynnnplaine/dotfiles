/**
 * The /context report as data: built from what Pi already holds (commands,
 * tools, system prompt inputs, session entries), then rendered as styled lines.
 * Token counts are estimates at ~4 characters per token.
 */
import type { ContextUsage, SessionEntry, SlashCommandInfo, ToolInfo } from "@earendil-works/pi-coding-agent"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/** Custom entry type recording that the session read a skill's files. */
export const SKILL_LOADED = "context:skill_loaded"

export const SkillLoaded = Schema.Struct({ name: Schema.String, path: Schema.String })
export type SkillLoaded = typeof SkillLoaded.Type

export const estimateTokens = (text: string): number => Math.ceil(text.length / 4)

export const formatUsd = (cost: number): string => {
  if (!Number.isFinite(cost) || cost <= 0) return "$0.00"
  if (cost >= 1) return `$${cost.toFixed(2)}`
  if (cost >= 0.1) return `$${cost.toFixed(3)}`
  return `$${cost.toFixed(4)}`
}

export interface SkillRef {
  readonly name: string
  readonly filePath: string
  readonly baseDir: string
}

export const skillRefs = (commands: ReadonlyArray<SlashCommandInfo>): ReadonlyArray<SkillRef> =>
  commands.flatMap((command) =>
    command.source === "skill" && command.sourceInfo.baseDir !== undefined
      ? [{
        name: command.name.replace(/^skill:/, ""),
        filePath: command.sourceInfo.path,
        baseDir: command.sourceInfo.baseDir
      }]
      : []
  )

/** The skill whose directory holds `absPath`; the deepest directory wins when skills nest. */
export const skillAt = (skills: ReadonlyArray<SkillRef>, absPath: string): string | undefined => {
  let best: SkillRef | undefined
  for (const skill of skills) {
    const isInside = absPath === skill.filePath || absPath.startsWith(`${skill.baseDir}/`)
    if (isInside && (best === undefined || skill.baseDir.length > best.baseDir.length)) best = skill
  }
  return best?.name
}

const decodeSkillLoaded = Schema.decodeUnknownOption(SkillLoaded)

export const loadedSkills = (entries: ReadonlyArray<SessionEntry>): ReadonlySet<string> => {
  const names = new Set<string>()
  for (const entry of entries) {
    if (entry.type !== "custom" || entry.customType !== SKILL_LOADED) continue
    const record = decodeSkillLoaded(entry.data)
    if (Option.isSome(record)) names.add(record.value.name)
  }
  return names
}

export interface Totals {
  readonly tokens: number
  readonly cost: number
}

export const sessionTotals = (entries: ReadonlyArray<SessionEntry>): Totals => {
  let tokens = 0
  let cost = 0
  for (const entry of entries) {
    if (entry.type !== "message" || entry.message.role !== "assistant") continue
    tokens += entry.message.usage.totalTokens
    cost += entry.message.usage.cost.total
  }
  return { tokens, cost }
}

/** Each declared tool sends its name, description and JSON parameter schema; the schema is most of it. */
export const toolTokens = (active: ReadonlyArray<string>, all: ReadonlyArray<ToolInfo>): number => {
  const byName = new Map(all.map((tool) => [tool.name, tool]))
  let tokens = 0
  for (const name of active) {
    const tool = byName.get(name)
    tokens += estimateTokens(`${name}\n${tool?.description ?? ""}\n${JSON.stringify(tool?.parameters ?? {})}`)
  }
  return tokens
}

/** `…/notify/src/index.ts` → `notify`; `…/whimsical.ts` → `whimsical`. */
export const extensionLabel = (entryPath: string): string => {
  const parts = entryPath.split("/").filter((part) => part.length > 0)
  if (/^index\.[cm]?[jt]s$/.test(parts.at(-1) ?? "")) parts.pop()
  if (parts.at(-1) === "src") parts.pop()
  return (parts.at(-1) ?? entryPath).replace(/\.[cm]?[jt]s$/, "")
}

export const shortenPath = (path: string, cwd: string): string =>
  path === cwd ? "." : path.startsWith(`${cwd}/`) ? `./${path.slice(cwd.length + 1)}` : path

export type Window =
  | { readonly kind: "Unknown" }
  | {
    readonly kind: "Known"
    readonly size: number
    readonly used: number
    readonly free: number
    readonly percent: number
    readonly conversation: number
  }

export type KnownWindow = Extract<Window, { readonly kind: "Known" }>

/**
 * Window use. Pi's estimate starts from the last reply's measured usage, which
 * already counts the system prompt and tool schemas; before the first reply it
 * counts messages only, so the prefix is added. Pi reports no estimate right
 * after a compaction.
 */
export const windowOf = (
  usage: ContextUsage | undefined,
  prefixTokens: number,
  hasMeasuredUsage: boolean
): Window => {
  if (usage === undefined || usage.tokens === null || usage.contextWindow <= 0) return { kind: "Unknown" }
  const used = hasMeasuredUsage ? usage.tokens : prefixTokens + usage.tokens
  return {
    kind: "Known",
    size: usage.contextWindow,
    used,
    free: Math.max(0, usage.contextWindow - used),
    percent: (used / usage.contextWindow) * 100,
    conversation: Math.max(0, used - prefixTokens)
  }
}

export const hasMeasuredUsage = (branch: ReadonlyArray<SessionEntry>): boolean =>
  branch.some((entry) => entry.type === "message" && entry.message.role === "assistant")

export interface Report {
  readonly window: Window
  readonly systemTokens: number
  readonly contextFileTokens: number
  readonly toolsTokens: number
  readonly activeTools: number
  readonly contextFiles: ReadonlyArray<string>
  readonly extensions: ReadonlyArray<string>
  readonly skills: ReadonlyArray<string>
  readonly loadedSkills: ReadonlySet<string>
  readonly session: Totals
}

export interface ReportInputs {
  readonly cwd: string
  readonly commands: ReadonlyArray<SlashCommandInfo>
  readonly allTools: ReadonlyArray<ToolInfo>
  readonly activeTools: ReadonlyArray<string>
  readonly systemPrompt: string
  readonly contextFiles: ReadonlyArray<{ readonly path: string; readonly content: string }>
  readonly usage: ContextUsage | undefined
  readonly branch: ReadonlyArray<SessionEntry>
  readonly entries: ReadonlyArray<SessionEntry>
}

const byName = (a: string, b: string): number => a.localeCompare(b)

export const buildReport = (inputs: ReportInputs): Report => {
  const systemTokens = estimateTokens(inputs.systemPrompt)
  const toolsTokens = toolTokens(inputs.activeTools, inputs.allTools)
  const extensions = new Set(
    inputs.commands.flatMap((command) =>
      command.source === "extension" ? [extensionLabel(command.sourceInfo.path)] : []
    )
  )
  return {
    window: windowOf(inputs.usage, systemTokens + toolsTokens, hasMeasuredUsage(inputs.branch)),
    systemTokens,
    contextFileTokens: inputs.contextFiles.reduce((sum, file) => sum + estimateTokens(file.content), 0),
    toolsTokens,
    activeTools: inputs.activeTools.length,
    contextFiles: inputs.contextFiles.map((file) => shortenPath(file.path, inputs.cwd)),
    extensions: [...extensions].toSorted(byName),
    skills: skillRefs(inputs.commands).map((skill) => skill.name).toSorted(byName),
    loadedSkills: loadedSkills(inputs.entries),
    session: sessionTotals(inputs.entries)
  }
}

/** Colour roles the report uses; the plain style maps each to identity. */
export interface Style {
  readonly heading: (s: string) => string
  readonly label: (s: string) => string
  readonly value: (s: string) => string
  readonly faint: (s: string) => string
  readonly system: (s: string) => string
  readonly tools: (s: string) => string
  readonly conversation: (s: string) => string
}

const identity = (s: string): string => s

export const plainStyle: Style = {
  heading: identity,
  label: identity,
  value: identity,
  faint: identity,
  system: identity,
  tools: identity,
  conversation: identity
}

const BLOCK = "█"

/** `width` columns split in proportion to system, tools, conversation and free tokens. */
export const usageBar = (window: KnownWindow, report: Report, width: number, style: Style): string => {
  const columns = (tokens: number) => Math.round((tokens / window.size) * width)
  const system = columns(report.systemTokens)
  const tools = columns(report.toolsTokens)
  const conversation = columns(window.conversation)
  const free = Math.max(0, width - system - tools - conversation)
  return style.system(BLOCK.repeat(system)) + style.tools(BLOCK.repeat(tools)) +
    style.conversation(BLOCK.repeat(conversation)) + style.faint(BLOCK.repeat(free))
}

const list = (items: ReadonlyArray<string>, render: (item: string) => string, style: Style): string =>
  items.length === 0 ? style.value("(none)") : items.map(render).join(style.label(", "))

const n = (value: number) => value.toLocaleString("en-US")

/** The report as lines. `barWidth` adds the usage bar and its legend. */
export const reportLines = (report: Report, style: Style, barWidth: number | undefined): ReadonlyArray<string> => {
  const lines: Array<string> = []
  const { window } = report
  if (window.kind === "Unknown") {
    lines.push(style.label("Window: ") + style.faint("(unknown)"))
  } else {
    lines.push(
      style.label("Window: ") + style.value(`~${n(window.used)} / ${n(window.size)}`) +
        style.label(`  (${window.percent.toFixed(1)}% used, ~${n(window.free)} left)`)
    )
    if (barWidth !== undefined) {
      lines.push(
        `${usageBar(window, report, barWidth, style)} ${style.faint("sys")}${style.system(BLOCK)} ` +
          `${style.faint("tools")}${style.tools(BLOCK)} ${style.faint("convo")}${style.conversation(BLOCK)} ` +
          `${style.faint("free")}${style.faint(BLOCK)}`
      )
    }
  }
  lines.push("")
  lines.push(
    style.label("System: ") + style.value(`~${n(report.systemTokens)} tok`) +
      style.label(` (AGENTS ~${n(report.contextFileTokens)})`)
  )
  lines.push(
    style.label("Tools: ") + style.value(`~${n(report.toolsTokens)} tok`) +
      style.label(` (${report.activeTools} active)`)
  )
  lines.push(style.label(`AGENTS (${report.contextFiles.length}): `) + list(report.contextFiles, style.value, style))
  lines.push("")
  lines.push(style.label(`Extensions (${report.extensions.length}): `) + list(report.extensions, style.value, style))
  lines.push(
    style.label(`Skills (${report.skills.length}): `) +
      list(report.skills, (name) => report.loadedSkills.has(name) ? style.conversation(name) : style.label(name), style)
  )
  lines.push("")
  lines.push(
    style.label("Session: ") + style.value(`${n(report.session.tokens)} tokens`) + style.label(" · ") +
      style.value(formatUsd(report.session.cost))
  )
  return lines
}
