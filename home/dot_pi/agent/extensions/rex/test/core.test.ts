import { assert, describe, it } from "@effect/vitest"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import {
  type AgentStatus,
  captureArgs,
  DEFAULT_LINES,
  DEFAULT_TIMEOUT_MS,
  panesOf,
  processOf,
  SETTLED,
  statusOf,
  stepTurn,
  findOpened,
  lastLines,
  openArgs,
  openedBlock,
  parseRequest,
  type Request,
  sendArgs,
  windowOf
} from "../src/core.ts"
import type { RexParams } from "../src/spec.ts"

const parse = (params: RexParams) => parseRequest(params, "/repo")

const parsed = (params: RexParams): Request => {
  const result = parse(params)
  if (Result.isFailure(result)) throw new Error(result.failure.message)
  return result.success
}

const reason = (params: RexParams): string => {
  const result = parse(params)
  if (Result.isSuccess(result)) throw new Error(`parsed: ${JSON.stringify(result.success)}`)
  return result.failure.message
}

const here = { session: "session:s", block: "block:pi" }

describe("parseRequest", () => {
  it("opens a background tab with a shell in the session's directory by default", () => {
    assert.deepStrictEqual(parsed({ action: "open" }), {
      kind: "Open",
      program: { kind: "Shell" },
      cwd: "/repo",
      label: "shell",
      placement: "tab",
      focus: false
    })
  })

  it("labels a command by its first word", () => {
    const request = parsed({ action: "open", command: "  pnpm dev --port 3000" })
    assert.strictEqual(request.kind === "Open" ? request.label : undefined, "pnpm")
  })

  it("sends text before keys", () => {
    assert.deepStrictEqual(parsed({ action: "send", block: "dev", text: "rs", keys: ["enter"] }), {
      kind: "Send",
      target: "dev",
      inputs: [{ kind: "Text", text: "rs" }, { kind: "Keys", keys: ["enter"] }],
      settle: undefined
    })
  })

  it("reads the default line count", () => {
    assert.deepStrictEqual(parsed({ action: "read", block: "dev" }), { kind: "Read", target: "dev", lines: DEFAULT_LINES })
  })

  it("rejects a parameter the action does not read, naming the ones it does", () => {
    assert.strictEqual(
      reason({ action: "close", block: "dev", text: "x" }),
      "rex close: text not used by close; it reads block."
    )
  })

  it("requires a block for read, send and close", () => {
    for (const action of ["read", "send", "close"] as const) {
      assert.include(reason({ action }), "block is required")
    }
  })

  it("requires text or keys for send", () => {
    assert.strictEqual(reason({ action: "send", block: "dev" }), "rex send: set text, keys, or both.")
  })
})

describe("argv", () => {
  it("opens a tab in Pi's session, a split beside Pi's block", () => {
    const open = parsed({ action: "open", command: "pnpm dev", label: "dev" })
    if (open.kind !== "Open") throw new Error("not open")
    assert.deepStrictEqual(openArgs(open, here, "/bin/zsh", undefined), [
      "run",
      "--json",
      "--focus=false",
      "--label",
      "dev",
      "-c",
      "/repo",
      "-s",
      "session:s",
      "--interactive",
      "--keep-open",
      "--",
      "/bin/zsh",
      "-c",
      "pnpm dev"
    ])
    assert.includeMembers([...openArgs({ ...open, placement: "below" }, here, "/bin/zsh", undefined)], [
      "--split",
      "below",
      "-b",
      "block:pi"
    ])
  })

  it("floats over the given window through session.new_layer, keeping a command's terminal open", () => {
    const open = parsed({ action: "open", command: "htop", label: "top", placement: "float" })
    if (open.kind !== "Open") throw new Error("not open")
    const args = openArgs(open, here, "/bin/zsh", "window:pi")
    assert.deepStrictEqual(args.slice(0, 5), ["api", "call", "-s", "session:s", "session.new_layer"])
    assert.deepStrictEqual(JSON.parse(args[5] ?? ""), {
      window_id: "window:pi",
      bounds: [0.1, 0.1, 0.8, 0.8],
      focus: false,
      layout: {
        block: {
          flavor: "com.superlogical.terminal.shell",
          label: "top",
          options: {
            cwd: "/repo",
            command: ["/bin/zsh", "-c", "htop"],
            interactive: true,
            exit: { on_completion: false }
          }
        }
      }
    })
    // Without a window, the server picks the active one.
    const shell = parsed({ action: "open", placement: "float" })
    if (shell.kind !== "Open") throw new Error("not open")
    assert.notProperty(JSON.parse(openArgs(shell, here, "/bin/zsh", undefined)[5] ?? ""), "window_id")
  })

  it("never lets text read as a flag", () => {
    assert.deepStrictEqual(sendArgs("block:b", { kind: "Text", text: "-rf" }), ["send", "-b", "block:b", "--", "-rf"])
    assert.deepStrictEqual(sendArgs("block:b", { kind: "Keys", keys: ["ctrl+c"] }), [
      "send-key",
      "-b",
      "block:b",
      "--",
      "ctrl+c"
    ])
  })

  it("always names the block it captures", () => {
    assert.deepStrictEqual(captureArgs("block:b").slice(0, 3), ["capture", "-b", "block:b"])
  })
})

