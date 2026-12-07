/**
 * Detects a reply that opens by agreeing with the user ("You're right",
 * "Agreed", "Good catch") and builds the instruction that sends it back.
 *
 * Why: a retro on 100 sessions (2026-12-02) found 116 replies opening this way
 * and 1 disagreement in 4,081 replies. A rule in AGENTS.md alone does not hold
 * (claude-code issues #3382, #6120, #37254), so both harnesses check the reply.
 *
 * Shared by the Pi extension and the Claude Code Stop hook (`bin/`), so it
 * imports nothing: the hook runs this file with plain `node`.
 */

/** Openers that agree before saying why. Matched at the very start, case-insensitively. */
const AGREEMENT_OPENERS: ReadonlyArray<RegExp> = [
  /^(?:you're|you are|youre) (?:absolutely |totally |completely |exactly |100% )?(?:right|correct)\b/i,
  /^(?:agreed|i agree|i fully agree|i completely agree)\b/i,
  /^(?:right|correct|exactly|absolutely|true|yes, you're right)(?=[.,:;!—–-])/i,
  /^(?:good|great|fair|excellent|valid|nice|sharp) (?:catch|point|call|question|push|concern|observation)\b/i,
  /^that's (?:right|correct|a (?:good|great|fair|valid) (?:point|catch|call))\b/i
]

/** Leading markdown a reply may open with before its first word: headings, quotes, emphasis, list marks. */
const LEADING_MARKUP = /^(?:\s|#{1,6} |> |[*_`]+|[-+] )+/

/**
 * The agreement phrase a reply opens with, or `undefined` when it opens any
 * other way. Only the opener counts: "I checked, and you're right" passes,
 * because the check comes first.
 */
export const agreementOpener = (reply: string): string | undefined => {
  const start = reply.replace(/[‘’]/g, "'").replace(LEADING_MARKUP, "")
  for (const opener of AGREEMENT_OPENERS) {
    const match = opener.exec(start)
    if (match !== null) return match[0]
  }
  return undefined
}

/** What the agent is told when its reply opened with `phrase`. Shown to the model, not the user. */
export const rewriteInstruction = (phrase: string): string =>
  [
    `Your last reply opened by agreeing with the user ("${phrase}"). Answer again, without that opener or any synonym of it.`,
    "Start with one verdict, in plain words:",
    "- My mistake: say what you got wrong and what you did not check.",
    "- New information: name what the user told you that you did not know.",
    "- Your preference: name it as the user's preference and state the trade-off it costs.",
    "- I disagree: give the reason and the evidence (file and line, a measurement, a source).",
    "Agree only with what you checked in this session, and name the check."
  ].join("\n")
