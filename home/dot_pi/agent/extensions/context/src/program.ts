import {
  DynamicBorder,
  isReadToolResult,
  type Theme,
  type ToolResultEvent
} from "@earendil-works/pi-coding-agent"
import { type Component, Container, Key, matchesKey, Text } from "@earendil-works/pi-tui"
import { defineProgram, PiApi, PiCommandContext, PiContext } from "@vh/pi-effect/program"
import * as Effect from "effect/Effect"
import * as Path from "effect/Path"
import { homedir } from "node:os"
import {
  buildReport,
  loadedSkills,
  plainStyle,
  type Report,
  reportLines,
  SKILL_LOADED,
  type SkillLoaded,
  skillAt,
  skillRefs,
  type Style
} from "./core.ts"
import { spec } from "./spec.ts"

/** The absolute path a `read` call resolved, as Pi resolves it: `@` stripped, `~` expanded, relative to cwd. */
const readPath = (input: string, cwd: string) =>
  Effect.map(Path.Path, (path) => path.resolve(cwd, input.replace(/^@/, "").replace(/^~(?=\/|$)/, homedir())))

/**
 * Records the first successful read inside a skill's directory as a session
 * entry, so /context can show which skills the session has pulled in.
 * Cost per read: one scan of the command list; a skill read adds one scan of the session entries.
 */
const recordSkillRead = (event: ToolResultEvent) =>
  Effect.gen(function*() {
    if (!isReadToolResult(event) || event.isError || typeof event.input["path"] !== "string") return
    const pi = yield* PiApi
    const ctx = yield* PiContext
    const path = yield* readPath(event.input["path"], ctx.cwd)
    const skill = skillAt(skillRefs(pi.getCommands()), path)
    if (skill === undefined || loadedSkills(ctx.sessionManager.getEntries()).has(skill)) return
    pi.appendEntry<SkillLoaded>(SKILL_LOADED, { name: skill, path })
  })

const themeStyle = (theme: Theme): Style => ({
  heading: (s) => theme.fg("accent", theme.bold(s)),
  label: (s) => theme.fg("muted", s),
  value: (s) => theme.fg("text", s),
  faint: (s) => theme.fg("dim", s),
  system: (s) => theme.fg("accent", s),
  tools: (s) => theme.fg("warning", s),
  conversation: (s) => theme.fg("success", s)
})

const isCloseKey = (data: string): boolean =>
  matchesKey(data, Key.escape) || matchesKey(data, Key.ctrl("c")) || data.toLowerCase() === "q" || data === "\r"

/** The report between two borders; the body is re-laid out when the width changes. */
const contextView = (theme: Theme, report: Report, close: () => void): Component => {
  const style = themeStyle(theme)
  const body = new Text("", 1, 0)
  const container = new Container()
  container.addChild(new DynamicBorder((s) => theme.fg("accent", s)))
  container.addChild(new Text(style.heading("Context") + style.faint("  (Esc/q/Enter to close)"), 1, 0))
  container.addChild(new Text("", 1, 0))
  container.addChild(body)
  container.addChild(new Text("", 1, 0))
  container.addChild(new DynamicBorder((s) => theme.fg("accent", s)))
  let laidOutWidth: number | undefined
  return {
    render: (width) => {
      if (laidOutWidth !== width) {
        body.setText(reportLines(report, style, Math.max(10, Math.min(36, width - 10))).join("\n"))
        laidOutWidth = width
      }
      return container.render(width)
    },
    handleInput: (data) => {
      if (isCloseKey(data)) close()
    },
    invalidate: () => {
      container.invalidate()
      laidOutWidth = undefined
    }
  }
}

const showContext = () =>
  Effect.gen(function*() {
    const pi = yield* PiApi
    const ctx = yield* PiCommandContext
    const report = buildReport({
      cwd: ctx.cwd,
      commands: pi.getCommands(),
      allTools: pi.getAllTools(),
      activeTools: pi.getActiveTools(),
      systemPrompt: ctx.getSystemPrompt(),
      contextFiles: ctx.getSystemPromptOptions().contextFiles ?? [],
      usage: ctx.getContextUsage(),
      branch: ctx.sessionManager.getBranch(),
      entries: ctx.sessionManager.getEntries()
    })
    if (!ctx.hasUI) {
      const content = ["Context", ...reportLines(report, plainStyle, undefined)].join("\n")
      pi.sendMessage({ customType: "context", content, display: true }, { triggerTurn: false })
      return
    }
    yield* Effect.promise(() => ctx.ui.custom<void>((_tui, theme, _keybindings, done) => contextView(theme, report, done)))
  })

export default defineProgram(spec, Path.layer, {
  events: { tool_result: recordSkillRead },
  commands: { context: showContext },
  tools: {},
  wraps: {}
})
