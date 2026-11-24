import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { catTargets } from "./core.ts";

describe("catTargets", () => {
	it("returns the file of a bare cat", () => {
		assert.deepEqual(catTargets("cat src/index.ts"), { dir: undefined, files: ["src/index.ts"] });
	});

	it("keeps flags out of the files and reads every file", () => {
		assert.deepEqual(catTargets("cat -n a.ts b.ts"), { dir: undefined, files: ["a.ts", "b.ts"] });
	});

	it("follows a leading cd, as agents write `cd dir && cat file`", () => {
		assert.deepEqual(catTargets("cd /repo/apps && cat package.json"), { dir: "/repo/apps", files: ["package.json"] });
		assert.deepEqual(catTargets("cd /repo; cat a.md; cat b.md"), { dir: "/repo", files: ["a.md", "b.md"] });
	});

	it("unquotes quoted paths", () => {
		assert.deepEqual(catTargets(`cat "apps/funnel/app/[locale]/page.tsx"`), {
			dir: undefined,
			files: ["apps/funnel/app/[locale]/page.tsx"],
		});
	});

	it("ignores a cat whose output is piped, redirected, or fed by a heredoc", () => {
		assert.equal(catTargets("cat big.log | head -50"), undefined);
		assert.equal(catTargets("cat a.ts > b.ts"), undefined);
		assert.equal(catTargets("cat <<'EOF' > note.md\nhello\nEOF"), undefined);
		assert.equal(catTargets("cat"), undefined);
	});

	it("ignores globs, substitutions, and other commands", () => {
		assert.equal(catTargets("cat src/*.ts"), undefined);
		assert.equal(catTargets("cat $(git ls-files)"), undefined);
		assert.equal(catTargets("rg -n cat src"), undefined);
		assert.equal(catTargets("git diff && cat a.ts"), undefined);
	});
});
