/**
 * A bash command as the rules read it: the simple commands it would run, with
 * their literal words and the loops and `timeout`s around them. unbash parses
 * the source; this module flattens its tree and looks through the wrappers
 * that only run another command (`timeout`, `env`, `nohup`, `bash -c`).
 *
 * A word built from an expansion, glob or brace is unknown (`undefined`): its
 * value is decided at run time, so no rule can prove anything from it.
 */
import { absurd } from "effect/Function"
import {
  type CommandArgument,
  type CommandNode,
  type CompoundList,
  parse,
  type PipelineNode,
  type Statement,
  type Word,
  type WordPart
} from "unbash"

export interface Invocation {
  /** The command name and its arguments; `undefined` where the word is not a literal. */
  readonly args: ReadonlyArray<string | undefined>
  /** Variables assigned for this command only (`A=1 cmd`, `env A=1 cmd`); `undefined` where not a literal. */
  readonly env: Env
  /** How many times the command may run: the product of its enclosing loops' counts, Infinity when unbounded. */
  readonly repeats: number
  /** Seconds an enclosing `timeout` allows, if any. */
  readonly deadline: number | undefined
}

interface Scope {
  readonly repeats: number
  readonly deadline: number | undefined
}

const TOP: Scope = { repeats: 1, deadline: undefined }

/** The simple commands `source` runs; none when it does not parse, since nothing about it is proved. */
export const invocations = (source: string): ReadonlyArray<Invocation> => {
  const script = parse(source)
  if (script.errors !== undefined && script.errors.length > 0) return []
  return statements(script.commands, TOP)
}

const statements = (list: ReadonlyArray<Statement>, scope: Scope): ReadonlyArray<Invocation> =>
  list.flatMap((statement) => pipelineNode(statement.command, scope))

const compound = (list: CompoundList, scope: Scope): ReadonlyArray<Invocation> => statements(list.commands, scope)

const pipelineNode = (node: PipelineNode | Statement["command"], scope: Scope): ReadonlyArray<Invocation> =>
  node.type === "AndOr" || node.type === "Pipeline"
    ? node.commands.flatMap((child) => pipelineNode(child, scope))
    : commandNode(node, scope)

const loop = (scope: Scope, count: number): Scope => ({ ...scope, repeats: scope.repeats * count })

const commandNode = (node: CommandNode, scope: Scope): ReadonlyArray<Invocation> => {
  switch (node.type) {
    case "Command": {
      const words = [...(node.name === undefined ? [] : [node.name]), ...node.args]
      const env: Env = Object.fromEntries(
        node.prefix.flatMap((item) => item.type === "Assignment" ? [[item.name, assignedValue(item.value)]] : [])
      )
      return [
        ...unwrap(words.map(argumentValue), env, scope),
        ...words.flatMap((word) => substitutions(word, scope))
      ]
    }
    case "Redirected":
      return commandNode(node.command, scope)
    case "If":
      return [
        ...compound(node.clause, scope),
        ...compound(node.then, scope),
        ...node.elif.flatMap((elif) => [...compound(elif.clause, scope), ...compound(elif.then, scope)]),
        ...(node.else === undefined ? [] : compound(node.else, scope))
      ]
    case "For":
      return [
        ...(node.wordlist ?? []).flatMap((word) => substitutions(word, scope)),
        ...compound(node.body, loop(scope, node.wordlist === undefined ? Infinity : iterations(node.wordlist)))
      ]
    case "While":
      return [...compound(node.clause, loop(scope, Infinity)), ...compound(node.body, loop(scope, Infinity))]
    case "ArithmeticFor":
    case "Select":
      return compound(node.body, loop(scope, Infinity))
    case "Subshell":
    case "BraceGroup":
      return compound(node.body, scope)
    case "Case":
      return node.items.flatMap((item) => compound(item.body, scope))
    case "Function":
    case "Coproc":
      return node.body.type === "CompoundList" ? compound(node.body, scope) : commandNode(node.body, scope)
    case "TestCommand":
    case "ArithmeticCommand":
      return []
    default:
      return absurd(node)
  }
}

