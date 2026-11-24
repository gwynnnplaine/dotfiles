/**
 * read-guard: blocks a bash `cat` that would dump large files into context.
 * A dump is re-read on every later request of the session; `read` with
 * offset/limit, or `rg -n` first, takes only the part the task needs.
 * Small files pass: the guard blocks only above LIMIT_BYTES in total.
 *
 * Tests: `node --test core.test.ts` in this directory.
 */
import { isToolCallEventType, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { catTargets } from "./core.ts";

const LIMIT_BYTES = 16 * 1024;

function sizeOf(file: string): number {
	try {
		const stat = statSync(file);
		return stat.isFile() ? stat.size : 0;
	} catch {
		return 0;
	}
}

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", (event, ctx) => {
		if (!isToolCallEventType("bash", event)) return undefined;
		const targets = catTargets(event.input.command);
		if (!targets) return undefined;

		const base = path.resolve(ctx.cwd, (targets.dir ?? ".").replace(/^~(?=\/|$)/, homedir()));
		const sized = targets.files.map((file) => ({ file, bytes: sizeOf(path.resolve(base, file)) }));
		const total = sized.reduce((sum, f) => sum + f.bytes, 0);
		if (total <= LIMIT_BYTES) return undefined;

		const list = sized.map((f) => `${f.file} (${Math.round(f.bytes / 1024)}KB)`).join(", ");
		return {
			block: true,
			reason:
				`read-guard: cat would put ~${Math.round(total / 4 / 1000)}k tokens into context: ${list}. ` +
				"Use read with offset/limit for the part you need, or rg -n to locate it first.",
		};
	});
}
