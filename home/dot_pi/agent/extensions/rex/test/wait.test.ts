import { assert, describe, it } from "@effect/vitest"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Ref from "effect/Ref"
import { type Request, SETTLED, type Settle } from "../src/core.ts"
import {
  LabelTaken,
  NotOpened,
  PromptStalled,
  RexCli,
  RexFailed,
  Terminals,
  type TerminalEnv,
  WaitTimedOut
} from "../src/program.ts"

const env: TerminalEnv = { here: { session: "session:s", block: "block:pi" }, shell: "/bin/zsh" }
const timing = { pollMs: 1, stallMs: 40 }

type Calls = Ref.Ref<ReadonlyArray<ReadonlyArray<string>>>

/** Answers for the calls a wait polls; each queue repeats its last answer once drained. */
interface Script {
  readonly status?: Array<string>
  /** `MISSING` answers as a terminal that no longer exists. */
  readonly process?: Array<string>
  readonly screen?: Array<string>
}

const MISSING = "missing"

const next = (queue: Array<string> | undefined, fallback: string): string =>
  (queue !== undefined && queue.length > 1 ? queue.shift() : queue?.[0]) ?? fallback

const statusJson = (state: string, at: number, msg?: string) =>
  JSON.stringify({ records: [{ state, updated_at: new Date(at).toISOString(), app: "pi", msg }] })

const scriptedCli = (calls: Calls, script: Script) => {
  let opened = 0
  return RexCli.of({
    run: (args) =>
      Effect.gen(function*() {
        yield* Ref.update(calls, (all) => [...all, args])
        const [command = "", sub = ""] = args
        if (command === "run") return `{"block_ids":["block:${opened++ === 0 ? "new" : `new${opened}`}"]}`
        if (command === "capture") return next(script.screen, "line\n")
        if (command === "block" && sub === "call") {
          if (args[4] === "program_status") return next(script.status, `{"records":[]}`)
          const answer = next(script.process, `{"last_exit":null}`)
          if (answer === MISSING) return yield* new RexFailed({ args, code: 3, stderr: "not found", killed: false })
          return answer
        }
        if (command === "block" && sub === "ls") {
          return JSON.stringify({
            blocks: [
              { block_id: "block:pi", label: "shell", creator_name: "com.superlogical.terminal" },
              { block_id: "block:new", label: "pi", creator_name: "com.superlogical.terminal" }
            ]
          })
        }
        return ""
      })
  })
}

const setup = (script: Script = {}) =>
  Effect.gen(function*() {
    const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([])
    const terminals = yield* Terminals.make(scriptedCli(calls, script), env, timing)
    yield* terminals.run({ kind: "Open", program: { kind: "Command", command: "pi" }, cwd: "/r", label: "agent", placement: "right", focus: false })
    return { calls, run: terminals.run }
  })

const failure = <A, E>(exit: Exit.Exit<A, E>): E => {
  if (Exit.isSuccess(exit)) throw new Error("succeeded")
  return Option.getOrThrowWith(Cause.findErrorOption(exit.cause), () => new Error("not a typed failure"))
}

const textOf = (r: { readonly content: ReadonlyArray<{ readonly type: string }> }) =>
  r.content.map((c) => ("text" in c ? String(c.text) : "")).join("")

const prompt = (settle: Settle = { states: SETTLED, timeoutMs: 2000 }): Request => ({
  kind: "Send",
  target: "agent",
  inputs: [{ kind: "Text", text: "do it" }, { kind: "Keys", keys: ["enter"] }],
  settle
})

describe("send with wait", () => {
  it.live("returns once the agent went working and then settled, with its screen", () =>
    Effect.gen(function*() {
      const { calls, run } = yield* setup({
        status: [statusJson("idle", 1000), statusJson("idle", 1000), statusJson("working", 2000), statusJson("done", 3000, "fixed")],
        screen: ["answer\n"]
      })
      const result = yield* run(prompt())
      assert.include(textOf(result), `"agent" settled: pi done: fixed`)
      assert.include(textOf(result), "answer")
      const sent = (yield* Ref.get(calls)).filter((a) => a[0] === "send" || a[0] === "send-key")
      assert.deepStrictEqual(sent, [["send", "-b", "block:new", "--", "do it"], ["send-key", "-b", "block:new", "--", "enter"]])
    }))

  it.live("reports a stall, not success, when the status never moves past the one before the input", () =>
    Effect.gen(function*() {
      const { run } = yield* setup({ status: [statusJson("done", 1000)] })
      assert.instanceOf(failure(yield* Effect.exit(run(prompt()))), PromptStalled)
    }))

  it.live("times out while the agent keeps working", () =>
    Effect.gen(function*() {
      const { run } = yield* setup({ status: [statusJson("idle", 1000), statusJson("working", 2000)] })
      const error = failure(yield* Effect.exit(run(prompt({ states: SETTLED, timeoutMs: 60 }))))
      assert.instanceOf(error, WaitTimedOut)
      assert.include(error.message, "last: pi working")
    }))
})