/** The literal value of `word`, or `undefined` when any part of it is decided at run time. */
const literal = (word: Word): string | undefined => (word.parts ?? []).every(isLiteralPart) ? word.value : undefined

const isLiteralPart = (part: WordPart): boolean => {
  switch (part.type) {
    case "Literal":
    case "SingleQuoted":
    case "AnsiCQuoted":
      return true
    case "DoubleQuoted":
      return part.parts.every((child) => child.type === "Literal")
    case "LocaleString":
    case "Glob":
    case "BraceExpansion":
    case "ExtendedGlob":
    case "SimpleExpansion":
    case "ParameterExpansion":
    case "CommandExpansion":
    case "ArithmeticExpansion":
    case "ProcessSubstitution":
      return false
    default:
      return absurd(part)
  }
}

const argumentValue = (argument: CommandArgument): string | undefined => {
  if (argument.type === "Word") return literal(argument)
  const value = assignedValue(argument.value)
  return value === undefined ? undefined : `${argument.name}=${value}`
}

const assignedValue = (value: Word | { readonly type: "ArrayValue" }): string | undefined =>
  value.type === "Word" ? literal(value) : undefined

/** The commands run by `$(…)` and `<(…)` inside `argument`. */
const substitutions = (argument: CommandArgument, scope: Scope): ReadonlyArray<Invocation> => {
  const word = argument.type === "Word" ? argument : argument.value.type === "Word" ? argument.value : undefined
  return (word?.parts ?? []).flatMap((part) => partSubstitutions(part, scope))
}

const partSubstitutions = (part: WordPart, scope: Scope): ReadonlyArray<Invocation> => {
  switch (part.type) {
    case "CommandExpansion":
    case "ProcessSubstitution":
      return part.script === undefined ? [] : statements(part.script.commands, scope)
    case "DoubleQuoted":
      return part.parts.flatMap((child) => partSubstitutions(child, scope))
    case "Literal":
    case "SingleQuoted":
    case "AnsiCQuoted":
    case "LocaleString":
    case "Glob":
    case "BraceExpansion":
    case "ExtendedGlob":
    case "SimpleExpansion":
    case "ParameterExpansion":
    case "ArithmeticExpansion":
      return []
    default:
      return absurd(part)
  }
}

/** How many times a `for` over `wordlist` runs: Infinity when a word's expansion cannot be counted. */
const iterations = (wordlist: ReadonlyArray<Word>): number =>
  wordlist.reduce((total, word) => total + wordCount(word), 0)

