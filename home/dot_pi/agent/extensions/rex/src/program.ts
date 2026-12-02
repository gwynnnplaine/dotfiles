import type { AgentToolResult, ExtensionAPI } from "@earendil-works/pi-coding-agent"
import { defineProgram, PiApi, PiToolContext } from "@vh/pi-effect/program"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import { absurd } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Ref from "effect/Ref"
import { join } from "node:path"
import {
  captureArgs,
  closeArgs,
  findOpened,
  type Here,
  isBlockId,
  lastLines,
  openArgs,
  type Opened,
  openedBlock,
  parseRequest,
  type Registry,
  type Request,
  sendArgs,
  viewArgs,
  windowOf
} from "./core.ts"
import { spec } from "./spec.ts"

/** The rex CLI's exit code for a target that does not exist. */
const NOT_FOUND = 3

/** Each rex call; the CLI's own per-request limit is 10 s. */
const TIMEOUT_MS = 15_000

/** Above a full scrollback (about 64 MiB), so a capture is never cut short. */
const MAX_OUTPUT_BYTES = 96 * 1024 * 1024

export class RexFailed extends Data.TaggedError("RexFailed")<{
  readonly args: ReadonlyArray<string>
  readonly code: number
  readonly stderr: string
  readonly killed: boolean
}> {
  override get message() {
    const why = this.killed ? `stopped after ${TIMEOUT_MS / 1000} s or by an abort` : `exited ${this.code}`
    return `rex ${this.args.join(" ")} ${why}: ${this.stderr.trim() || "(no stderr)"}`
  }
}

export class NotInRex extends Data.TaggedError("NotInRex")<{}> {
  override get message() {
    return "rex open: this Pi does not run in a Rex terminal (REX_BLOCK is unset), so there is no session to open a tab in. Start Pi from a Rex terminal."
  }
}

export class NotOpened extends Data.TaggedError("NotOpened")<{
  readonly action: "read" | "send" | "close"
  readonly target: string
  readonly opened: ReadonlyArray<string>
}> {
  override get message() {
    const opened = this.opened.length === 0 ? "none" : this.opened.join(", ")
    const hint = this.action === "read"
      ? "Pass one of their labels, or a block id from `rex block ls`."
      : `${this.action} reaches only terminals this session opened; open one first.`
    return `rex ${this.action}: no terminal "${this.target}" among those this session opened (${opened}). ${hint}`
  }
}

export class LabelTaken extends Data.TaggedError("LabelTaken")<{ readonly label: string; readonly block: string }> {
  override get message() {
    return `rex open: label "${this.label}" already names ${this.block}, which this session opened. Pick another label, or close that one first.`
  }
}

/** `rex run` succeeded but printed no block id: a terminal may have opened. */
export class OpenUncertain extends Data.TaggedError("OpenUncertain")<{ readonly label: string; readonly stdout: string }> {
  override get message() {
    return `rex open: rex run exited 0 but printed no block id (${this.stdout.trim().slice(0, 200) || "empty"}), so a terminal labelled "${this.label}" may be open and untracked. Check with \`rex block ls\` before opening again.`
  }
}

/** The rex CLI. The seam tests replace. */
export class RexCli extends Context.Service<RexCli, {
  /** stdout of `rex <args>`; fails on a nonzero exit, a timeout, or an abort. */
  readonly run: (args: ReadonlyArray<string>) => Effect.Effect<string, RexFailed>
}>()("rex/RexCli") {
  /** Runs `$REX_BIN_DIR/rex` when set (Rex terminals set it; PATH may lack rex), else `rex` on PATH. */
  static readonly fromPi = (pi: ExtensionAPI, bin: string) =>
    RexCli.of({
      run: Effect.fn("rex.cli")(function*(args) {
        yield* Effect.annotateCurrentSpan({ "rex.args": args.join(" ") })
        const result = yield* Effect.tryPromise({
          try: (signal) => pi.exec(bin, [...args], { signal, timeout: TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES }),
          catch: (cause) => new RexFailed({ args, code: -1, stderr: String(cause), killed: false })
        })
        if (result.code !== 0 || result.killed) {
          return yield* new RexFailed({ args, code: result.code, stderr: result.stderr, killed: result.killed })
        }
        return result.stdout
      })
    })

  static readonly layer = Layer.effect(
    RexCli,
    Effect.map(PiApi, (pi) => {
      const dir = process.env["REX_BIN_DIR"]
      return RexCli.fromPi(pi, dir === undefined || dir === "" ? "rex" : join(dir, "rex"))
    })
  )
}

export type TerminalError = RexFailed | NotInRex | NotOpened | LabelTaken | OpenUncertain

/** A tool result: the text the model reads, and details for the transcript. */
export type Reply = AgentToolResult<Record<string, unknown>>

const reply = (text: string, details: Record<string, unknown>): Reply => ({ content: [{ type: "text", text }], details })