describe("wait", () => {
  it.live("returns the exit status of the program", () =>
    Effect.gen(function*() {
      const { run } = yield* setup({ process: [`{"last_exit":null}`, `{"last_exit":{"exit_code":2,"error":"exit status 2"}}`] })
      const result = yield* run({ kind: "Wait", target: "agent", condition: { kind: "Exit" }, timeoutMs: 1000 })
      assert.include(textOf(result), `"agent" exited 2 (exit status 2).`)
    }))

  it.live("treats a terminal that closed as ended, and forgets it", () =>
    Effect.gen(function*() {
      const { run } = yield* setup({ process: [MISSING] })
      const result = yield* run({ kind: "Wait", target: "agent", condition: { kind: "Exit" }, timeoutMs: 1000 })
      assert.include(textOf(result), "closed")
      assert.instanceOf(failure(yield* Effect.exit(run({ kind: "Close", target: "agent" }))), NotOpened)
    }))

  it.live("finds output already on screen or arriving later, and names the line", () =>
    Effect.gen(function*() {
      const { run } = yield* setup({ screen: ["booting\n", "booting\nready on :3000\n"] })
      const result = yield* run({ kind: "Wait", target: "agent", condition: { kind: "Output", pattern: /ready/m }, timeoutMs: 1000 })
      assert.include(textOf(result), "ready on :3000")
    }))

  it.live("returns when the agent reaches a wanted state, and times out otherwise", () =>
    Effect.gen(function*() {
      const { run } = yield* setup({ status: [statusJson("working", 1), statusJson("blocked", 2)] })
      const reached = yield* run({ kind: "Wait", target: "agent", condition: { kind: "State", states: ["blocked"] }, timeoutMs: 1000 })
      assert.include(textOf(reached), `is pi blocked`)
      const timedOut = yield* Effect.exit(
        run({ kind: "Wait", target: "agent", condition: { kind: "State", states: ["done"] }, timeoutMs: 20 })
      )
      assert.instanceOf(failure(timedOut), WaitTimedOut)
    }))
})

describe("rename, focus, status, list", () => {
  it.effect("renames an opened terminal, which then answers to the new label only", () =>
    Effect.gen(function*() {
      const { calls, run } = yield* setup()
      yield* run({ kind: "Rename", target: "agent", label: "reviewer" })
      assert.deepStrictEqual((yield* Ref.get(calls)).at(-1), ["block", "rename", "block:new", "reviewer"])
      yield* run({ kind: "Close", target: "reviewer" })
    }))

  it.effect("will not rename a terminal it did not open, or onto a taken label", () =>
    Effect.gen(function*() {
      const { run } = yield* setup()
      assert.instanceOf(failure(yield* Effect.exit(run({ kind: "Rename", target: "block:user", label: "x" }))), NotOpened)
      yield* run({ kind: "Open", program: { kind: "Shell" }, cwd: "/r", label: "other", placement: "tab", focus: false })
      assert.instanceOf(failure(yield* Effect.exit(run({ kind: "Rename", target: "agent", label: "other" }))), LabelTaken)
    }))

  it.effect("focuses any block id", () =>
    Effect.gen(function*() {
      const { calls, run } = yield* setup()
      yield* run({ kind: "Focus", target: "block:user" })
      assert.deepStrictEqual((yield* Ref.get(calls)).at(-1), ["focus", "block:user"])
    }))

  it.effect("reports status and the program", () =>
    Effect.gen(function*() {
      const { run } = yield* setup({
        status: [statusJson("working", 1, "Thinking")],
        process: [`{"last_exit":null,"foreground":{"name":"node","argv0":"pi"}}`]
      })
      const result = yield* run({ kind: "Status", target: "agent" })
      assert.strictEqual(textOf(result), `"agent" (block:new): pi working: Thinking; running pi.`)
    }))

  it.effect("lists the session's panes, marking this Pi and the ones it opened", () =>
    Effect.gen(function*() {
      const { run } = yield* setup({ status: [statusJson("idle", 1)] })
      const text = textOf(yield* run({ kind: "List" }))
      assert.include(text, "block:pi (this Pi)")
      assert.include(text, "- agent block:new (opened here): pi idle")
    }))
})
