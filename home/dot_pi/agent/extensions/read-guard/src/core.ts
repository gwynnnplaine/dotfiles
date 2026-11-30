/**
 * Recognises a shell command whose output is whole files dumped with `cat`:
 * one or more `cat` segments, optionally after one `cd`, joined by `;` or `&&`,
 * with no pipe, redirect, heredoc, glob or substitution. Anything else is not a
 * dump this guard can prove, so it returns undefined and the command runs.
 */

export interface CatTargets {
  /** Directory from a leading `cd`; undefined means the session cwd. */
  readonly dir: string | undefined
  readonly files: ReadonlyArray<string>
}

export interface SizedFile {
  readonly file: string
  readonly bytes: number
}

export interface Block {
  readonly block: true
  readonly reason: string
}

/** Total bytes a single `cat` may dump: ~4k tokens. */
export const LIMIT_BYTES = 16 * 1024

const SHELL_SYNTAX = /[|<>`*?{}\n]|\$\(/

const words = (segment: string): ReadonlyArray<string> | undefined => {
  const out: Array<string> = []
  for (const match of segment.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)) {
    const word = match[1] ?? match[2] ?? match[3]
    if (word === undefined) return undefined
    out.push(word)
  }
  return out
}

const hasUnquotedSyntax = (command: string): boolean => SHELL_SYNTAX.test(command.replace(/"[^"]*"|'[^']*'/g, ""))

export const catTargets = (command: string): CatTargets | undefined => {
  if (hasUnquotedSyntax(command)) return undefined

  const segments = command.split(/;|&&/).map((s) => s.trim()).filter((s) => s.length > 0)
  let dir: string | undefined
  const files: Array<string> = []

  for (const [index, segment] of segments.entries()) {
    const [head, ...args] = words(segment) ?? []
    if (head === "cd" && index === 0 && args.length === 1) {
      dir = args[0]
      continue
    }
    if (head !== "cat") return undefined
    const paths = args.filter((arg) => !arg.startsWith("-"))
    if (paths.length === 0) return undefined
    files.push(...paths)
  }

  return files.length > 0 ? { dir, files } : undefined
}

/** `~` and `~/x` expanded against `home`, as the shell would. */
export const expandHome = (dir: string, home: string): string => dir.replace(/^~(?=\/|$)/, home)

/** A block when the files together exceed LIMIT_BYTES; undefined lets the command run. */
export const verdict = (sized: ReadonlyArray<SizedFile>): Block | undefined => {
  const total = sized.reduce((sum, f) => sum + f.bytes, 0)
  if (total <= LIMIT_BYTES) return undefined
  const list = sized.map((f) => `${f.file} (${Math.round(f.bytes / 1024)}KB)`).join(", ")
  return {
    block: true,
    reason: `read-guard: cat would put ~${Math.round(total / 4 / 1000)}k tokens into context: ${list}. ` +
      "Use read with offset/limit for the part you need, or rg -n to locate it first."
  }
}
