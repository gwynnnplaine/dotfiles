/**
 * The bash rules, as one table. The live guard (./program.ts) blocks a call
 * that breaks one; /daily-retro counts the calls of past sessions that break
 * one, so a rule's effect shows in the day's numbers. A rule sees only what
 * it can prove from the parsed command (./shell.ts); a word decided at run
 * time never breaks a rule.
 */
import { durationSeconds, type Invocation, invocations } from "./shell.ts"

/** A bash tool call: the command, and the tool's own timeout in seconds. */
export interface BashCall {
  readonly command: string
  readonly timeout: number | undefined
}

/** The rules, in the order the guard checks and reports them. */
export const RULE_IDS = ["long-poll", "hook-bypass"] as const

export type RuleId = (typeof RULE_IDS)[number]

/** A value per rule; a rule added to RULE_IDS is a compile error here until it has its line. */
export const byRule = <V>(value: (rule: RuleId) => V): { readonly [K in RuleId]: V } => ({
  "long-poll": value("long-poll"),
  "hook-bypass": value("hook-bypass")
})

export interface Violation {
  readonly rule: RuleId
  /** What in this command breaks the rule. */
  readonly reason: string
}

interface Rule {
  /** Why `call` breaks the rule, or undefined when it does not. */
  readonly check: (calls: ReadonlyArray<Invocation>, call: BashCall) => string | undefined
  /** What to do instead, shown to the model with the block. */
  readonly instead: string
}

/** Seconds of sleeping one bash call may hold the session for. */
export const LONG_POLL_LIMIT_SECONDS = 300

/** Seconds `sleep` waits; an argument that is not a literal duration counts as 1 s, the least it could be. */
const sleepSeconds = (invocation: Invocation): number =>
  invocation.args.slice(1).reduce<number>((total, arg) => total + (durationSeconds(arg) ?? 1), 0)

/** The most `invocation` can sleep: its sleep times its repeats, cut off by an enclosing `timeout`. */
const sleepBudget = (invocation: Invocation): number => {
  const once = sleepSeconds(invocation)
  const repeated = once === 0 ? 0 : once * invocation.repeats
  return Math.min(repeated, invocation.deadline ?? Infinity)
}

const longPoll = (calls: ReadonlyArray<Invocation>, call: BashCall): string | undefined => {
  const sleeps = calls.filter((invocation) => invocation.args[0] === "sleep")
  const total = Math.min(
    sleeps.reduce((sum, invocation) => sum + sleepBudget(invocation), 0),
    call.timeout ?? Infinity
  )
  if (total <= LONG_POLL_LIMIT_SECONDS) return undefined
  const limit = `the limit is ${LONG_POLL_LIMIT_SECONDS} s`
  return Number.isFinite(total)
    ? `the command sleeps up to ${Math.round(total)} s; ${limit}`
    : `the command sleeps in a loop with no bound; ${limit}`
}

/** Variables that tell a hook manager to skip the hooks, with the values that do it. */
const HOOK_SKIP_ENV: Readonly<Record<string, (value: string | undefined) => boolean>> = {
  HUSKY: (value) => value === "0",
  HUSKY_SKIP_HOOKS: (value) => value !== undefined && value !== "" && value !== "0",
  LEFTHOOK: (value) => value === "0",
  SKIP: (value) => value !== undefined && value !== ""
}

/** git options before the subcommand that take the next word as their value. */
const GIT_VALUE_OPTIONS = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"])

/** `git commit` short options that take a value: in a cluster, every letter after one is that value. */
const COMMIT_VALUE_LETTERS = /[mFCctS]/

/** Whether a `git commit` short-option cluster such as `-anm` turns on `-n`, `--no-verify`. */
const clusterSkipsHooks = (arg: string): boolean => {
  if (!/^-[A-Za-z]+$/.test(arg)) return false
  const flags = arg.slice(1)
  const valueAt = flags.search(COMMIT_VALUE_LETTERS)
  return (valueAt === -1 ? flags : flags.slice(0, valueAt)).includes("n")
}

const gitHookBypass = (args: ReadonlyArray<string | undefined>): string | undefined => {
  let index = 1
  while (args[index]?.startsWith("-") === true) {
    const option = args[index]
    const value = args[index + 1]
    if (option === "-c" && value?.startsWith("core.hooksPath=") === true) return `git -c ${value}`
    index += GIT_VALUE_OPTIONS.has(option ?? "") ? 2 : 1
  }
  const subcommand = args[index]
  const rest = args.slice(index + 1)
  if (rest.includes("--no-verify")) return `git ${subcommand} --no-verify`
  if (subcommand === "commit" && rest.some((arg) => arg !== undefined && clusterSkipsHooks(arg))) {
    return "git commit -n"
  }
  return undefined
}

/** The variables an `export NAME=value …` invocation sets for the rest of the script. */
const exported = (invocation: Invocation): ReadonlyArray<readonly [string, string]> =>
  invocation.args[0] !== "export" ? [] : invocation.args.slice(1).flatMap((arg) => {
    const at = arg?.indexOf("=") ?? -1
    return arg === undefined || at === -1 ? [] : [[arg.slice(0, at), arg.slice(at + 1)] satisfies readonly [string, string]]
  })

const hookBypass = (calls: ReadonlyArray<Invocation>): string | undefined => {
  for (const invocation of calls) {
    for (const [name, value] of [...Object.entries(invocation.env), ...exported(invocation)]) {
      if (HOOK_SKIP_ENV[name]?.(value) === true) return `${name}=${value ?? ""} skips the repo's git hooks`
    }
    if (invocation.args[0] === "git") {
      const bypass = gitHookBypass(invocation.args)
      if (bypass !== undefined) return `${bypass} skips the repo's git hooks`
    }
  }
  return undefined
}

const RULES: { readonly [K in RuleId]: Rule } = {
  "long-poll": {
    check: longPoll,
    instead: "Run the job in a Rex pane and wait for it there (rex_enable, then rex wait), " +
      "or use the tool's own blocking wait (gh run watch, wt, a test runner's watch mode). " +
      "A short readiness poll fits in a `timeout 120 bash -c '…'`."
  },
  "hook-bypass": {
    check: hookBypass,
    instead: "Hooks always run here. Fix what the hook reports. When the hook itself is broken or too slow, " +
      "stop and tell the user which hook and why; for a slow pre-push hook, rerun with a longer bash timeout."
  }
}

/** Every rule `call` breaks, in table order. */
export const violations = (call: BashCall): ReadonlyArray<Violation> => {
  const calls = invocations(call.command)
  return RULE_IDS.flatMap((rule) => {
    const reason = RULES[rule].check(calls, call)
    return reason === undefined ? [] : [{ rule, reason }]
  })
}

/** The block message for `found`: each rule's reason and what to do instead. */
export const blockReason = (found: ReadonlyArray<Violation>): string =>
  found.map((violation) => `bash-policy (${violation.rule}): ${violation.reason}. ${RULES[violation.rule].instead}`)
    .join("\n")
