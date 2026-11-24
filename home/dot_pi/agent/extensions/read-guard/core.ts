/**
 * Recognises a shell command whose output is whole files dumped with `cat`:
 * one or more `cat` segments, optionally after one `cd`, joined by `;` or `&&`,
 * with no pipe, redirect, heredoc, glob or substitution. Anything else is not a
 * dump this guard can prove, so it returns undefined and the command runs.
 */

export type CatTargets = {
	// Directory from a leading `cd`; undefined means the session cwd.
	readonly dir: string | undefined;
	readonly files: readonly string[];
};

const SHELL_SYNTAX = /[|<>`*?{}\n]|\$\(/;

function words(segment: string): string[] | undefined {
	const out: string[] = [];
	for (const match of segment.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)) {
		const word = match[1] ?? match[2] ?? match[3];
		if (word === undefined) return undefined;
		out.push(word);
	}
	return out;
}

function unquotedSyntax(command: string): boolean {
	return SHELL_SYNTAX.test(command.replace(/"[^"]*"|'[^']*'/g, ""));
}

export function catTargets(command: string): CatTargets | undefined {
	if (unquotedSyntax(command)) return undefined;

	const segments = command.split(/;|&&/).map((s) => s.trim()).filter((s) => s.length > 0);
	let dir: string | undefined;
	const files: string[] = [];

	for (const [index, segment] of segments.entries()) {
		const [head, ...args] = words(segment) ?? [];
		if (head === "cd" && index === 0 && args.length === 1) {
			dir = args[0];
			continue;
		}
		if (head !== "cat") return undefined;
		const paths = args.filter((arg) => !arg.startsWith("-"));
		if (paths.length === 0) return undefined;
		files.push(...paths);
	}

	return files.length > 0 ? { dir, files } : undefined;
}
