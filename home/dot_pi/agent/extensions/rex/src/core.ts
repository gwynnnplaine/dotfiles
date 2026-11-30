/**
 * The rex tool without I/O: tool parameters parsed into a `Request`, each
 * request turned into `rex` CLI argv, `rex run --json` output decoded, and the
 * registry of terminals this session opened.
 */
import * as Data from "effect/Data"
import { absurd } from "effect/Function"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type { RexParams } from "./spec.ts"

export type Action = RexParams["action"]
export type Placement = "tab" | "right" | "below"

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
  | { readonly kind: "Send"; readonly target: string; readonly inputs: readonly [Input, ...Array<Input>] }
  | { readonly kind: "Close"; readonly target: string }

/** Where Pi runs, from the REX_SESSION and REX_BLOCK its Rex terminal sets. */
export interface Here {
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
  send: ["action", "block", "text", "keys"],
  close: ["action", "block"]
}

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
  if (extra.length > 0) return invalid(`${extra.join(", ")} not used by ${action}; it reads ${FIELDS[action].slice(1).join(", ")}.`)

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
      if (params.block === undefined) return invalid("block is required: the label given at open, or a block id.")
      return Result.succeed({ kind: "Read", target: params.block, lines: params.lines ?? DEFAULT_LINES })
    case "send": {
      if (params.block === undefined) return invalid("block is required: the label given at open, or a block id.")
      const [first, ...rest] = params.keys ?? []
      const text: ReadonlyArray<Input> = params.text === undefined ? [] : [{ kind: "Text", text: params.text }]
      const keys: ReadonlyArray<Input> = first === undefined ? [] : [{ kind: "Keys", keys: [first, ...rest] }]
      const [head, ...tail] = [...text, ...keys]
      if (head === undefined) return invalid("set text, keys, or both.")
      return Result.succeed({ kind: "Send", target: params.block, inputs: [head, ...tail] })
    }
    case "close":
      if (params.block === undefined) return invalid("block is required: the label given at open, or a block id.")
      return Result.succeed({ kind: "Close", target: params.block })
    default:
      return absurd(action)
  }
}

/** `rex run` argv for `open`. A command runs in `shell` and the terminal stays open after it exits. */
export const openArgs = (
  request: Extract<Request, { kind: "Open" }>,
  here: Here,
  shell: string
): ReadonlyArray<string> => {
  const where = request.placement === "tab"
    ? ["-s", here.session]
    : ["--split", request.placement, "-b", here.block]
  const program = request.program.kind === "Shell"
    ? ["--", shell]
    : ["--interactive", "--keep-open", "--", shell, "-c", request.program.command]
  return ["run", "--json", `--focus=${request.focus}`, "--label", request.label, "-c", request.cwd, ...where, ...program]
}

/**
 * `rex capture` argv. `block` must be a resolved, non-empty block id: the CLI
 * reads an empty `-b` as "the focused block", which may be the user's.
 */
export const captureArgs = (block: string): ReadonlyArray<string> => ["capture", "-b", block, "--trim", "--unwrap"]

/** `rex send` or `rex send-key` argv; `--` keeps text starting with "-" from reading as a flag. */
export const sendArgs = (block: string, input: Input): ReadonlyArray<string> =>
  input.kind === "Text" ? ["send", "-b", block, "--", input.text] : ["send-key", "-b", block, "--", ...input.keys]

export const closeArgs = (block: string): ReadonlyArray<string> => ["block", "close", block]

const RunOutput = Schema.fromJsonString(Schema.Struct({
  block_ids: Schema.NonEmptyArray(Schema.String)
}))
const decodeRunOutput = Schema.decodeUnknownResult(RunOutput)

/** The block id `rex run --json` printed, or undefined when its output has none. */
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
