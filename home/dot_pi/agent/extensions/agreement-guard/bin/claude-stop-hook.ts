#!/usr/bin/env node
/**
 * Claude Code Stop hook: the same check as the Pi extension. When the final
 * reply opens by agreeing with the user, exit 2 with the rewrite instruction
 * on stderr; Claude Code feeds stderr back and the agent answers again.
 *
 * `stop_hook_active` is true when this stop follows a hook's block, so a
 * second agreeing reply is let through and the hook cannot loop.
 * Any input it cannot read exits 0: a broken hook never blocks a session.
 */
import { agreementOpener, rewriteInstruction } from "../src/core.ts"

const readStdin = async (): Promise<string> => {
  const chunks: Array<Buffer> = []
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString("utf8")
}

/** The Stop hook input fields this hook reads, decoded by hand: the hook imports nothing. */
const parseInput = (raw: string): { readonly active: boolean; readonly reply: string } | undefined => {
  try {
    const input: unknown = JSON.parse(raw)
    if (typeof input !== "object" || input === null) return undefined
    const active = "stop_hook_active" in input && input.stop_hook_active === true
    const reply = "last_assistant_message" in input ? input.last_assistant_message : undefined
    return typeof reply === "string" ? { active, reply } : undefined
  } catch {
    return undefined
  }
}

const input = parseInput(await readStdin())
const phrase = input === undefined || input.active ? undefined : agreementOpener(input.reply)
if (phrase !== undefined) {
  process.stderr.write(rewriteInstruction(phrase) + "\n")
  process.exit(2)
}