/** The environment a terminal is opened from, read once at the boundary. */
export interface TerminalEnv {
  /** Undefined outside a Rex terminal: then `open` fails, and read takes block ids only. */
  readonly here: Here | undefined
  /** The shell a command runs in, so its syntax and PATH are the user's. */
  readonly shell: string
}

/**
 * Pi is in Rex when REX_BLOCK is set. Current Rex sets only REX_BLOCK; the CLI
 * takes a block id wherever a session goes and uses the session holding it,
 * so the block stands in for REX_SESSION when that is unset.
 */
export const envFrom = (env: NodeJS.ProcessEnv): TerminalEnv => {
  const block = env["REX_BLOCK"]
  const session = env["REX_SESSION"]
  const here = block === undefined || block === ""
    ? undefined
    : { session: session === undefined || session === "" ? block : session, block }
  return { here, shell: env["SHELL"] || "/bin/zsh" }
}

/**
 * Runs requests against Rex and keeps the registry of terminals this session
 * opened; send and close resolve their target there only. One rex call per
 * request, one per input for send.
 */
export class Terminals extends Context.Service<Terminals, {
  readonly run: (request: Request) => Effect.Effect<Reply, TerminalError>
}>()("rex/Terminals") {
  static readonly make = (cli: RexCli["Service"], env: TerminalEnv) =>
    Effect.gen(function*() {
      const registry = yield* Ref.make<Registry>(new Map())
      const labels = Effect.map(Ref.get(registry), (r) => [...r.values()].map((o) => o.label))

      const opened = (action: "send" | "close", target: string) =>
        Effect.gen(function*() {
          const found = findOpened(yield* Ref.get(registry), target)
          if (found === undefined) return yield* new NotOpened({ action, target, opened: yield* labels })
          return found
        })

      const forget = (block: string) =>
        Ref.update(registry, (r) => new Map([...r].filter(([id]) => id !== block)))

      const run = Effect.fn("rex.request")(function*(request: Request) {
        yield* Effect.annotateCurrentSpan({ "rex.action": request.kind })
        switch (request.kind) {
          case "Open": {
            if (env.here === undefined) return yield* new NotInRex()
            const taken = findOpened(yield* Ref.get(registry), request.label)
            if (taken !== undefined) return yield* new LabelTaken({ label: request.label, block: taken.block })
            // A float lands over Pi's window, not whichever one the user is viewing.
            const window = request.placement === "float"
              ? windowOf(yield* cli.run(viewArgs(env.here)), env.here.block)
              : undefined
            const stdout = yield* cli.run(openArgs(request, env.here, env.shell, window))
            const block = openedBlock(stdout)
            if (block === undefined) return yield* new OpenUncertain({ label: request.label, stdout })
            const entry: Opened = { block, label: request.label }
            yield* Ref.update(registry, (r) => new Map([...r, [block, entry]]))
            const kind = request.placement === "tab"
              ? "tab"
              : request.placement === "float"
              ? "floating pane"
              : `pane (${request.placement})`
            const view = request.focus ? "focused" : "in the background"
            return reply(
              `Opened ${kind} "${request.label}" (${block}) in ${request.cwd}, ${view}. Pass block "${request.label}" to read, send or close.`,
              { ...entry, placement: request.placement }
            )
          }
          case "Read": {
            const found = findOpened(yield* Ref.get(registry), request.target)
            const block = found?.block ?? (isBlockId(request.target) ? request.target : undefined)
            if (block === undefined) {
              return yield* new NotOpened({ action: "read", target: request.target, opened: yield* labels })
            }
            const screen = lastLines(yield* cli.run(captureArgs(block)), request.lines)
            const head = screen.omitted > 0 ? `[${screen.omitted} earlier lines omitted]\n` : ""
            return reply(head + screen.text, { block, omitted: screen.omitted })
          }
          case "Send": {
            const target = yield* opened("send", request.target)
            for (const input of request.inputs) yield* cli.run(sendArgs(target.block, input))
            return reply(`Sent to "${target.label}". Read it to see the effect.`, { ...target })
          }
          case "Close": {
            const target = yield* opened("close", request.target)
            const closed = yield* cli.run(closeArgs(target.block)).pipe(
              Effect.as(true),
              Effect.catchIf((e) => e.code === NOT_FOUND, () => Effect.succeed(false))
            )
            yield* forget(target.block)
            return reply(closed ? `Closed "${target.label}".` : `"${target.label}" was already closed.`, { ...target })
          }
          default:
            return absurd<never>(request)
        }
      })

      return Terminals.of({ run })
    })

  static readonly layer = Layer.effect(
    Terminals,
    Effect.flatMap(RexCli, (cli) => Terminals.make(cli, envFrom(process.env)))
  ).pipe(Layer.provide(RexCli.layer))
}

export default defineProgram(spec, Terminals.layer, {
  events: {},
  commands: {},
  tools: {
    rex: (params) =>
      Effect.gen(function*() {
        const ctx = yield* PiToolContext
        const request = yield* Effect.fromResult(parseRequest(params, ctx.cwd))
        return yield* Terminals.use((terminals) => terminals.run(request))
      })
  }
})
