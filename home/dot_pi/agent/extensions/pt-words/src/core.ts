/**
 * Pure core of pt-words: domain types, the progress file schema, and the
 * passive spaced-repetition scheduler. No I/O, no clock, no UI.
 */

import { absurd } from "effect/Function";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

export const WordId = Schema.String.pipe(Schema.brand("WordId"));
export type WordId = typeof WordId.Type;

/** A local calendar day, `YYYY-MM-DD`. */
export const DayKey = Schema.String.pipe(Schema.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)), Schema.brand("DayKey"));
export type DayKey = typeof DayKey.Type;

/** One European Portuguese entry: the word itself, its Ukrainian meaning, Portugal IPA when Wiktionary has it, and a Cyrillic pronunciation hint. */
export interface Word {
	readonly id: WordId;
	readonly uk: string;
	readonly ipa: string | undefined;
	readonly say: string;
}

/** Exposures already seen while a word is still being learned. */
export const Seen = Schema.Literals([1, 2, 3, 4, 5]);
export type Seen = typeof Seen.Type;

export const CardState = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("learning"), seen: Seen, dueAtMs: Schema.Finite, introducedOn: DayKey }),
	Schema.Struct({ kind: Schema.Literal("retired"), reason: Schema.Literals(["learned", "skipped"]) }),
]);
export type CardState = typeof CardState.Type;

export type Display = "on" | "off";

export interface Progress {
	readonly version: 1;
	readonly display: Display;
	readonly cards: ReadonlyMap<WordId, CardState>;
	readonly current: WordId | undefined;
}

export type Pick =
	| { readonly kind: "review"; readonly word: Word; readonly seen: Seen }
	| { readonly kind: "new"; readonly word: Word }
	| { readonly kind: "rest" };

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** Delay before the next exposure, keyed by exposures seen so far. The exposure after `5` retires the word as learned. */
export const INTERVAL_AFTER: Readonly<Record<Seen, number>> = {
	1: 10 * MINUTE_MS,
	2: 1 * DAY_MS,
	3: 3 * DAY_MS,
	4: 7 * DAY_MS,
	5: 21 * DAY_MS,
};

export const INTERVALS_MS: readonly [number, number, number, number, number] = [
	INTERVAL_AFTER[1],
	INTERVAL_AFTER[2],
	INTERVAL_AFTER[3],
	INTERVAL_AFTER[4],
	INTERVAL_AFTER[5],
];

export const NEW_WORDS_PER_DAY = 5;

export const emptyProgress: Progress = { version: 1, display: "on", cards: new Map(), current: undefined };

/** Curriculum ids are plain strings; the brand marks them as checked. */
export const wordId = (pt: string): WordId => WordId.make(pt);

const pad = (n: number): string => String(n).padStart(2, "0");

/** Local calendar day, so the daily new-word cap resets at the user's midnight. */
export function dayKeyOf(date: Date): DayKey {
	return DayKey.make(`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`);
}

export function pickNext(words: readonly Word[], progress: Progress, nowMs: number, today: DayKey): Pick {
	const byId = new Map(words.map((word) => [word.id, word]));

	const due = [...progress.cards]
		.flatMap(([id, card]) => {
			const word = byId.get(id);
			return word !== undefined && card.kind === "learning" && card.dueAtMs <= nowMs ? [{ word, card }] : [];
		})
		.toSorted((a, b) => a.card.dueAtMs - b.card.dueAtMs);
	const mostOverdue = due[0];
	if (mostOverdue !== undefined) {
		return { kind: "review", word: mostOverdue.word, seen: mostOverdue.card.seen };
	}

	const introducedToday = [...progress.cards.values()].filter(
		(card) => card.kind === "learning" && card.introducedOn === today,
	).length;
	if (introducedToday >= NEW_WORDS_PER_DAY) {
		return { kind: "rest" };
	}

	const fresh = words.find((word) => !progress.cards.has(word.id));
	return fresh === undefined ? { kind: "rest" } : { kind: "new", word: fresh };
}

/** The exposure count after one more exposure; a word retires after its fifth. */
const NEXT_SEEN: Readonly<Record<Seen, Seen | "done">> = { 1: 2, 2: 3, 3: 4, 4: 5, 5: "done" };