const wordCount = (word: Word): number => {
  if (literal(word) !== undefined) return 1
  const [part, ...rest] = word.parts ?? []
  if (part === undefined || rest.length > 0) return Infinity
  if (part.type === "BraceExpansion") {
    const range = /^\{(-?\d+)\.\.(-?\d+)\}$/.exec(part.text)
    if (range !== null) return Math.abs(Number(range[2]) - Number(range[1])) + 1
    const items = /^\{([^{}$`]*)\}$/.exec(part.text)
    return items === null ? Infinity : (items[1] ?? "").split(",").length
  }
  if (part.type === "CommandExpansion") {
    const [seq] = part.script === undefined ? [] : statements(part.script.commands, TOP)
    return seq === undefined ? Infinity : seqCount(seq.args)
  }
  return Infinity
}

/** The count `seq` prints for literal `seq LAST` or `seq FIRST LAST`. */
const seqCount = (args: ReadonlyArray<string | undefined>): number => {
  const [name, ...bounds] = args
  const numbers = bounds.map(Number)
  if (name !== "seq" || numbers.some((n) => !Number.isInteger(n))) return Infinity
  if (numbers.length === 1) return Math.max(0, numbers[0] ?? 0)
  if (numbers.length === 2) return Math.max(0, (numbers[1] ?? 0) - (numbers[0] ?? 0) + 1)
  return Infinity
}

const UNIT_SECONDS: Readonly<Record<string, number>> = { "": 1, s: 1, m: 60, h: 3600, d: 86400 }

/** Seconds in a `sleep` or `timeout` duration (`90`, `1.5m`, `2h`, `infinity`); undefined when it is not one. */
export const durationSeconds = (text: string | undefined): number | undefined => {
  if (text === "infinity") return Infinity
  const match = text === undefined ? null : /^(\d+(?:\.\d+)?|\.\d+)([smhd]?)$/.exec(text)
  if (match === null) return undefined
  return Number(match[1]) * (UNIT_SECONDS[match[2] ?? ""] ?? 1)
}

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/

/** `timeout` options that take a value as the next word. */
const TIMEOUT_VALUE_OPTIONS = new Set(["-s", "-k", "--signal", "--kill-after"])

type Env = Readonly<Record<string, string | undefined>>

/** A command that runs the command in its arguments: what it runs, under what env and scope. */
type Wrapper = (rest: ReadonlyArray<string | undefined>, env: Env, scope: Scope) => ReadonlyArray<Invocation> | undefined

const timeout: Wrapper = (rest, env, scope) => {
  let index = 0
  while (rest[index]?.startsWith("-") === true) {
    index += TIMEOUT_VALUE_OPTIONS.has(rest[index] ?? "") ? 2 : 1
  }
  const seconds = durationSeconds(rest[index])
  if (seconds === undefined) return undefined
  const deadline = scope.deadline === undefined ? seconds : Math.min(scope.deadline, seconds)
  return unwrap(rest.slice(index + 1), env, { ...scope, deadline })
}

const shell: Wrapper = ([flag, script], env, scope) => {
  if (flag === undefined || !/^-[a-z]*c[a-z]*$/.test(flag) || script === undefined) return undefined
  const inner = parse(script)
  if (inner.errors !== undefined && inner.errors.length > 0) return undefined
  return statements(inner.commands, scope).map((invocation) => ({ ...invocation, env: { ...env, ...invocation.env } }))
}

/**
 * Commands that only run another: `timeout` bounds it, `env` adds to its env,
 * `nohup`, `exec`, `command` and `nice` run it unchanged, and a shell's `-c`
 * runs a script. A wrapper returns undefined when it is not running a command
 * this way (`command -v`, `bash script.sh`); it is then a command of its own.
 */
const WRAPPERS: Readonly<Record<string, Wrapper>> = {
  timeout,
  gtimeout: timeout,
  env: (rest, env, scope) => {
    const index = rest.findIndex((arg) => arg === undefined || !ASSIGNMENT.test(arg))
    const assignments = index === -1 ? rest : rest.slice(0, index)
    const added = Object.fromEntries(assignments.map((arg) => {
      const at = arg?.indexOf("=") ?? 0
      return [arg?.slice(0, at) ?? "", arg?.slice(at + 1)]
    }))
    return unwrap(index === -1 ? [] : rest.slice(index), { ...env, ...added }, scope)
  },
  nohup: (rest, env, scope) => unwrap(rest, env, scope),
  exec: (rest, env, scope) => unwrap(rest, env, scope),
  command: (rest, env, scope) => rest[0]?.startsWith("-") === true ? undefined : unwrap(rest, env, scope),
  nice: (rest, env, scope) => unwrap(rest[0] === "-n" ? rest.slice(2) : rest, env, scope),
  bash: shell,
  sh: shell,
  zsh: shell,
  dash: shell
}

/** The invocation for `args`, or the commands it runs when it is a wrapper (see WRAPPERS). */
const unwrap = (args: ReadonlyArray<string | undefined>, env: Env, scope: Scope): ReadonlyArray<Invocation> => {
  const [name, ...rest] = args
  if (name === undefined) return []
  const wrapper = Object.hasOwn(WRAPPERS, name) ? WRAPPERS[name] : undefined
  return wrapper?.(rest, env, scope) ?? [{ args, env, ...scope }]
}
