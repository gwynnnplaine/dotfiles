@~/.agents/AGENTS.md

## Claude Code

- **Subagents**: when asked, use the Agent tool, and SendMessage to continue one. When the user asks for a visible terminal they can talk to, use the `rex` CLI (the `rex` skill has its guide): `rex run --focus=false --label <name> -c <dir> -- <cmd>`, read with `rex capture -b <name> --trim`, and `rex block close <name>` the ones you opened when the work is done.
