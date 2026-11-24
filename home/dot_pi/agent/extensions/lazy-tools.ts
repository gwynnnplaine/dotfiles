/**
 * Lazy tool groups: rarely used extension tools start undeclared, and a small
 * `<group>_enable` loader declares them on demand, the way pi-web-access does
 * with `web_enable`. Each declared tool sends its JSON schema on every request,
 * and Anthropic reports tool choice degrading past 30–50 tools.
 *
 * Trade-off: enabling a group mid-session changes the tool list, which costs
 * one full prompt-cache rewrite. Keep a group here only while it is used in a
 * minority of sessions.
 */
import { buildSessionContext, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

type Group = { loader: string; tools: readonly string[]; label: string; when: string };

const GROUPS: readonly Group[] = [
  {
    loader: "herdr_enable",
    tools: ["herdr_layout", "herdr_pane", "herdr_agent"],
    label: "Herdr terminal control",
    when: "Call herdr_enable first when the user mentions Herdr or asks to inspect or control Herdr panes, tabs, workspaces or agents.",
  },
  {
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
      "evaluate_browser",
    ],
    label: "computer and browser control",
    when: "Call ui_enable first to see or drive a desktop app or a browser page: observe, click, type, navigate, or evaluate JavaScript in a managed browser.",
  },
  {
    loader: "github_enable",
    tools: ["github"],
    label: "GitHub thread formatting",
    when: "Call github_enable first to read a GitHub issue, PR or discussion as markdown, list PR file changes, or download PR images.",
  },
  {
    loader: "recall_enable",
    tools: ["session_search", "session_query"],
    label: "past-session recall",
    when: "Call recall_enable first to search or query past Pi sessions.",
  },
];

// Tool names the branch has declared, from Pi's tool-change records; undefined when it has none.
function declaredInTranscript(ctx: ExtensionContext): Set<string> | undefined {
  let tools: Set<string> | undefined;
  for (const message of buildSessionContext(ctx.sessionManager.getBranch()).messages as any[]) {
    if (message.role !== "system" || !("toolsAdded" in message || "toolsRemoved" in message)) continue;
    tools ??= new Set();
    for (const tool of message.toolsRemoved ?? []) tools.delete(tool.name);
    for (const tool of message.toolsAdded ?? []) tools.add(tool.name);
  }
  return tools;
}

export default function (pi: ExtensionAPI) {
  const registered = () => new Set(pi.getAllTools().map((tool) => tool.name));

  for (const group of GROUPS) {
    pi.registerTool({
      name: group.loader,
      label: `Enable ${group.label}`,
      description: `Declare the ${group.label} tools (${group.tools.join(", ")}) for the next model request. Does nothing else.`,
      promptSnippet: group.when,
      parameters: Type.Object({}, { additionalProperties: false }),
      async execute() {
        const missing = group.tools.filter((name) => !registered().has(name));
        if (missing.length > 0) {
          return { isError: true, content: [{ type: "text", text: `Not installed in this session: ${missing.join(", ")}.` }], details: { missing } };
        }
        pi.setActiveTools([...new Set([...pi.getActiveTools().filter((name) => name !== group.loader), ...group.tools])]);
        return { content: [{ type: "text", text: `Enabled: ${group.tools.join(", ")}.` }], details: { enabled: group.tools } };
      },
    });
  }

  // A fresh branch starts with each installed group behind its loader. A branch
  // with tool-change records keeps what it declared; an old branch without
  // records keeps every tool, so resuming it does not rewrite its cache.
  function select(ctx: ExtensionContext) {
    const declared = declaredInTranscript(ctx);
    const fresh = buildSessionContext(ctx.sessionManager.getBranch()).messages.length === 0;
    if (!declared && !fresh) return;

    const installed = registered();
    const lazy = new Set<string>();
    const loaders: string[] = [];
    for (const group of GROUPS) {
      const tools = group.tools.filter((name) => installed.has(name));
      if (tools.length === 0) {
        lazy.add(group.loader);
        continue;
      }
      const on = declared ? tools.every((name) => declared.has(name)) : false;
      if (on) lazy.add(group.loader);
      else {
        for (const name of tools) lazy.add(name);
        loaders.push(group.loader);
      }
    }
    pi.setActiveTools([...new Set([...pi.getActiveTools().filter((name) => !lazy.has(name)), ...loaders])]);
  }

  pi.on("session_start", (_event, ctx) => select(ctx));
  pi.on("session_tree", (_event, ctx) => select(ctx));
}
