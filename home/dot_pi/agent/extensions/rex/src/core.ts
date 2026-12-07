/**
 * The rex tool without I/O: tool parameters parsed into a `Request`, each
 * request turned into `rex` CLI argv, `rex run --json` output decoded, and the
 * registry of terminals this session opened.
 */
import * as Data from "effect/Data"
import { absurd } from "effect/Function"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { AGENT_STATES, type RexParams } from "./spec.ts"

export type Action = RexParams["action"]
export type Placement = NonNullable<RexParams["placement"]>
export type AgentState = (typeof AGENT_STATES)[number]

type NonEmpty<A> = readonly [A, ...Array<A>]

/** The states that end a turn: everything but working. */
export const SETTLED: NonEmpty<AgentState> = ["idle", "done", "blocked", "error"]

export const DEFAULT_TIMEOUT_MS = 600_000

/** What ends a `wait`. */
export type Condition =
  | { readonly kind: "Exit" }
  | { readonly kind: "Output"; readonly pattern: RegExp }
  | { readonly kind: "State"; readonly states: NonEmpty<AgentState> }

/** `send` with `wait`: settle once the agent has started and reached one of `states`. */
export interface Settle {
  readonly states: NonEmpty<AgentState>
  readonly timeoutMs: number
}

/** What the new terminal runs. */
export type Program =
  | { readonly kind: "Shell" }
  | { readonly kind: "Command"; readonly command: string }

/** One `rex send` (text) or `rex send-key` (keys) call. */
export type Input =
  | { readonly kind: "Text"; readonly text: string }
  | { readonly kind: "Keys"; readonly keys: readonly [string, ...Array<string>] }

export type Request =
  | {
    readonly kind: "Open"
    readonly program: Program
    readonly cwd: string
    readonly label: string
    readonly placement: Placement
    readonly focus: boolean
  }
  | { readonly kind: "Read"; readonly target: string; readonly lines: number }
  | {
    readonly kind: "Send"
    readonly target: string
    readonly inputs: readonly [Input, ...Array<Input>]
    readonly settle: Settle | undefined
  }
  | { readonly kind: "Wait"; readonly target: string; readonly condition: Condition; readonly timeoutMs: number }
  | { readonly kind: "Status"; readonly target: string }
  | { readonly kind: "List" }
  | { readonly kind: "Rename"; readonly target: string; readonly label: string }
  | { readonly kind: "Focus"; readonly target: string }
  | { readonly kind: "Close"; readonly target: string }

/** Where Pi runs, from the REX_BLOCK (and REX_SESSION, if set) its Rex terminal sets. */
export interface Here {
  /** A session id, or Pi's block id, which the CLI resolves to the session holding it. */
  readonly session: string
  readonly block: string
}

/** A terminal this session opened, keyed by its block id in the registry. */
export interface Opened {
  readonly block: string
  readonly label: string
}

/** Opened terminals by block id, in the order they were opened. */
export type Registry = ReadonlyMap<string, Opened>

export const DEFAULT_LINES = 200

export class InvalidRequest extends Data.TaggedError("InvalidRequest")<{
  readonly action: Action
  readonly reason: string
}> {
  override get message() {
    return `rex ${this.action}: ${this.reason}`
  }
}

/** The parameters each action reads; any other one set is a mistake worth reporting. */
const FIELDS: { readonly [A in Action]: ReadonlyArray<keyof RexParams> } = {
  open: ["action", "command", "cwd", "label", "placement", "focus"],
  read: ["action", "block", "lines"],
  send: ["action", "block", "text", "keys", "wait", "states", "timeout"],
  wait: ["action", "block", "pattern", "regex", "states", "timeout"],
  status: ["action", "block"],
  list: ["action"],
  rename: ["action", "block", "label"],
  focus: ["action", "block"],
  close: ["action", "block"]
}

const nonEmpty = <A>(items: ReadonlyArray<A> | undefined): NonEmpty<A> | undefined => {
  const [head, ...tail] = items ?? []
  return head === undefined ? undefined : [head, ...tail]
}

const timeoutMs = (params: RexParams): number =>
  params.timeout === undefined ? DEFAULT_TIMEOUT_MS : params.timeout * 1000

/** The label `open` uses when none is given: the command's first word, or "shell". */
export const defaultLabel = (program: Program): string =>
  program.kind === "Shell" ? "shell" : (program.command.trim().split(/\s+/)[0] ?? "command").slice(0, 60)

