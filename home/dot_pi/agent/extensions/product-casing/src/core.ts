/**
 * Rewrites the product name to a preferred casing in the system prompt's prose
 * only. Casing is significant outside prose, so identifiers are left alone:
 *
 *  1. Boundary guard. A match is prose only when neither neighbour is a character
 *     that appears in paths, packages, URLs, members, or env vars. A naive
 *     /\bpi\b/ is wrong: `-` and `.` are non-word characters, so \b matches
 *     inside `pi-coding-agent` and `~/.pi/agent` and corrupts both.
 *  2. Code guard. Fenced blocks and inline spans are split out and passed through
 *     untouched, so `pi run --headless` survives even mid-span.
 */

/** Characters that mark a neighbouring token as an identifier rather than prose. */
const IDENTIFIER_CHARACTERS = "A-Za-z0-9_/\\\\.\\-@`~$:"

/** Fenced blocks and inline code spans, captured so `split` keeps them as segments. */
const CODE_SEGMENT = /(```[\s\S]*?```|`[^`\n]*`)/g

export interface CasingRule {
  /** Spellings to rewrite, matched case-insensitively as whole prose words. */
  readonly aliases: ReadonlyArray<string>
  /** Replacement text. */
  readonly canonical: string
}

export const RULES: ReadonlyArray<CasingRule> = [{ aliases: ["pi"], canonical: "PI" }]

const escapeForRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const buildProseMatcher = (aliases: ReadonlyArray<string>): RegExp => {
  const alternatives = aliases.map(escapeForRegex).join("|")
  return new RegExp(`(?<![${IDENTIFIER_CHARACTERS}])(?:${alternatives})(?![${IDENTIFIER_CHARACTERS}])`, "gi")
}

/**
 * Applies every rule to prose segments, leaving code segments byte-identical.
 *
 * `matches` counts every prose occurrence found, including ones already in the
 * canonical casing. `replacements` counts only the ones actually changed. The
 * distinction matters for drift detection: an already-canonical prompt yields
 * matches > 0 with replacements === 0, which is healthy, whereas a reworded
 * prompt yields matches === 0, which is not.
 */
export interface CasingResult {
  readonly text: string
  /** Prose occurrences found, including ones already canonical. */
  readonly matches: number
  /** Occurrences actually changed. */
  readonly replacements: number
}

export const applyProseCasing = (
  text: string,
  rules: ReadonlyArray<CasingRule> = RULES
): CasingResult => {
  const matchers = rules.map((rule) => ({ matcher: buildProseMatcher(rule.aliases), canonical: rule.canonical }))
  let matches = 0
  let replacements = 0

  const rewritten = text
    .split(CODE_SEGMENT)
    .map((segment, index) => {
      const isCodeSegment = index % 2 === 1
      if (isCodeSegment) {
        return segment
      }
      return matchers.reduce(
        (prose, { matcher, canonical }) =>
          prose.replace(matcher, (match) => {
            matches += 1
            if (match === canonical) {
              return match
            }
            replacements += 1
            return canonical
          }),
        segment
      )
    })
    .join("")

  return { text: rewritten, matches, replacements }
}
