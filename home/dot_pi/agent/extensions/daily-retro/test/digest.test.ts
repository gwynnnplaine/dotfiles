import type { CompactionEntry, FileEntry, SessionHeader } from "@earendil-works/pi-coding-agent"
import type { ToolCall } from "@earendil-works/pi-ai"
import { assert, describe, it } from "@effect/vitest"
import { assistantMessage, messageEntry, toolResultMessage, userMessage } from "@vh/pi-effect/testing"
import { type Day, digest, type SessionFile } from "../src/digest.ts"

const day: Day = { date: "2026-12-10", startMs: Date.UTC(2026, 11, 10), endMs: Date.UTC(2026, 11, 11), offsetMinutes: 0 }

const inDay = "2026-12-10T09:30:00.000Z"
const dayBefore = "2026-12-09T23:59:00.000Z"

const header: SessionHeader = { type: "session", id: "01a2b3c4-dead-beef", timestamp: inDay, cwd: "/Users/me/shop" }

const at = <E extends FileEntry>(entry: E, timestamp: string): E => ({ ...entry, timestamp })

const toolCall = (id: string, name: string, args: ToolCall["arguments"]): ToolCall =>
  ({ type: "toolCall", id, name, arguments: args })

const compaction: CompactionEntry = {
  type: "compaction",
  id: "c1",
  parentId: null,
  timestamp: inDay,
  summary: "",
  firstKeptEntryId: "x",
  tokensBefore: 200_000
}

const session = (entries: ReadonlyArray<FileEntry>): SessionFile => ({ path: "/s/one.jsonl", entries: [header, ...entries] })

describe("digest", () => {
  it("counts only the entries inside the day", () => {
    const result = digest(day, [session([
      at(messageEntry(userMessage("yesterday's question")), dayBefore),
      at(messageEntry(userMessage("fix the cart")), inDay)
    ])])
    assert.strictEqual(result.metrics.prompts, 1)
    assert.strictEqual(result.metrics.sessions, 1)
    assert.deepStrictEqual(result.prompts, [{ session: "shop 01a2b3c4", time: "09:30", text: "fix the cart" }])
  })

  it("counts tool errors by tool, with the first line of each as a sample", () => {
    const result = digest(day, [session([
      at(messageEntry(assistantMessage([toolCall("t1", "edit", { path: "a.ts" })])), inDay),
      at(messageEntry(toolResultMessage({
        toolCallId: "t1",
        toolName: "edit",
        isError: true,
        content: [{ type: "text", text: "Could not find the exact text\nmore detail" }]
      })), inDay)
    ])])
    assert.strictEqual(result.metrics.toolCalls, 1)
    assert.strictEqual(result.metrics.toolErrors, 1)
    assert.deepStrictEqual(result.errors, [{
      tool: "edit",
      count: 1,
      samples: [{ session: "shop 01a2b3c4", time: "09:30", text: "Could not find the exact text" }]
    }])
  })

  it("counts a missing-file read batched with a bash call as a read race", () => {
    const result = digest(day, [session([
      at(messageEntry(assistantMessage([
        toolCall("b1", "bash", { command: "screencapture /tmp/a.png" }),
        toolCall("r1", "read", { path: "/tmp/a.png" }),
        toolCall("r2", "read", { path: "/tmp/b.png" })
      ])), inDay),
      at(messageEntry(toolResultMessage({
        toolCallId: "r1",
        toolName: "read",
        isError: true,
        content: [{ type: "text", text: "ENOENT: no such file or directory, access '/tmp/a.png'" }]
      })), inDay)
    ])])
    assert.strictEqual(result.metrics.readRaces, 1)
  })

  it("counts bash calls by the rule they break, and the minutes spent in bash calls that sleep", () => {
    const result = digest(day, [session([
      at(messageEntry(assistantMessage([
        toolCall("b1", "bash", { command: "while ! test -f done; do sleep 5; done" }),
        toolCall("b2", "bash", { command: "git push --no-verify" }),
        toolCall("b3", "bash", { command: "sleep 2 && curl -s localhost" })
      ])), inDay),
      at(messageEntry(toolResultMessage({ toolCallId: "b1", toolName: "bash", durationMs: 540_000 })), inDay),
      at(messageEntry(toolResultMessage({ toolCallId: "b3", toolName: "bash", durationMs: 60_000 })), inDay)
    ])])
    assert.deepStrictEqual(result.metrics.rules, { "long-poll": 1, "hook-bypass": 1 })
    assert.strictEqual(result.metrics.sleepMinutes, 10)
    assert.deepStrictEqual(result.ruleSamples["hook-bypass"], [
      { session: "shop 01a2b3c4", time: "09:30", text: "git push --no-verify" }
    ])
  })

  it("lists each active session with its friction, the worst first", () => {
    const calm: SessionFile = {
      path: "/s/calm.jsonl",
      entries: [{ ...header, id: "02calm00-0000" }, at(messageEntry(userMessage("thanks")), inDay)]
    }
    const rough = session([
      at(messageEntry(userMessage("no, undo that")), inDay),
      at(messageEntry(assistantMessage([toolCall("b1", "bash", { command: "git commit --no-verify -m x" })])), inDay),
      at(messageEntry(toolResultMessage({ toolCallId: "b1", toolName: "bash", isError: true })), inDay)
    ])
    assert.deepStrictEqual(digest(day, [calm, rough]).sessions, [
      { label: "shop 01a2b3c4", path: "/s/one.jsonl", prompts: 1, toolErrors: 1, ruleHits: 1 },
      { label: "shop 02calm00", path: "/s/calm.jsonl", prompts: 1, toolErrors: 0, ruleHits: 0 }
    ])
  })

  it("counts compactions", () => {
    assert.strictEqual(digest(day, [session([compaction])]).metrics.compactions, 1)
  })

  it("leaves a session with no entry in the day out of the count", () => {
    const result = digest(day, [session([at(messageEntry(userMessage("old")), dayBefore)])])
    assert.strictEqual(result.metrics.sessions, 0)
  })
})