/**
 * The request `params` describe. `cwd` is the session's directory, the
 * default for `open`. Fails on a parameter the action does not read, and on a
 * missing `block` (read, send, close) or input (send).
 */
export const parseRequest = (params: RexParams, cwd: string): Result.Result<Request, InvalidRequest> => {
  const { action } = params
  const invalid = (reason: string) => Result.fail(new InvalidRequest({ action, reason }))
  const extra = Object.keys(params).filter((key) => !(FIELDS[action] as ReadonlyArray<string>).includes(key))
  if (extra.length > 0) {
    const reads = FIELDS[action].slice(1).join(", ") || "nothing else"
    return invalid(`${extra.join(", ")} not used by ${action}; it reads ${reads}.`)
  }
  const block = params.block
  const needBlock = () => invalid("block is required: the label given at open, or a block id.")

  switch (action) {
    case "open": {
      const program: Program = params.command === undefined
        ? { kind: "Shell" }
        : { kind: "Command", command: params.command }
      return Result.succeed({
        kind: "Open",
        program,
        cwd: params.cwd ?? cwd,
        label: params.label ?? defaultLabel(program),
        placement: params.placement ?? "tab",
        focus: params.focus ?? false
      })
    }
    case "read":
      if (block === undefined) return needBlock()
      return Result.succeed({ kind: "Read", target: block, lines: params.lines ?? DEFAULT_LINES })
    case "send": {
      if (block === undefined) return needBlock()
      const keys = nonEmpty(params.keys)
      const text: ReadonlyArray<Input> = params.text === undefined ? [] : [{ kind: "Text", text: params.text }]
      const inputs = nonEmpty([...text, ...(keys === undefined ? [] : [{ kind: "Keys", keys } as const])])
      if (inputs === undefined) return invalid("set text, keys, or both.")
      if (params.wait !== true && (params.states !== undefined || params.timeout !== undefined)) {
        return invalid("states and timeout apply only with wait: true.")
      }
      const settle = params.wait === true
        ? { states: nonEmpty(params.states) ?? SETTLED, timeoutMs: timeoutMs(params) }
        : undefined
      return Result.succeed({ kind: "Send", target: block, inputs, settle })
    }
    case "wait": {
      if (block === undefined) return needBlock()
      const states = nonEmpty(params.states)
      if (params.pattern !== undefined && states !== undefined) return invalid("set pattern or states, not both.")
      if (params.regex !== undefined && params.pattern === undefined) return invalid("regex applies only with pattern.")
      const condition = conditionOf(params.pattern, params.regex === true ? "Regex" : "Literal", states)
      if (Result.isFailure(condition)) return invalid(condition.failure)
      return Result.succeed({ kind: "Wait", target: block, condition: condition.success, timeoutMs: timeoutMs(params) })
    }
    case "status":
      if (block === undefined) return needBlock()
      return Result.succeed({ kind: "Status", target: block })
    case "list":
      return Result.succeed({ kind: "List" })
    case "rename":
      if (block === undefined) return needBlock()
      if (params.label === undefined) return invalid("label is required: the new name.")
      return Result.succeed({ kind: "Rename", target: block, label: params.label })
    case "focus":
      if (block === undefined) return needBlock()
      return Result.succeed({ kind: "Focus", target: block })
    case "close":
      if (block === undefined) return needBlock()
      return Result.succeed({ kind: "Close", target: block })
    default:
      return absurd(action)
  }
}

/** Characters a literal pattern escapes to match itself in a RegExp. */
const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** Multiline, so ^ and $ anchor at the screen's line ends. */
const SCREEN_FLAGS = "m"

const conditionOf = (
  pattern: string | undefined,
  syntax: "Regex" | "Literal",
  states: NonEmpty<AgentState> | undefined
): Result.Result<Condition, string> => {
  if (states !== undefined) return Result.succeed({ kind: "State", states })
  if (pattern === undefined) return Result.succeed({ kind: "Exit" })
  try {
    const source = syntax === "Regex" ? pattern : escape(pattern)
    return Result.succeed({ kind: "Output", pattern: new RegExp(source, SCREEN_FLAGS) })
  } catch (cause) {
    return Result.fail(`pattern is not a valid regular expression: ${String(cause)}`)
  }
}

