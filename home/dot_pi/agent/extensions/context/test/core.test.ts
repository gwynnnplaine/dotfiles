import type { SlashCommandInfo } from "@earendil-works/pi-coding-agent"
import { assert, describe, it } from "@effect/vitest"
import { assistantMessage, customEntry, messageEntry, userMessage } from "@vh/pi-effect/testing"
import {
  buildReport,
  extensionLabel,
  loadedSkills,
  plainStyle,
  reportLines,
  sessionTotals,
  SKILL_LOADED,
  skillAt,
  skillRefs,
  windowOf
} from "../src/core.ts"

const command = (name: string, source: SlashCommandInfo["source"], path: string, baseDir?: string): SlashCommandInfo => ({
  name,
  source,
  sourceInfo: { path, source: "local", scope: "user", origin: "top-level", ...(baseDir === undefined ? {} : { baseDir }) }
})

const commands = [
  command("skill:rex", "skill", "/s/rex/SKILL.md", "/s/rex"),
  command("skill:rex-tabs", "skill", "/s/rex/tabs/SKILL.md", "/s/rex/tabs"),
  command("context", "extension", "/x/context/src/index.ts"),
  command("pt", "extension", "/x/pt-words/src/index.ts"),
  command("old", "extension", "/x/whimsical.ts")
]

describe("skillAt", () => {
  const skills = skillRefs(commands)

  it("names the skill whose directory holds the path, deepest first", () => {
    assert.strictEqual(skillAt(skills, "/s/rex/SKILL.md"), "rex")
    assert.strictEqual(skillAt(skills, "/s/rex/guide.md"), "rex")
    assert.strictEqual(skillAt(skills, "/s/rex/tabs/a.md"), "rex-tabs")
  })

  it("does not match a sibling directory sharing the prefix", () => {
    assert.isUndefined(skillAt(skills, "/s/rexx/SKILL.md"))
  })
})

describe("loadedSkills", () => {
  it("collects names from well-formed skill records only", () => {
    const entries = [
      customEntry(SKILL_LOADED, { name: "rex", path: "/s/rex/SKILL.md" }),
      customEntry(SKILL_LOADED, { name: 3 }),
      customEntry("other", { name: "nope", path: "/" })
    ]
    assert.deepStrictEqual([...loadedSkills(entries)], ["rex"])
  })
})

describe("sessionTotals", () => {
  it("sums tokens and cost over assistant messages", () => {
    const reply = assistantMessage([])
    const priced = {
      ...reply,
      usage: { ...reply.usage, totalTokens: 1200, cost: { ...reply.usage.cost, total: 0.25 } }
    }
    const entries = [messageEntry(userMessage("q")), messageEntry(priced), messageEntry(priced)]
    assert.deepStrictEqual(sessionTotals(entries), { tokens: 2400, cost: 0.5 })
  })
})

describe("extensionLabel", () => {
  it("names a package by its directory and a single file by its stem", () => {
    assert.strictEqual(extensionLabel("/x/notify/src/index.ts"), "notify")
    assert.strictEqual(extensionLabel("/x/notify/index.js"), "notify")
    assert.strictEqual(extensionLabel("/x/whimsical.ts"), "whimsical")
  })
})

describe("windowOf", () => {
  const usage = { tokens: 1000, contextWindow: 10_000, percent: 10 }

  it("adds the prompt prefix before the first reply", () => {
    assert.deepStrictEqual(windowOf(usage, 500, false), {
      _tag: "Known",
      size: 10_000,
      used: 1500,
      free: 8500,
      percent: 15,
      conversation: 1000
    })
  })

  it("trusts measured usage once a reply exists", () => {
    const window = windowOf(usage, 500, true)
    assert.strictEqual(window._tag === "Known" ? window.used : undefined, 1000)
  })

  it("is unknown without an estimate, as right after a compaction", () => {
    assert.deepStrictEqual(windowOf({ ...usage, tokens: null }, 500, true), { _tag: "Unknown" })
    assert.deepStrictEqual(windowOf(undefined, 500, true), { _tag: "Unknown" })
  })
})

describe("reportLines", () => {
  it("renders the plain report", () => {
    const report = buildReport({
      cwd: "/repo",
      commands,
      allTools: [],
      activeTools: [],
      systemPrompt: "x".repeat(400),
      contextFiles: [{ path: "/repo/AGENTS.md", content: "y".repeat(40) }],
      usage: undefined,
      branch: [],
      entries: [customEntry(SKILL_LOADED, { name: "rex", path: "/s/rex/SKILL.md" })]
    })
    assert.deepStrictEqual(reportLines(report, plainStyle, undefined), [
      "Window: (unknown)",
      "",
      "System: ~100 tok (AGENTS ~10)",
      "Tools: ~0 tok (0 active)",
      "AGENTS (1): ./AGENTS.md",
      "",
      "Extensions (3): context, pt-words, whimsical",
      "Skills (2): rex, rex-tabs",
      "",
      "Session: 0 tokens · $0.00"
    ])
  })
})
