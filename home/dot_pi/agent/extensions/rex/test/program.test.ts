import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Cause from "effect/Cause"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Ref from "effect/Ref"
import type { Request } from "../src/core.ts"
import { AmbiguousPane, envFrom, LabelTaken, NoSuchPane, NotInRex, OwnPane, RexCli, RexFailed, Terminals, type TerminalEnv } from "../src/program.ts"

const env: TerminalEnv = { here: { session: "session:s", block: "block:pi" }, shell: "/bin/zsh" }

/** A RexCli that records each argv and answers by subcommand; `close` fails as not found for `missing`. */
const fakeCli = (calls: Ref.Ref<ReadonlyArray<ReadonlyArray<string>>>, missing: ReadonlySet<string> = new Set()) =>
  RexCli.of({
    run: (args) =>
      Effect.gen(function*() {
        yield* Ref.update(calls, (all) => [...all, args])
        const [command = ""] = args
        switch (command) {
          case "run":
            return `{"window_id":"window:w","block_ids":["block:new"],"revision":1}`
          case "api":
            return args[4] === "session.view"
              ? `{"windows":[{"window_id":"window:pi","layers":[{"blocks":[{"block_id":"block:pi"}]}]}]}`
              : `{"layer_id":"layer:l","block_ids":["block:float"],"revision":1}`
          case "capture":
            return "one\ntwo\nthree\n"
          case "block":
            if (args[1] === "ls") {
              return JSON.stringify({
                blocks: [
                  { block_id: "block:pi", label: "shell", creator_name: "com.superlogical.terminal" },
                  { block_id: "block:aaaa7460d8", label: "logs", creator_name: "com.superlogical.terminal" },
                  { block_id: "block:bbbb7460d8", label: "logs2", creator_name: "com.superlogical.terminal" }
                ]
              })
            }
            if (missing.has(args[2] ?? "")) {
              return yield* new RexFailed({ args, code: 3, stderr: "not found", killed: false })
            }
            return ""
          default:
            return ""
        }
      })
  })

const setup = (options: { readonly env?: TerminalEnv; readonly missing?: ReadonlySet<string> } = {}) =>
  Effect.gen(function*() {
    const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([])
    const terminals = yield* Terminals.make(fakeCli(calls, options.missing), options.env ?? env)
    return { calls, run: terminals.run }
  })

const open: Request = { kind: "Open", program: { kind: "Shell" }, cwd: "/repo", label: "dev", placement: "tab", focus: false }

/** The typed failure `exit` ended with; throws when it succeeded or died. */
const failure = <A, E>(exit: Exit.Exit<A, E>): E => {
  if (Exit.isSuccess(exit)) throw new Error("succeeded")
  return Option.getOrThrowWith(Cause.findErrorOption(exit.cause), () => new Error("not a typed failure"))
}

