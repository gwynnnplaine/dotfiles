/**
 * Pi runs the tool calls of one assistant message at once. A batch that runs
 * a bash writing a file and a read of that file races: the read runs first
 * and fails with ENOENT or returns the old content. 82 of the 93 read ENOENTs
 * in 30 days of sessions had a bash call in the same batch.
 */

/** A bash tool call that has started and not yet ended. */
export interface RunningBash {
  readonly id: string
  readonly command: string
}

/** Longest a read waits for bash; past it, the read runs anyway. */
export const MAX_WAIT_MS = 5 * 60 * 1000

const basename = (path: string): string => path.slice(path.lastIndexOf("/") + 1)

/**
 * The running bash calls a read of `path` waits for: all of them when the file
 * is missing, since any may create it; when it exists, those whose command
 * names its file name, since those may rewrite it.
 */
export const bashToAwait = (path: string, exists: boolean, running: ReadonlyArray<RunningBash>): ReadonlyArray<string> =>
  running.filter((bash) => !exists || bash.command.includes(basename(path))).map((bash) => bash.id)
