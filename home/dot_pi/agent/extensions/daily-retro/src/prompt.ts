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
  /** The nightly worktree cleanup log (dev.worktrunk.cleanup), if it has run. */
  readonly pruneLog: string
}

export const BACKLOG_FORMAT = `Each item is a level-2 heading \`## R-YYYYMMDD-n: <title>\` followed by:
- status: proposed | applied (<sha>, <date>) | verified (<date>) | regressed (<date>) | rejected (<reason>)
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
4. Find friction, in this order, writing "nothing today" for a lens that finds none:
   - corrections: prompts that redirect, repeat or undo the agent's work;
   - tool errors: clusters by cause, not by tool;
   - bash policy: commands blocked, and whether the agent then found the better way or retried around it;
   - read races, sleep minutes and compactions against the trend;
   - instructions not followed: an AGENTS.md rule or a skill the session should have used.
   To judge a sample, open its session file (the label is the cwd and session id prefix, under ~/.pi/agent/sessions) and read around its time.
5. Propose at most 5 new items, ranked by leverage: (how often × turns or minutes it costs) ÷ effort. Merge with an existing item of the same root cause instead of adding one. The backlog holds process changes only (AGENTS.md, skills, prompts, extensions, scripts in ~/.local/share/chezmoi); list work state (a branch to land, a ticket) under "Work state" in the report instead. Also propose removing a rule or skill that has not fired in two weeks.
6. Read the last run of the nightly worktree cleanup in ${input.pruneLog}: list what it removed, every step marked "!!" failed, and any kept worktree that looks abandoned, for me to decide. Remove nothing yourself.
7. Write reports/${input.label}.md: the trend, verification results, the ranked proposals, work state, and what went well. Add the proposals to backlog.md as proposed. Then show me the proposals and stop: apply one only after I approve it, then mark it applied with the commit sha.

Cite a session and time for every claim. Write secrets and customer data only as placeholders.`
