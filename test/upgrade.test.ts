// A Pi with cards of an older version of this plugin takes the new one: every other test starts with an empty Pi, which
// takes any shape.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { it } from "node:test";
import { DecisionCard } from "../contract.ts";

/** Each version's shape. A released one never changes: a new shape is a new version, with its `migrate`. */
const SHAPES: Readonly<Record<number, string>> = { 2: "fdefc96017bd136a", 3: "2d64583e11f58533" };

it("has a new version for every new shape of a card", () => {
	const shape = createHash("sha256").update(DecisionCard.fingerprint).digest("hex").slice(0, 16);
	assert.equal(
		shape,
		SHAPES[DecisionCard.version],
		"raise DecisionCard's version, migrate the older ones, add it here",
	);
});

it("reads the one marked area a picture had before", () => {
	const kept = { picture: "p", name: "a.png", width: 40, height: 20 };
	const area = { x: 1, y: 2, width: 3, height: 4 };
	const card = (after: object) => ({
		questions: [
			{
				question: "Which?",
				options: [{ label: "A" }],
				attachments: [{ kind: "before-after", before: kept, after }],
			},
		],
	});
	const now = card({ ...kept, marks: [{ kind: "area", ...area }] });
	assert.deepEqual(DecisionCard.inputAt(card({ ...kept, mark: area }), 2), now);
});

it("reads cards from before attachments", () => {
	const input = { title: "Old", questions: [{ question: "Which?", options: [{ label: "A" }] }] };
	const answer = { answers: [{ picked: ["A"], note: "Soon" }] };
	assert.deepEqual(DecisionCard.inputAt(input, 1), input);
	assert.deepEqual(DecisionCard.answerAt(answer, 1), answer);
});
