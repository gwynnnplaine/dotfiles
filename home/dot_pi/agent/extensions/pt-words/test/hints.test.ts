import { assert, describe, it } from "@effect/vitest";
import { hintOf } from "../src/hints.ts";
import { WORDS } from "../src/words.ts";

const hintFor = (pt: string): string | undefined => {
	const word = WORDS.find((candidate) => candidate.id === pt);
	assert.ok(word, `${pt} is not in the curriculum`);
	return hintOf(word);
};

describe("hintOf", () => {
	const cases: ReadonlyArray<readonly [string, string | undefined]> = [
		["sim", "(н) — через ніс, язик не торкається піднебіння"],
		["carro", "r/rr тут — горлове р, як французьке"],
		["filho", "lh — мʼяке ль, як у «льон»"],
		["adeus", "s перед приголосним і в кінці — ш"],
		["fixe", "кінцеве e майже не чути"],
		["obrigado", "кінцеве o звучить як у"],
		["olá", undefined],
	];
	for (const [pt, expected] of cases) {
		it(pt, () => {
			assert.strictEqual(hintFor(pt), expected);
		});
	}

	it("nasal wins over other rules", () => {
		assert.strictEqual(hintFor("não"), "(н) — через ніс, язик не торкається піднебіння");
	});
});