/** How a condition reads in a reply or an error. */
export const describeCondition = (condition: Condition): string => {
  switch (condition.kind) {
    case "Exit":
      return "its program exiting"
    case "Output":
      return `output matching ${condition.pattern}`
    case "State":
      return `state ${condition.states.join(" or ")}`
    default:
      return absurd(condition)
  }
}

export type OpenRequest = Extract<Request, { kind: "Open" }>

/** The terminal flavor `rex run` starts; a float names it in its layout. */
const SHELL_FLAVOR = "com.superlogical.terminal.shell"

/** A float's [x, y, w, h] as fractions of its window, the size of the ctrl+- scratch terminal. */
const FLOAT_BOUNDS = [0.1, 0.1, 0.8, 0.8] as const

/**
 * argv for `open`. A command runs in `shell` and the terminal stays open after
 * it exits. Tabs and splits use `rex run`; a float, which `rex run` cannot
 * make, calls `session.new_layer` over `window` (Pi's, from `windowOf`), or
 * over the active window when that is undefined. Both print JSON with
 * `block_ids`, which `openedBlock` reads.
 */
export const openArgs = (
  request: OpenRequest,
  here: Here,
  shell: string,
  window: string | undefined
): ReadonlyArray<string> => {
  const { program } = request
  switch (request.placement) {
    case "float": {
      const options = program.kind === "Shell"
        ? { cwd: request.cwd, command: [shell] }
        : {
          cwd: request.cwd,
          command: [shell, "-c", program.command],
          interactive: true,
          exit: { on_completion: false }
        }
      const call = {
        ...(window === undefined ? {} : { window_id: window }),
        bounds: FLOAT_BOUNDS,
        focus: request.focus,
        layout: { block: { flavor: SHELL_FLAVOR, label: request.label, options } }
      }
      return ["api", "call", "-s", here.session, "session.new_layer", JSON.stringify(call)]
    }
    case "tab":
    case "right":
    case "below": {
      const where = request.placement === "tab"
        ? ["-s", here.session]
        : ["--split", request.placement, "-b", here.block]
      const run = program.kind === "Shell"
        ? ["--", shell]
        : ["--interactive", "--keep-open", "--", shell, "-c", program.command]
      return ["run", "--json", `--focus=${request.focus}`, "--label", request.label, "-c", request.cwd, ...where, ...run]
    }
    default:
      return absurd(request.placement)
  }
}

/** `rex api call` argv for the session view `windowOf` reads. */
export const viewArgs = (here: Here): ReadonlyArray<string> => ["api", "call", "-s", here.session, "session.view"]

const SessionView = Schema.fromJsonString(Schema.Struct({
  windows: Schema.Array(Schema.Struct({
    window_id: Schema.String,
    layers: Schema.Array(Schema.Struct({ blocks: Schema.Array(Schema.Struct({ block_id: Schema.String })) }))
  }))
}))
const decodeSessionView = Schema.decodeUnknownResult(SessionView)

/** The window holding `block` in a `session.view` result, or undefined when none does or it does not decode. */
export const windowOf = (stdout: string, block: string): string | undefined =>
  Result.match(decodeSessionView(stdout), {
    onFailure: () => undefined,
    onSuccess: (view) =>
      view.windows.find((w) => w.layers.some((layer) => layer.blocks.some((b) => b.block_id === block)))?.window_id
  })

/**
 * `rex capture` argv. `block` must be a resolved, non-empty block id: the CLI
 * reads an empty `-b` as "the focused block", which may be the user's.
 */
export const captureArgs = (block: string): ReadonlyArray<string> => ["capture", "-b", block, "--trim", "--unwrap"]

/** `rex send` or `rex send-key` argv; `--` keeps text starting with "-" from reading as a flag. */
export const sendArgs = (block: string, input: Input): ReadonlyArray<string> =>
  input.kind === "Text" ? ["send", "-b", block, "--", input.text] : ["send-key", "-b", block, "--", ...input.keys]

export const closeArgs = (block: string): ReadonlyArray<string> => ["block", "close", block]

export const renameArgs = (block: string, label: string): ReadonlyArray<string> => ["block", "rename", block, label]

export const focusArgs = (block: string): ReadonlyArray<string> => ["focus", block]

