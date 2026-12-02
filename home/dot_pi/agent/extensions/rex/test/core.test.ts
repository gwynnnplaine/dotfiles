import { assert, describe, it } from "@effect/vitest"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import {
  captureArgs,
  DEFAULT_LINES,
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
      inputs: [{ kind: "Text", text: "rs" }, { kind: "Keys", keys: ["enter"] }]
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
