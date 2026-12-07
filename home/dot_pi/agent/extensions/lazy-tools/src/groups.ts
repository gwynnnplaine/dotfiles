/** A set of tools declared together, on demand, by calling its loader tool. */
export interface Group {
  readonly loader: string
  readonly tools: ReadonlyArray<string>
  readonly label: string
  readonly when: string
  /**
   * A prompt this matches enables the group before its run, as if the model
   * had called the loader. Leave it out to enable only through the loader.
   */
  readonly trigger?: RegExp
}

export const UI = {
  loader: "ui_enable",
  tools: [
    "find_roots",
    "observe_ui",
    "search_ui",
    "expand_ui",
    "inspect_ui",
    "act_ui",
    "read_text",
    "wait_for",
    "launch_browser",
    "navigate_browser",
    "evaluate_browser"
  ],
  label: "computer and browser control",
  when:
    "Call ui_enable first to see or drive a desktop app or a browser page: observe, click, type, navigate, or evaluate JavaScript in a managed browser."
} as const satisfies Group

export const GITHUB = {
  loader: "github_enable",
  tools: ["github"],
  label: "GitHub thread formatting",
  when:
    "Call github_enable first to read a GitHub issue, PR or discussion as markdown, list PR file changes, or download PR images."
} as const satisfies Group

export const RECALL = {
  loader: "recall_enable",
  tools: ["session_search", "session_query"],
  label: "past-session recall",
  when: "Call recall_enable first to search or query past Pi sessions."
} as const satisfies Group

export const REX = {
  loader: "rex_enable",
  tools: ["rex"],
  label: "Rex tabs and panes",
  when:
    "Call rex_enable first to run something the user should see in its own Rex tab, pane or floating pane (a dev server, a watcher, a REPL, another agent such as pi), then read its screen, type into it, wait for it to exit, print output, or finish an agent turn, list panes and agent states, rename, focus, or close it.",
  // "rex" as a word: a prompt naming Rex, its CLI, or the rex skill (expanded into the prompt).
  trigger: /\brex\b/i
} as const satisfies Group

export const GROUPS: ReadonlyArray<Group> = [UI, GITHUB, RECALL, REX]