export const listArgs = (here: Here): ReadonlyArray<string> => ["block", "ls", "-s", here.session, "--json"]

/** `rex block call` argv for a terminal method that takes no arguments. */
export const callArgs = (block: string, method: "program_status" | "process"): ReadonlyArray<string> => [
  "block",
  "call",
  "-b",
  block,
  method
]

/** The status a program last reported to Rex. */
export interface AgentStatus {
  readonly state: AgentState
  /** Epoch ms of the report, by the server's clock. */
  readonly updatedAt: number
  readonly app: string | undefined
  readonly msg: string | undefined
  /** What a blocked program waits for: permission, question, auth. */
  readonly waitingFor: string | undefined
}

const ProgramStatus = Schema.fromJsonString(Schema.Struct({
  records: Schema.Array(Schema.Struct({
    state: Schema.String,
    updated_at: Schema.String,
    kind: Schema.optional(Schema.String),
    app: Schema.optional(Schema.String),
    effective_app: Schema.optional(Schema.String),
    msg: Schema.optional(Schema.String)
  }))
}))
const decodeProgramStatus = Schema.decodeUnknownResult(ProgramStatus)

const isAgentState = (state: string): state is AgentState => (AGENT_STATES as ReadonlyArray<string>).includes(state)

/**
 * The newest record in a `program_status` result: Ok(undefined) when no
 * program reported, Err when the output does not decode. Rex says to read an
 * unknown state as idle.
 */
export const statusOf = (stdout: string): Result.Result<AgentStatus | undefined, string> =>
  Result.match(decodeProgramStatus(stdout), {
    onFailure: (error) => Result.fail(String(error)),
    onSuccess: ({ records }) => {
      const newest = records
        .map((r) => ({ r, at: Date.parse(r.updated_at) }))
        .reduce<{ r: (typeof records)[number]; at: number } | undefined>((best, x) => best === undefined || x.at > best.at ? x : best, undefined)
      if (newest === undefined) return Result.succeed(undefined)
      const { r, at } = newest
      return Result.succeed({
        state: isAgentState(r.state) ? r.state : "idle",
        updatedAt: at,
        app: r.app ?? r.effective_app,
        msg: r.msg,
        waitingFor: r.kind
      })
    }
  })

/** A terminal's program: what runs in front, and how it exited (undefined while running). */
export interface ProcessInfo {
  readonly foreground: string | undefined
  readonly exit: { readonly code: number; readonly error: string | undefined } | undefined
}

const Proc = Schema.Struct({ name: Schema.String, argv0: Schema.optional(Schema.String) })
const ProcessOutput = Schema.fromJsonString(Schema.Struct({
  last_exit: Schema.NullOr(Schema.Struct({ exit_code: Schema.Number, error: Schema.optional(Schema.String) })),
  foreground: Schema.optional(Schema.NullOr(Proc))
}))
const decodeProcess = Schema.decodeUnknownResult(ProcessOutput)

export const processOf = (stdout: string): Result.Result<ProcessInfo, string> =>
  Result.match(decodeProcess(stdout), {
    onFailure: (error) => Result.fail(String(error)),
    onSuccess: (p) =>
      Result.succeed({
        foreground: p.foreground == null ? undefined : p.foreground.argv0 ?? p.foreground.name,
        exit: p.last_exit === null ? undefined : { code: p.last_exit.exit_code, error: p.last_exit.error }
      })
  })

/** A pane in `rex block ls`. */
export interface Pane {
  readonly block: string
  readonly label: string
  readonly window: string | undefined
  readonly isTerminal: boolean
}

const BlockList = Schema.fromJsonString(Schema.Struct({
  blocks: Schema.Array(Schema.Struct({
    block_id: Schema.String,
    label: Schema.optional(Schema.String),
    creator_name: Schema.optional(Schema.String),
    window_id: Schema.optional(Schema.String)
  }))
}))
const decodeBlockList = Schema.decodeUnknownResult(BlockList)

export const panesOf = (stdout: string): Result.Result<ReadonlyArray<Pane>, string> =>
  Result.match(decodeBlockList(stdout), {
    onFailure: (error) => Result.fail(String(error)),
    onSuccess: ({ blocks }) =>
      Result.succeed(blocks.map((b) => ({
        block: b.block_id,
        label: b.label ?? "",
        window: b.window_id,
        isTerminal: b.creator_name === "com.superlogical.terminal"
      })))
  })

