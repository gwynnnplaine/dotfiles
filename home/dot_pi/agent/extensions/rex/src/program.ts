import type { AgentToolResult, ExtensionAPI } from "@earendil-works/pi-coding-agent"
import { defineProgram, PiApi, PiToolContext } from "@vh/pi-effect/program"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import { absurd } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Ref from "effect/Ref"
import { join } from "node:path"
import * as Clock from "effect/Clock"
import * as Result from "effect/Result"
import {
  type AgentStatus,
  callArgs,
  captureArgs,
  closeArgs,
  type Condition,
  describeCondition,
  describeStatus,
  findOpened,
  focusArgs,
  type Here,
  isBlockId,
  lastLines,
  listArgs,
  openArgs,
  type Opened,
  matchPane,
  openedBlock,
  type Pane,
  panesOf,
  parseRequest,
  processOf,
  type ProcessInfo,
  type Registry,
  renameArgs,
  type Request,
  sendArgs,
  type Settle,
  statusOf,
  stepTurn,
  type Turn,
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

export class NotInRex extends Data.TaggedError("NotInRex")<{ readonly action: "open" | "list" }> {
  override get message() {
    return `rex ${this.action}: this Pi does not run in a Rex terminal (REX_BLOCK is unset), so it has no session to work in. Start Pi from a Rex terminal.`
  }
}

/** Rex answered a call with output its schema does not describe: a Rex version this tool does not know. */
export class UnexpectedOutput extends Data.TaggedError("UnexpectedOutput")<{
  readonly args: ReadonlyArray<string>
  readonly reason: string
}> {
  override get message() {
    return `rex ${this.args.join(" ")}: output did not decode (${this.reason.slice(0, 300)}). Check \`rex version\`; this tool may need updating for it.`
  }
}

/** The wait ran out; nothing was stopped, and the condition may still come. */
export class WaitTimedOut extends Data.TaggedError("WaitTimedOut")<{
  readonly action: "wait" | "send"
  readonly label: string
  readonly awaited: string
  readonly seconds: number
  readonly last: string
}> {
  override get message() {
    return `rex ${this.action}: "${this.label}" did not reach ${this.awaited} within ${this.seconds} s (last: ${this.last}). Nothing was stopped; wait again with a longer timeout, or read it.`
  }
}

/** No status report followed the input, so it may not have reached an agent. */
export class PromptStalled extends Data.TaggedError("PromptStalled")<{
  readonly label: string
  readonly seconds: number
  readonly last: string
}> {
  override get message() {
    return `rex send: "${this.label}" reported no new status within ${this.seconds} s of the input (last: ${this.last}), so the input was typed but may not have started a turn: the pane may not run an agent that reports status, or it was busy. Read it before sending again.`
  }
}

type Targeted = "read" | "send" | "wait" | "status" | "rename" | "focus" | "close"

const paneList = (panes: ReadonlyArray<Pane>): string =>
  panes.length === 0 ? "none" : panes.map((p) => `${p.label || "(no label)"} ${p.block}`).join(", ")

export class NoSuchPane extends Data.TaggedError("NoSuchPane")<{
  readonly action: Targeted
  readonly target: string
  readonly panes: ReadonlyArray<Pane>
}> {
  override get message() {
    return `rex ${this.action}: no pane "${this.target}" in this session (panes: ${paneList(this.panes)}). Pass a label, a block id, or an id ending from \`list\`.`
  }
}

export class AmbiguousPane extends Data.TaggedError("AmbiguousPane")<{
  readonly action: Targeted
  readonly target: string
  readonly panes: ReadonlyArray<Pane>
}> {
  override get message() {
    return `rex ${this.action}: "${this.target}" names ${this.panes.length} panes (${paneList(this.panes)}). Pass a full block id.`
  }
}

/** Pi typing into, renaming or closing its own pane would cut off the session doing it. */
export class OwnPane extends Data.TaggedError("OwnPane")<{ readonly action: "send" | "rename" | "close"; readonly block: string }> {
  override get message() {
    return `rex ${this.action}: ${this.block} is this Pi's own pane; ${this.action} reaches every pane but this one.`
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

export type TerminalError =
  | RexFailed
  | NotInRex
  | NoSuchPane
  | AmbiguousPane
  | OwnPane
  | LabelTaken
  | OpenUncertain
  | UnexpectedOutput
  | WaitTimedOut
  | PromptStalled

/** Timing for waits; tests shorten it. */
export interface Timing {
  /** Between two polls of a waited-on terminal. */
  readonly pollMs: number
  /** How long `send` with `wait` gives the agent to report the turn starting. */
  readonly stallMs: number
}

export const DEFAULT_TIMING: Timing = { pollMs: 1000, stallMs: 10_000 }

/** Lines of screen a wait's reply ends with, so the model rarely needs a read after it. */
const TAIL_LINES = 40

/** Longer than any id ending: "block:" and a UUID. */
const FULL_ID_MIN = 40

/** The most panes `list` asks for a status, one rex call each, eight at a time. */
const MAX_LISTED = 32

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
  static readonly make = (cli: RexCli["Service"], env: TerminalEnv, timing: Timing = DEFAULT_TIMING) => {
    const decoded = <A>(args: ReadonlyArray<string>, decode: (stdout: string) => Result.Result<A, string>) =>
      Effect.flatMap(cli.run(args), (stdout) =>
        Result.match(decode(stdout), {
          onFailure: (reason) => Effect.fail(new UnexpectedOutput({ args, reason })),
          onSuccess: Effect.succeed
        }))

    const statusOfBlock = (block: string) => decoded(callArgs(block, "program_status"), statusOf)
    const processOfBlock = (block: string) => decoded(callArgs(block, "process"), processOf)
    const screen = (block: string) => cli.run(captureArgs(block))
    const tail = (block: string) => Effect.map(screen(block), (text) => lastLines(text, TAIL_LINES).text)

    /**
     * Polls `probe` every pollMs until it yields a value or `timeoutMs`
     * passes (undefined then). Bounded by the deadline; Pi's abort interrupts the sleep.
     */
    const poll = <A, E>(probe: Effect.Effect<A | undefined, E>, timeoutMs: number) =>
      Effect.gen(function*() {
        const deadline = (yield* Clock.currentTimeMillis) + timeoutMs
        while (true) {
          const hit = yield* probe
          if (hit !== undefined) return hit
          if ((yield* Clock.currentTimeMillis) >= deadline) return undefined
          yield* Effect.sleep(timing.pollMs)
        }
      })

    /** Polls the agent's status after an input until the turn settles (see `Turn`). */
    const settleTurn = (target: Opened, settle: Settle, lastReportAt: number) =>
      Effect.gen(function*() {
        let turn: Turn = { kind: "Sent" }
        let last: AgentStatus | undefined
        const stallAt = (yield* Clock.currentTimeMillis) + timing.stallMs
        const probe = Effect.gen(function*() {
          last = yield* statusOfBlock(target.block)
          if (turn.kind === "Settled" || turn.kind === "Stalled") return turn
          const now = yield* Clock.currentTimeMillis
          turn = stepTurn(turn, last, { states: settle.states, sentAt: lastReportAt, isPastStall: now >= stallAt })
          return turn.kind === "Settled" || turn.kind === "Stalled" ? turn : undefined
        })
        const end = yield* poll(probe, settle.timeoutMs)
        if (end === undefined) {
          return yield* new WaitTimedOut({
            action: "send",
            label: target.label,
            awaited: `state ${settle.states.join(" or ")}`,
            seconds: settle.timeoutMs / 1000,
            last: describeStatus(last)
          })
        }
        if (end.kind === "Stalled") {
          return yield* new PromptStalled({ label: target.label, seconds: timing.stallMs / 1000, last: describeStatus(last) })
        }
        return end.status
      })

    return Effect.gen(function*() {
      const registry = yield* Ref.make<Registry>(new Map())

      /**
       * The pane `target` names: a terminal this session opened (by label or
       * id), else a pane in Pi's session as the rex CLI reads targets (id, id
       * ending, label). A full block id outside the session passes through.
       * One `rex block ls` call when the registry misses.
       */
      const resolve = (action: Targeted, target: string) =>
        Effect.gen(function*() {
          const found = findOpened(yield* Ref.get(registry), target)
          if (found !== undefined) return found
          if (env.here === undefined) {
            if (isBlockId(target)) return { block: target, label: target }
            return yield* new NoSuchPane({ action, target, panes: [] })
          }
          const panes = yield* decoded(listArgs(env.here), panesOf)
          const match = matchPane(panes, target)
          switch (match.kind) {
            case "Found":
              return { block: match.pane.block, label: match.pane.label || match.pane.block }
            case "Ambiguous":
              return yield* new AmbiguousPane({ action, target, panes: match.panes })
            case "None":
              if (isBlockId(target) && target.length > FULL_ID_MIN) return { block: target, label: target }
              return yield* new NoSuchPane({ action, target, panes })
            default:
              return absurd<never>(match)
          }
        })

      type WaitEnd =
        | { readonly kind: "Exited"; readonly exit: NonNullable<ProcessInfo["exit"]> }
        | { readonly kind: "Closed" }
        | { readonly kind: "Matched"; readonly line: string }
        | { readonly kind: "Reached"; readonly status: AgentStatus }

      const waitFor = (target: Opened, condition: Condition, timeoutMs: number) =>
        Effect.gen(function*() {
          let last = "nothing yet"
          const probe: Effect.Effect<WaitEnd | undefined, TerminalError> = (() => {
            switch (condition.kind) {
              case "Exit":
                return processOfBlock(target.block).pipe(
                  Effect.map((p): WaitEnd | undefined => {
                    last = p.foreground === undefined ? "running" : `running ${p.foreground}`
                    return p.exit === undefined ? undefined : { kind: "Exited", exit: p.exit }
                  }),
                  Effect.catchIf(
                    (e): e is RexFailed => e instanceof RexFailed && e.code === NOT_FOUND,
                    () => Effect.succeed<WaitEnd>({ kind: "Closed" })
                  )
                )
              case "Output":
                return Effect.map(screen(target.block), (text): WaitEnd | undefined => {
                  const match = condition.pattern.exec(text)
                  last = "no match"
                  if (match === null) return undefined
                  const start = text.lastIndexOf("\n", match.index) + 1
                  const end = text.indexOf("\n", match.index)
                  return { kind: "Matched", line: text.slice(start, end === -1 ? undefined : end) }
                })
              case "State":
                return Effect.map(statusOfBlock(target.block), (status): WaitEnd | undefined => {
                  last = describeStatus(status)
                  const reached = status !== undefined
                    && (condition.states as ReadonlyArray<string>).includes(status.state)
                  return reached ? { kind: "Reached", status } : undefined
                })
              default:
                return absurd(condition)
            }
          })()
          const end = yield* poll(probe, timeoutMs)
          if (end === undefined) {
            return yield* new WaitTimedOut({
              action: "wait",
              label: target.label,
              awaited: describeCondition(condition),
              seconds: timeoutMs / 1000,
              last
            })
          }
          return end
        })

      /** Like `resolve`, refusing Pi's own pane. */
      const notSelf = (action: "send" | "rename" | "close", target: string) =>
        Effect.gen(function*() {
          const found = yield* resolve(action, target)
          if (found.block === env.here?.block) return yield* new OwnPane({ action, block: found.block })
          return found
        })

      const forget = (block: string) =>
        Ref.update(registry, (r) => new Map([...r].filter(([id]) => id !== block)))

      const run = Effect.fn("rex.request")(function*(request: Request) {
        yield* Effect.annotateCurrentSpan({ "rex.action": request.kind })
        switch (request.kind) {
          case "Open": {
            if (env.here === undefined) return yield* new NotInRex({ action: "open" })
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
            const { block } = yield* resolve("read", request.target)
            const shown = lastLines(yield* screen(block), request.lines)
            const head = shown.omitted > 0 ? `[${shown.omitted} earlier lines omitted]\n` : ""
            return reply(head + shown.text, { block, omitted: shown.omitted })
          }
          case "Send": {
            const target = yield* notSelf("send", request.target)
            const settle = request.settle
            const before = settle === undefined ? undefined : yield* statusOfBlock(target.block)
            const lastReportAt = before?.updatedAt ?? 0
            for (const input of request.inputs) yield* cli.run(sendArgs(target.block, input))
            if (settle === undefined) {
              return reply(`Sent to "${target.label}". Read it to see the effect.`, { ...target })
            }
            const status = yield* settleTurn(target, settle, lastReportAt)
            const text = yield* tail(target.block)
            return reply(
              `"${target.label}" settled: ${describeStatus(status)}. Last ${TAIL_LINES} lines:\n${text}`,
              { ...target, state: status.state }
            )
          }
          case "Wait": {
            const target = yield* resolve("wait", request.target)
            const end = yield* waitFor(target, request.condition, request.timeoutMs)
            const head = (() => {
              switch (end.kind) {
                case "Exited":
                  return `"${target.label}" exited ${end.exit.code}${end.exit.error === undefined ? "" : ` (${end.exit.error})`}.`
                case "Closed":
                  return `"${target.label}" closed; its exit status is gone with it.`
                case "Matched":
                  return `"${target.label}" shows ${describeCondition(request.condition)}: ${end.line}`
                case "Reached":
                  return `"${target.label}" is ${describeStatus(end.status)}.`
                default:
                  return absurd<string>(end)
              }
            })()
            if (end.kind === "Closed") {
              yield* forget(target.block)
              return reply(head, { ...target, end: end.kind })
            }
            const text = yield* tail(target.block)
            return reply(`${head} Last ${TAIL_LINES} lines:\n${text}`, { ...target, end: end.kind })
          }
          case "Status": {
            const target = yield* resolve("status", request.target)
            const [status, proc] = yield* Effect.all([statusOfBlock(target.block), processOfBlock(target.block)])
            const program = proc.exit === undefined
              ? `running ${proc.foreground ?? "(unknown)"}`
              : `exited ${proc.exit.code}`
            return reply(
              `"${target.label}" (${target.block}): ${describeStatus(status)}; ${program}.`,
              { ...target, state: status?.state, foreground: proc.foreground, exit: proc.exit?.code }
            )
          }
          case "List": {
            if (env.here === undefined) return yield* new NotInRex({ action: "list" })
            const here = env.here
            const panes = yield* decoded(listArgs(here), panesOf)
            const mine = yield* Ref.get(registry)
            const shown = panes.slice(0, MAX_LISTED)
            const lines = yield* Effect.forEach(shown, (pane) =>
              Effect.gen(function*() {
                const status = pane.isTerminal ? yield* statusOfBlock(pane.block) : undefined
                const ours = mine.get(pane.block)
                const who = pane.block === here.block ? " (this Pi)" : ours === undefined ? "" : " (opened here)"
                return `- ${ours?.label ?? pane.label} ${pane.block}${who}: ${describeStatus(status)}`
              }), { concurrency: 8 })
            const more = panes.length > shown.length ? `\n[${panes.length - shown.length} more panes not shown]` : ""
            return reply(`${panes.length} panes in this session:\n${lines.join("\n")}${more}`, { count: panes.length })
          }
          case "Rename": {
            const target = yield* notSelf("rename", request.target)
            const taken = findOpened(yield* Ref.get(registry), request.label)
            if (taken !== undefined && taken.block !== target.block) {
              return yield* new LabelTaken({ label: request.label, block: taken.block })
            }
            yield* cli.run(renameArgs(target.block, request.label))
            const entry: Opened = { block: target.block, label: request.label }
            yield* Ref.update(registry, (r) => new Map([...r, [target.block, entry]]))
            return reply(`Renamed "${target.label}" to "${request.label}".`, { ...entry })
          }
          case "Focus": {
            const target = yield* resolve("focus", request.target)
            yield* cli.run(focusArgs(target.block))
            return reply(`Focused "${target.label}".`, { ...target })
          }
          case "Close": {
            const target = yield* notSelf("close", request.target)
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
  }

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
