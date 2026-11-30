export type StandardsTier = "violation" | "smell"
export type StandardsRule = "comment" | "cast" | "boolean" | "naming"

export interface StandardsFinding {
  readonly tier: StandardsTier
  readonly rule: StandardsRule
  readonly lineText: string
  readonly hint: string
}

export interface LocatedFinding extends StandardsFinding {
  /** 1-based line in the file after the write; undefined when the file could not be read. */
  readonly lineNo: number | undefined
}

const COMMENT_HINT = "Express intent in code or delete. Only `// SAFETY:` above a cast or JSDoc on exports is allowed."
const CAST_HINT = "Type it, narrow it, or parse it. Never bridge with a cast."
const BOOL_HINT_FLAG = "Flag arg or contradictory field? Prefer a union so the call site reads."
const BOOL_HINT_UNPREFIXED = "Boolean without is/has/can/should — and a bare boolean is often a union in disguise."

const VAGUE_NAMES: ReadonlySet<string> = new Set(["data", "info", "temp", "tmp", "stuff", "thing", "foo", "bar", "baz"])
const VAGUE_FUNCTIONS: ReadonlySet<string> = new Set(["handle", "process"])
const BOOLEAN_PREFIX = /^(is|has|can|should|will|are|was|did|does)/
const LINT_DIRECTIVE =
  /^(eslint\b|oxlint\b|prettier\b|biome\b|@ts-|v8 ignore|c8 ignore|istanbul|deno-lint|dprint|#?region|#?endregion|<reference)/i

const detectComment = (trimmed: string): ReadonlyArray<StandardsFinding> => {
  if (trimmed.startsWith("//")) {
    const body = trimmed.slice(2).trimStart()
    if (body.startsWith("SAFETY:") || LINT_DIRECTIVE.test(body)) return []
    return [{ tier: "violation", rule: "comment", lineText: trimmed, hint: COMMENT_HINT }]
  }
  if (trimmed.startsWith("/*") && !trimmed.startsWith("/**")) {
    return [{ tier: "violation", rule: "comment", lineText: trimmed, hint: COMMENT_HINT }]
  }
  return []
}

const detectCasts = (line: string, trimmed: string): ReadonlyArray<StandardsFinding> => [
  ...(/\bas\s+(any|unknown|never)\b/.test(line) ? [{ tier: "violation", rule: "cast", lineText: trimmed, hint: CAST_HINT } as const] : []),
  ...(/@ts-(ignore|expect-error|nocheck)\b/.test(line)
    ? [{ tier: "violation", rule: "cast", lineText: trimmed, hint: CAST_HINT } as const]
    : [])
]

const detectBooleanSmells = (line: string, trimmed: string): ReadonlyArray<StandardsFinding> =>
  [...line.matchAll(/([A-Za-z_$][\w$]*)\s*\??\s*:\s*boolean\b/g)]
    .filter((match) => !line.slice(0, match.index).trimEnd().endsWith(")"))
    .map((match) => ({
      tier: "smell",
      rule: "boolean",
      lineText: trimmed,
      hint: BOOLEAN_PREFIX.test(match[1] ?? "") ? BOOL_HINT_FLAG : BOOL_HINT_UNPREFIXED
    }))

const detectNamingSmells = (line: string, trimmed: string): ReadonlyArray<StandardsFinding> => {
  const out: Array<StandardsFinding> = []
  for (const match of line.matchAll(/\b(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g)) {
    const name = match[1] ?? ""
    if (VAGUE_NAMES.has(name)) {
      out.push({ tier: "smell", rule: "naming", lineText: trimmed, hint: `"${name}" says nothing — name what it holds.` })
    } else if (VAGUE_FUNCTIONS.has(name)) {
      out.push({ tier: "smell", rule: "naming", lineText: trimmed, hint: `"${name}" is a vague verb — name the action.` })
    }
  }
  const boolAssign = line.match(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=]+)?=\s*(?:true|false)\b/)
  const name = boolAssign?.[1]
  if (name !== undefined && !BOOLEAN_PREFIX.test(name)) {
    out.push({ tier: "smell", rule: "naming", lineText: trimmed, hint: `boolean "${name}" needs an is/has/can/should prefix.` })
  }
  return out
}

/** Findings in `text`, one per distinct (rule, line, hint). Cost: four regex passes per line. */
export const scanStandards = (text: string): ReadonlyArray<StandardsFinding> => {
  const findings: Array<StandardsFinding> = []
  const seen = new Set<string>()
  for (const raw of text.split("\n")) {
    const trimmed = raw.trim()
    if (trimmed.length === 0) continue
    const candidates = [
      ...detectComment(trimmed),
      ...detectCasts(raw, trimmed),
      ...detectBooleanSmells(raw, trimmed),
      ...detectNamingSmells(raw, trimmed)
    ]
    for (const finding of candidates) {
      const key = `${finding.rule}::${finding.lineText}::${finding.hint}`
      if (seen.has(key)) continue
      seen.add(key)
      findings.push(finding)
    }
  }
  return findings
}

/** Each finding with the first line of `fileText` whose trimmed text matches; undefined `fileText` locates nothing. */
export const locate = (
  fileText: string | undefined,
  findings: ReadonlyArray<StandardsFinding>
): ReadonlyArray<LocatedFinding> => {
  const firstLineByTrim = new Map<string, number>()
  for (const [index, line] of (fileText?.split("\n") ?? []).entries()) {
    const key = line.trim()
    if (!firstLineByTrim.has(key)) firstLineByTrim.set(key, index + 1)
  }
  return findings.map((finding) => ({ ...finding, lineNo: firstLineByTrim.get(finding.lineText) }))
}

export const formatReport = (relPath: string, located: ReadonlyArray<LocatedFinding>): string => {
  const violations = located.filter((finding) => finding.tier === "violation")
  const smells = located.filter((finding) => finding.tier === "smell")
  const verb = violations.length > 0 ? "Fix before continuing." : "Consider before continuing."
  const group = (title: string, findings: ReadonlyArray<LocatedFinding>): ReadonlyArray<string> =>
    findings.length === 0 ? [] : ["", title, ...findings.flatMap((finding) => {
      const at = finding.lineNo === undefined ? relPath : `${relPath}:${finding.lineNo}`
      return [`  ${at}  ${finding.rule}  →  ${finding.lineText}`, `     ${finding.hint}`]
    })]
  return [
    `⚠ standards-guard — you just wrote code that trips AGENTS.md. ${verb}`,
    ...group("Violations (provable):", violations),
    ...group("Smells (judgment — say why if you keep them):", smells)
  ].join("\n")
}

export const isSupportedFile = (path: string): boolean =>
  !path.endsWith(".d.ts") && (path.endsWith(".ts") || path.endsWith(".tsx"))

/** A file in any of these directories, or below one, is in a guarded project. */
export const PROJECT_MARKERS: ReadonlyArray<string> = ["AGENTS.md", ".oxlintrc.jsonc", ".oxlintrc.json"]