describe("openedBlock", () => {
  it("takes the first block id rex run printed", () => {
    assert.strictEqual(openedBlock(`{"window_id":"window:w","block_ids":["block:b"],"revision":1}`), "block:b")
  })

  it("is undefined for output without one", () => {
    assert.isUndefined(openedBlock(`{"block_ids":[]}`))
    assert.isUndefined(openedBlock("not json"))
  })
})

describe("windowOf", () => {
  const view = JSON.stringify({
    active_window_id: "window:user",
    windows: [
      { window_id: "window:user", layers: [{ kind: "tiled", blocks: [{ block_id: "block:user" }] }] },
      {
        window_id: "window:pi",
        layers: [
          { kind: "tiled", blocks: [{ block_id: "block:other" }] },
          { kind: "floating", blocks: [{ block_id: "block:pi" }] }
        ]
      }
    ]
  })

  it("finds the window holding a block, in any layer", () => {
    assert.strictEqual(windowOf(view, "block:pi"), "window:pi")
  })

  it("is undefined for a block in no window, or output that does not decode", () => {
    assert.isUndefined(windowOf(view, "block:gone"))
    assert.isUndefined(windowOf("not json", "block:pi"))
  })
})

describe("findOpened", () => {
  const registry = new Map([["block:b", { block: "block:b", label: "dev" }]])

  it("finds by block id or label", () => {
    assert.strictEqual(findOpened(registry, "block:b")?.label, "dev")
    assert.strictEqual(findOpened(registry, "dev")?.block, "block:b")
    assert.isUndefined(findOpened(registry, "other"))
  })
})

describe("lastLines", () => {
  it.prop(
    "keeps min(n, total) trailing lines and counts the rest",
    [Schema.Array(Schema.String), Schema.Int],
    ([raw, k]) => {
      const all = raw.map((line) => line.replaceAll("\n", ""))
      const n = 1 + (Math.abs(k) % 50)
      const total = Math.max(1, all.length) // "" is one empty line
      const out = lastLines(`${all.join("\n")}\n`, n) // capture output always ends with a newline
      assert.strictEqual(out.omitted, Math.max(0, total - n))
      assert.strictEqual(out.text.split("\n").length, Math.min(n, total))
      assert.isTrue(all.join("\n").endsWith(out.text))
    }
  )
})

describe("parseRequest: wait, send with wait, and the herdr-parity actions", () => {
  it("waits for exit by default, with a 600 s timeout", () => {
    assert.deepStrictEqual(parsed({ action: "wait", block: "dev" }), {
      kind: "Wait",
      target: "dev",
      condition: { kind: "Exit" },
      timeoutMs: DEFAULT_TIMEOUT_MS
    })
  })

  it("matches a literal pattern as text, a regex pattern as a regex", () => {
    const literal = parsed({ action: "wait", block: "dev", pattern: "ready (1.2s)" })
    const regex = parsed({ action: "wait", block: "dev", pattern: "^ready", regex: true, timeout: 5 })
    if (literal.kind !== "Wait" || literal.condition.kind !== "Output") throw new Error("not an output wait")
    if (regex.kind !== "Wait" || regex.condition.kind !== "Output") throw new Error("not an output wait")
    assert.isTrue(literal.condition.pattern.test("x ready (1.2s) y"))
    assert.isFalse(literal.condition.pattern.test("ready (1s2s)"))
    assert.isTrue(regex.condition.pattern.test("log\nready now"))
    assert.strictEqual(regex.timeoutMs, 5000)
  })

  it("rejects conflicting or malformed wait conditions", () => {
    assert.include(reason({ action: "wait", block: "a", pattern: "x", states: ["idle"] }), "not both")
    assert.include(reason({ action: "wait", block: "a", regex: true }), "only with pattern")
    assert.include(reason({ action: "wait", block: "a", pattern: "(", regex: true }), "not a valid regular expression")
  })

  it("settles a send with wait on the settled states by default; refuses states without wait", () => {
    const request = parsed({ action: "send", block: "agent", text: "go", keys: ["enter"], wait: true })
    assert.deepStrictEqual(request.kind === "Send" ? request.settle : undefined, {
      states: SETTLED,
      timeoutMs: DEFAULT_TIMEOUT_MS
    })
    assert.include(reason({ action: "send", block: "agent", text: "go", states: ["done"] }), "only with wait")
  })

  it("parses rename, focus, status and list", () => {
    assert.deepStrictEqual(parsed({ action: "rename", block: "a", label: "b" }), { kind: "Rename", target: "a", label: "b" })
    assert.include(reason({ action: "rename", block: "a" }), "label is required")
    assert.deepStrictEqual(parsed({ action: "focus", block: "a" }), { kind: "Focus", target: "a" })
    assert.deepStrictEqual(parsed({ action: "status", block: "a" }), { kind: "Status", target: "a" })
    assert.deepStrictEqual(parsed({ action: "list" }), { kind: "List" })
    assert.include(reason({ action: "list", block: "a" }), "not used by list")
  })
})