/** One line describing a status, as `status`, `list` and `wait` print it. */
export const describeStatus = (status: AgentStatus | undefined): string => {
  if (status === undefined) return "no status reported"
  const who = status.app === undefined ? "" : `${status.app} `
  const why = status.waitingFor === undefined ? "" : ` on ${status.waitingFor}`
  const msg = status.msg === undefined || status.msg === "" ? "" : `: ${status.msg}`
  return `${who}${status.state}${why}${msg}`
}

/**
 * The step of `send` with `wait`, as a state machine over polled statuses.
 * Sent → (any status outside `states`) → Started → (a status in `states`) → Settled.
 * A turn too fast to see as Started still settles from Sent when the status
 * was reported after the input went in. With no new report by the stall
 * deadline, the input may not have reached an agent: Stalled.
 */
export type Turn =
  | { readonly kind: "Sent" }
  | { readonly kind: "Started" }
  | { readonly kind: "Settled"; readonly status: AgentStatus }
  | { readonly kind: "Stalled" }

export const stepTurn = (
  turn: Extract<Turn, { kind: "Sent" | "Started" }>,
  status: AgentStatus | undefined,
  context: { readonly states: NonEmpty<AgentState>; readonly sentAt: number; readonly isPastStall: boolean }
): Turn => {
  const stalled = context.isPastStall
  const settled = status !== undefined && (context.states as ReadonlyArray<AgentState>).includes(status.state)
  switch (turn.kind) {
    case "Started":
      return settled ? { kind: "Settled", status } : turn
    case "Sent": {
      if (status === undefined) return stalled ? { kind: "Stalled" } : turn
      if (!settled) return { kind: "Started" }
      if (status.updatedAt > context.sentAt && stalled) return { kind: "Settled", status }
      return stalled ? { kind: "Stalled" } : turn
    }
    default:
      return absurd(turn)
  }
}

const RunOutput = Schema.fromJsonString(Schema.Struct({
  block_ids: Schema.NonEmptyArray(Schema.String)
}))
const decodeRunOutput = Schema.decodeUnknownResult(RunOutput)

/** The block id `rex run --json` or `session.new_layer` printed, or undefined when its output has none. */
export const openedBlock = (stdout: string): string | undefined =>
  Result.match(decodeRunOutput(stdout), { onFailure: () => undefined, onSuccess: (out) => out.block_ids[0] })

/** The last `lines` lines of `text`, and how many earlier lines were left out. */
export const lastLines = (text: string, lines: number): { readonly text: string; readonly omitted: number } => {
  const all = text.replace(/\n$/, "").split("\n")
  const omitted = Math.max(0, all.length - lines)
  return { text: all.slice(omitted).join("\n"), omitted }
}

/** The opened terminal `target` names, by label or block id. */
export const findOpened = (registry: Registry, target: string): Opened | undefined =>
  registry.get(target) ?? [...registry.values()].find((opened) => opened.label === target)

export const isBlockId = (target: string): boolean => target.startsWith("block:")

/** The shortest id ending `matchPane` accepts, so "1" or "a" cannot pick a pane by accident. */
const MIN_SUFFIX = 4

/** What a target names among a session's panes. */
export type PaneMatch =
  | { readonly kind: "Found"; readonly pane: Pane }
  | { readonly kind: "None" }
  | { readonly kind: "Ambiguous"; readonly panes: readonly [Pane, Pane, ...Array<Pane>] }

/**
 * The pane `target` names, as the rex CLI reads targets: a full id, an id
 * ending (with or without "block:", at least 4 characters), or a label. An
 * exact id wins over endings and labels.
 */
export const matchPane = (panes: ReadonlyArray<Pane>, target: string): PaneMatch => {
  const bare = target.replace(/^block:/, "")
  const exact = panes.find((p) => p.block === target || p.block === `block:${bare}`)
  if (exact !== undefined) return { kind: "Found", pane: exact }
  const hits = panes.filter((p) => p.label === target || (bare.length >= MIN_SUFFIX && p.block.endsWith(bare)))
  const [first, second, ...rest] = hits
  if (first === undefined) return { kind: "None" }
  if (second === undefined) return { kind: "Found", pane: first }
  return { kind: "Ambiguous", panes: [first, second, ...rest] }
}
