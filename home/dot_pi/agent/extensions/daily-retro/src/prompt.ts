/**
 * The retro procedure, sent as the user message /daily-retro starts the
 * agent with. The program computes the numbers; the agent judges them. Each
 * step ends in a check the agent can tell it has met.
 */
import type { Metrics } from "./digest.ts"
import { trendTable } from "./render.ts"

export interface RetroInput {
  /** The period: one date, or `FROM..TO`. */
  readonly label: string
  /** The last date of the period; observations are dated with it. */
  readonly lastDate: string
  /** One digest per day, oldest first. */
  readonly digestPaths: ReadonlyArray<string>
  /** ~/.pi/agent/retro: backlog.md, metrics.jsonl, digests/, reports/. */
  readonly retroHome: string
  /** The last days of metrics, oldest first, ending with `lastDate`. */
  readonly trend: ReadonlyArray<Metrics>
  /** The vh-retro skill: its categories are the lenses each session is examined with. */
  readonly lensesPath: string
  /** The nightly worktree cleanup log (dev.worktrunk.cleanup), if it has run. */
  readonly pruneLog: string
}

export const BACKLOG_FORMAT = `Each item is a level-2 heading \`## R-YYYYMMDD-n: <title>\` followed by:
- status: proposed | applied (<sha>, <date>) | verified (<date>) | regressed (<date>) | rejected (<reason>)
- category: the vh-retro category it falls in
- problem: what costs turns or minutes, and how often
- evidence: session label and time from a digest, per occurrence
- change: the smallest change that removes it, and its target path
- watch: the metrics column or digest section that shows whether it worked
- observations: one dated line per retro that checked it`

export const retroPrompt = (input: RetroInput): string => `Run the daily retro for ${input.label}.

${
  input.digestPaths.length === 1
    ? `The digest of the day's Pi sessions is at ${input.digestPaths[0]}.`
    : `The digests of the period's Pi sessions, one per day:\n${input.digestPaths.map((path) => `- ${path}`).join("\n")}`
} Retro state is in ${input.retroHome}: backlog.md (every improvement proposed, with status), metrics.jsonl (one line per day), reports/.

Metrics, last ${input.trend.length} digested days:

${trendTable(input.trend)}

Steps:

1. Read every digest whole, in chunks with offset/limit. Done when you have read every section of each.
2. Read backlog.md; create it with a one-line header if it is missing. Item format:
${BACKLOG_FORMAT}
   Done when you know every applied item, and every rejected one (never re-propose it without new evidence, and say what is new).
3. Verify each applied item against its watch signal in the trend and the digest. Mark it verified after 3 active days without the friction, regressed when the friction is back (cite the session and time), else add today's observation. Done when every applied item has a line dated ${input.lastDate}.
4. Pick the sessions to examine: from each digest's Sessions table, the 1-3 with the most friction, plus any whose prompts show me correcting, repeating or undoing the agent's work. Done when you have named them with one line each on why.
5. Read ${input.lensesPath} (the vh-retro skill; read it, it cannot be invoked) and examine each picked session with its categories and its file guidance, reading the session file around the moments that cost turns. Also check the digest's bash policy hits (did the agent find the better way after a block, or retry around it) and the trend columns against the backlog. Then propose at most 5 new items, ranked by severity: (how often × turns or minutes it costs) ÷ effort. Merge with an existing item of the same root cause instead of adding one. The backlog holds environment changes only (AGENTS.md, skills, checks, prompts, extensions, scripts in ~/.local/share/chezmoi or the repo the session ran in); list work state (a branch to land, a ticket) under "Work state" in the report instead. Done when each proposal names its category, its evidence and its watch signal.
6. Read the last run of the nightly worktree cleanup in ${input.pruneLog}: list what it removed, every step marked "!!" failed, and any kept worktree that looks abandoned, for me to decide. Remove nothing yourself.
7. Write reports/${input.label}.md: the trend, verification results, the ranked proposals, work state, and what went well. Add the proposals to backlog.md as proposed. Then show me the proposals and stop: apply one only after I approve it, then mark it applied with the commit sha.

Cite a session and time for every claim. Write secrets and customer data only as placeholders.`