const record = (state: string, at: string, extra: object = {}) => ({ state, updated_at: at, ...extra })
const out = (...records: ReadonlyArray<object>) => JSON.stringify({ records })

describe("statusOf", () => {

  it("takes the newest record, reading an unknown state as idle", () => {
    const status = Result.getOrThrow(statusOf(out(
      record("working", "2026-01-01T00:00:01Z", { app: "pi", msg: "old" }),
      record("weird", "2026-01-01T00:00:02Z", { effective_app: "pi" })
    )))
    assert.strictEqual(status?.state, "idle")
    assert.strictEqual(status?.app, "pi")
    assert.strictEqual(status?.updatedAt, Date.parse("2026-01-01T00:00:02Z"))
  })

  it("is undefined with no records, a failure for output that does not decode", () => {
    assert.isUndefined(Result.getOrThrow(statusOf(out())))
    assert.isTrue(Result.isFailure(statusOf("nope")))
  })
})

const at = (state: AgentStatus["state"], updatedAt: number): AgentStatus => ({
  state,
  updatedAt,
  app: "pi",
  msg: undefined,
  waitingFor: undefined
})
const ctx = (isPastStall: boolean) => ({ states: SETTLED, sentAt: 100, isPastStall })

describe("stepTurn", () => {

  it("starts on any unsettled state, then settles on a settled one", () => {
    assert.deepStrictEqual(stepTurn({ kind: "Sent" }, at("working", 200), ctx(false)), { kind: "Started" })
    assert.deepStrictEqual(stepTurn({ kind: "Started" }, at("working", 300), ctx(true)), { kind: "Started" })
    assert.deepStrictEqual(stepTurn({ kind: "Started" }, at("done", 400), ctx(true)), {
      kind: "Settled",
      status: at("done", 400)
    })
  })

  it("does not settle on the status from before the input", () => {
    assert.deepStrictEqual(stepTurn({ kind: "Sent" }, at("done", 100), ctx(false)), { kind: "Sent" })
    assert.deepStrictEqual(stepTurn({ kind: "Sent" }, at("done", 100), ctx(true)), { kind: "Stalled" })
    assert.deepStrictEqual(stepTurn({ kind: "Sent" }, undefined, ctx(true)), { kind: "Stalled" })
  })

  it("settles a turn too fast to see from a report newer than the input, once past the stall", () => {
    assert.deepStrictEqual(stepTurn({ kind: "Sent" }, at("done", 150), ctx(false)), { kind: "Sent" })
    assert.deepStrictEqual(stepTurn({ kind: "Sent" }, at("done", 150), ctx(true)), {
      kind: "Settled",
      status: at("done", 150)
    })
  })
})

describe("panesOf and processOf", () => {
  it("decodes rex block ls, marking terminals", () => {
    const panes = Result.getOrThrow(panesOf(JSON.stringify({
      blocks: [
        { block_id: "block:a", label: "dev", creator_name: "com.superlogical.terminal", window_id: "window:w" },
        { block_id: "block:b" }
      ]
    })))
    assert.deepStrictEqual(panes, [
      { block: "block:a", label: "dev", window: "window:w", isTerminal: true },
      { block: "block:b", label: "", window: undefined, isTerminal: false }
    ])
  })

  it("decodes a running and an exited program", () => {
    assert.deepStrictEqual(Result.getOrThrow(processOf(`{"last_exit":null,"foreground":{"name":"node","argv0":"pi"}}`)), {
      foreground: "pi",
      exit: undefined
    })
    assert.deepStrictEqual(Result.getOrThrow(processOf(`{"last_exit":{"exit_code":1,"error":"exit status 1"}}`)), {
      foreground: undefined,
      exit: { code: 1, error: "exit status 1" }
    })
  })
})
