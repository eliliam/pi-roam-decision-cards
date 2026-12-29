// An unfinished card's answers, kept in this browser until the card is sent or declined, so a reload or a look at another
// session doesn't lose them. A browser that stores nothing only loses that.

import type { RequestId } from "@earendil-works/pi-roam/v1";
import type { CardAnswer, CardInput } from "./contract.ts";

/**
 * One question as it is being answered. Other's text stays when another option is picked, and counts only while `otherOn`.
 * `note` is there once its field is open.
 */
export type Draft = {
	readonly picked: readonly string[];
	readonly otherOn: boolean;
	readonly other: string;
	readonly note?: string;
};

const keyOf = (request: RequestId) => `decision-cards.draft:${request}`;

/** The kept answers of `request`, or a blank one per question. */
export function readDraft(request: RequestId, questions: CardInput["questions"]): readonly Draft[] {
	try {
		const kept: unknown = JSON.parse(localStorage.getItem(keyOf(request)) ?? "null");
		if (Array.isArray(kept) && kept.length === questions.length && kept.every(isDraft)) return kept;
	} catch {
		// Not readable: start blank.
	}
	return questions.map(() => ({ picked: [], otherOn: false, other: "" }));
}

export function keepDraft(request: RequestId, drafts: readonly Draft[]): void {
	try {
		localStorage.setItem(keyOf(request), JSON.stringify(drafts));
	} catch {
		// Not stored: the answers stay on the page.
	}
}

export function dropDraft(request: RequestId): void {
	try {
		localStorage.removeItem(keyOf(request));
	} catch {
		// Nothing was stored.
	}
}

/** What is sent for `draft`: empty texts are left out. */
export function answerOf({ picked, otherOn, other, note }: Draft): CardAnswer["answers"][number] {
	return {
		picked: [...picked],
		...(otherOn && other.trim() ? { other: other.trim() } : {}),
		...(note?.trim() ? { note: note.trim() } : {}),
	};
}

function isDraft(value: unknown): value is Draft {
	if (typeof value !== "object" || value === null) return false;
	const { picked, otherOn, other, note = "" } = value as Record<string, unknown>;
	return (
		Array.isArray(picked) &&
		typeof otherOn === "boolean" &&
		[...picked, other, note].every((text) => typeof text === "string")
	);
}