/** The learning word after the current one, in introduction order, wrapping around. Used while nothing is due, so the screen still changes. */
function nextInCycle(progress: Progress): WordId | undefined {
	const learning = [...progress.cards].filter(([, card]) => card.kind === "learning").map(([id]) => id);
	const index = progress.current === undefined ? -1 : learning.indexOf(progress.current);
	return learning[(index + 1) % learning.length];
}

/**
 * Records the exposure of a picked word and makes it the displayed one.
 * `rest` cycles through words being learned without counting an exposure,
 * so the schedule is unchanged.
 */
export function expose(progress: Progress, pick: Pick, nowMs: number, today: DayKey): Progress {
	const cards = new Map(progress.cards);
	switch (pick.kind) {
		case "rest": {
			const current = nextInCycle(progress) ?? progress.current;
			return current === progress.current ? progress : { ...progress, current };
		}
		case "new":
			cards.set(pick.word.id, { kind: "learning", seen: 1, dueAtMs: nowMs + INTERVAL_AFTER[1], introducedOn: today });
			return { ...progress, cards, current: pick.word.id };
		case "review": {
			const previous = progress.cards.get(pick.word.id);
			const introducedOn = previous?.kind === "learning" ? previous.introducedOn : today;
			const seen = NEXT_SEEN[pick.seen];
			cards.set(
				pick.word.id,
				seen === "done"
					? { kind: "retired", reason: "learned" }
					: { kind: "learning", seen, dueAtMs: nowMs + INTERVAL_AFTER[seen], introducedOn },
			);
			return { ...progress, cards, current: pick.word.id };
		}
		default:
			return absurd(pick);
	}
}

/** Retires the displayed word because the user already knows it. No current word is a no-op. */
export function skipCurrent(progress: Progress): Progress {
	if (progress.current === undefined) {
		return progress;
	}
	const cards = new Map(progress.cards);
	cards.set(progress.current, { kind: "retired", reason: "skipped" });
	return { ...progress, cards, current: undefined };
}

export interface Stats {
	readonly learning: number;
	readonly learned: number;
	readonly skipped: number;
	readonly newToday: number;
	readonly unseen: number;
}

export function statsOf(words: readonly Word[], progress: Progress, today: DayKey): Stats {
	const cards = [...progress.cards.values()];
	return {
		learning: cards.filter((card) => card.kind === "learning").length,
		learned: cards.filter((card) => card.kind === "retired" && card.reason === "learned").length,
		skipped: cards.filter((card) => card.kind === "retired" && card.reason === "skipped").length,
		newToday: cards.filter((card) => card.kind === "learning" && card.introducedOn === today).length,
		unseen: words.filter((word) => !progress.cards.has(word.id)).length,
	};
}

/**
 * The progress file, `~/.pi/agent/pt-words.json`. Its shape is a one-way door:
 * existing files must keep decoding. Unknown future versions and any malformed
 * card fail the whole decode.
 */
export const ProgressFile = Schema.Struct({
	version: Schema.Literal(1),
	display: Schema.Literals(["on", "off"]),
	current: Schema.optionalKey(WordId),
	cards: Schema.Record(WordId, CardState),
});

const ProgressJson = Schema.fromJsonString(ProgressFile, { space: "\t" });
const decodeProgressJson = Schema.decodeUnknownResult(ProgressJson);
const encodeProgressJson = Schema.encodeSync(ProgressJson);

export function parseProgress(text: string): Result.Result<Progress, Schema.SchemaError> {
	return Result.map(decodeProgressJson(text), (file) => ({
		version: file.version,
		display: file.display,
		cards: new Map(Object.entries(file.cards).map(([id, card]) => [wordId(id), card])),
		current: file.current,
	}));
}

export function serializeProgress(progress: Progress): string {
	const file: typeof ProgressFile.Type = {
		version: progress.version,
		display: progress.display,
		...(progress.current === undefined ? {} : { current: progress.current }),
		cards: Object.fromEntries(progress.cards),
	};
	return `${encodeProgressJson(file)}\n`;
}