describe("Terminals", () => {
  it.effect("tracks an opened terminal by label for send and close", () =>
    Effect.gen(function*() {
      const { calls, run } = yield* setup()
      yield* run(open)
      yield* run({ kind: "Send", target: "dev", inputs: [{ kind: "Text", text: "ls" }, { kind: "Keys", keys: ["enter"] }], settle: undefined })
      const closed = yield* run({ kind: "Close", target: "dev" })
      assert.deepStrictEqual((yield* Ref.get(calls)).slice(1), [
        ["send", "-b", "block:new", "--", "ls"],
        ["send-key", "-b", "block:new", "--", "enter"],
        ["block", "close", "block:new"]
      ])
      assert.deepStrictEqual(closed.content, [{ type: "text", text: `Closed "dev".` }])
      // Closed terminals leave the registry, so the label no longer resolves.
      assert.instanceOf(failure(yield* Effect.exit(run({ kind: "Close", target: "dev" }))), NoSuchPane)
    }))

  it.effect("refuses send, rename and close on Pi's own pane, by label or id", () =>
    Effect.gen(function*() {
      const { calls, run } = yield* setup()
      for (const request of [
        { kind: "Send", target: "shell", inputs: [{ kind: "Text", text: "exit" }], settle: undefined },
        { kind: "Rename", target: "block:pi", label: "x" },
        { kind: "Close", target: "pi" }
      ] as const) {
        assert.instanceOf(failure(yield* Effect.exit(run(request))), OwnPane)
      }
      assert.isFalse((yield* Ref.get(calls)).some((a) => a[0] === "send" || a[1] === "close" || a[1] === "rename"))
    }))

  it.effect("reaches a pane it did not open by label or id ending, as the rex CLI does", () =>
    Effect.gen(function*() {
      const { calls, run } = yield* setup()
      yield* run({ kind: "Close", target: "logs" })
      yield* run({ kind: "Close", target: "block:aaaa7460d8" })
      yield* run({ kind: "Read", target: "a7460d8", lines: 1 })
      const touched = (yield* Ref.get(calls)).filter((a) => a[0] !== "block" || a[1] !== "ls")
      assert.deepStrictEqual(touched, [
        ["block", "close", "block:aaaa7460d8"],
        ["block", "close", "block:aaaa7460d8"],
        ["capture", "-b", "block:aaaa7460d8", "--trim", "--unwrap"]
      ])
    }))

  it.effect("names the session's panes when a target matches none, and asks for a full id when it matches several", () =>
    Effect.gen(function*() {
      const { run } = yield* setup()
      const none = failure(yield* Effect.exit(run({ kind: "Read", target: "nope", lines: 1 })))
      assert.instanceOf(none, NoSuchPane)
      assert.include(none.message, "logs block:aaaa7460d8")
      assert.instanceOf(failure(yield* Effect.exit(run({ kind: "Close", target: "7460d8" }))), AmbiguousPane)
    }))

  it.effect("passes a full block id from another session through", () =>
    Effect.gen(function*() {
      const { calls, run } = yield* setup()
      const id = "block:01a25266-f033-776a-a856-a16d7c7460d8"
      yield* run({ kind: "Close", target: id })
      assert.deepStrictEqual((yield* Ref.get(calls)).at(-1), ["block", "close", id])
    }))

  it.effect("floats over Pi's window, then tracks the float like any terminal", () =>
    Effect.gen(function*() {
      const { calls, run } = yield* setup()
      const opened = yield* run({ ...open, placement: "float" })
      assert.deepStrictEqual(opened.details, { block: "block:float", label: "dev", placement: "float" })
      yield* run({ kind: "Close", target: "dev" })
      const all = yield* Ref.get(calls)
      assert.deepStrictEqual(all[0], ["api", "call", "-s", "session:s", "session.view"])
      assert.include(all[1]?.[5] ?? "", `"window_id":"window:pi"`)
      assert.deepStrictEqual(all[2], ["block", "close", "block:float"])
    }))

  it.effect("rejects a second terminal with a taken label", () =>
    Effect.gen(function*() {
      const { run } = yield* setup()
      yield* run(open)
      assert.instanceOf(failure(yield* Effect.exit(run(open))), LabelTaken)
    }))

  it.effect("reports a terminal closed elsewhere as already closed, and forgets it", () =>
    Effect.gen(function*() {
      const { run } = yield* setup({ missing: new Set(["block:new"]) })
      yield* run(open)
      const closed = yield* run({ kind: "Close", target: "dev" })
      assert.deepStrictEqual(closed.content, [{ type: "text", text: `"dev" was already closed.` }])
    }))

  it.effect("cannot open outside a Rex terminal", () =>
    Effect.gen(function*() {
      const { calls, run } = yield* setup({ env: envFrom({ SHELL: "/bin/zsh" }) })
      assert.instanceOf(failure(yield* Effect.exit(run(open))), NotInRex)
      assert.deepStrictEqual(yield* Ref.get(calls), [])
    }))
})

describe("envFrom", () => {
  it("is in Rex with REX_BLOCK alone, the block standing in for the session", () => {
    assert.deepStrictEqual(envFrom({ REX_BLOCK: "block:b" }).here, { session: "block:b", block: "block:b" })
    assert.deepStrictEqual(envFrom({ REX_SESSION: "", REX_BLOCK: "block:b" }).here, { session: "block:b", block: "block:b" })
    assert.deepStrictEqual(envFrom({ REX_SESSION: "session:s", REX_BLOCK: "block:b" }).here, {
      session: "session:s",
      block: "block:b"
    })
  })

  it("is outside Rex without REX_BLOCK", () => {
    assert.isUndefined(envFrom({ REX_SESSION: "session:s" }).here)
    assert.isUndefined(envFrom({ REX_BLOCK: "" }).here)
    assert.strictEqual(envFrom({}).shell, "/bin/zsh")
  })
})
