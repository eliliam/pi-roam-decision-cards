// The decision card: what an agent asks (`CardInput`), what a person answers (`CardAnswer`), the request type that
// carries both, and the switches of the agents' tools. Data only: every facet imports it.

import {
	arr,
	bool,
	described,
	invalid,
	obj,
	oneOf,
	opt,
	participant,
	type RequestId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { AskedAttachments, Attachments } from "./attachments.ts";
import { messages } from "./messages.ts";
import { decisionCardsPlugin } from "./plugin.ts";

/** The most options a question offers; the card adds "Other" to them. */
export const OPTIONS_MAX = 10;

/** The most questions on one card. */
const QUESTIONS_MAX = 20;

const Line = str({ min: 1, max: 500 });
const Paragraph = str({ min: 1, max: 4000 });

const Option = obj({
	label: described(Line, 'The choice, in a few words. Never "Other": the card adds that itself.'),
	pros: opt(described(arr(Line, { max: 10 }), "What speaks for it, one short line each.")),
	cons: opt(described(arr(Line, { max: 10 }), "What speaks against it, one short line each.")),
	recommended: opt(described(bool(), "Marks it Recommended and lists it first. Nothing is ever preselected.")),
});

const ATTACHED = "Shown between the text and the choices.";

const questionFields = {
	question: described(Line, "The question itself, one sentence."),
	context: opt(described(Paragraph, "What only this question needs. Markdown.")),
	several: opt(described(bool(), "Whether several options may be picked. Default: exactly one.")),
	options: described(
		arr(Option, { min: 1, max: OPTIONS_MAX }),
		`1 to ${OPTIONS_MAX} options, as many as are useful. "Other" with free text is always added.`,
	),
};

const cardFields = {
	title: opt(described(Line, "What the card is about. Give one with several questions.")),
	decides: opt(described(Paragraph, "One plain sentence: what the answer decides.")),
	points: opt(described(arr(Paragraph, { max: 10 }), "Key facts, one each. Markdown: **Risk:** …")),
	matters: opt(described(Paragraph, "Why it matters. Markdown.")),
	background: opt(described(str({ min: 1, max: 20_000 }), "Details, folded away until opened. Markdown.")),
	waits: opt(described(bool(), "True only when you can't do anything useful before the answer. Default: false.")),
};

/** What an agent asks on one card, field by field: its pictures are files. */
export const AskedFields = {
	...cardFields,
	attachments: opt(described(AskedAttachments, `For the whole card. ${ATTACHED}`)),
	questions: arr(
		obj({ ...questionFields, attachments: opt(described(AskedAttachments, `For this question. ${ATTACHED}`)) }),
		{ min: 1, max: QUESTIONS_MAX },
	),
};
const AskedCard = obj(AskedFields);
export type AskedCard = Static<typeof AskedCard>;

/** A card as it is sent: its pictures are kept copies. */
export const CardInput = obj({
	...cardFields,
	attachments: opt(Attachments),
	questions: arr(obj({ ...questionFields, attachments: opt(Attachments) }), { min: 1, max: QUESTIONS_MAX }),
});
export type CardInput = Static<typeof CardInput>;

const QuestionAnswer = obj({
	picked: arr(Line, { max: OPTIONS_MAX }),
	other: opt(str({ min: 1, max: 10_000 })),
	note: opt(str({ min: 1, max: 10_000 })),
});

/** One answer per question, in the card's order. */
export const Answers = arr(QuestionAnswer, { max: QUESTIONS_MAX });

/** What a person answered: one entry per question, in the card's order. */
export const CardAnswer = obj({ answers: Answers });
export type CardAnswer = Static<typeof CardAnswer>;

/** Why `card` can't be sent, in words for the agent; `undefined` when it can. */
export function cardProblem({ questions }: AskedCard): string | undefined {
	const asked = questions.map(({ question }) => question.trim().toLowerCase());
	if (new Set(asked).size < asked.length) return "The card asks the same question twice.";
	for (const { question, options, several } of questions) {
		const labels = options.map(({ label }) => label.trim().toLowerCase());
		if (new Set(labels).size < labels.length) return `"${question}" offers the same option twice.`;
		if (labels.includes("other")) return `"${question}": leave "Other" out, the card adds it.`;
		if (!several && options.filter(({ recommended }) => recommended).length > 1)
			return `"${question}" takes one answer, so recommend at most one option.`;
	}
	return undefined;
}

/** `card` with each question's recommended options first, the rest in the agent's order. */
export function recommendedFirst<C extends { readonly questions: CardInput["questions"] }>(card: C): C {
	const questions = card.questions.map((question) => ({
		...question,
		options: question.options.toSorted((a, b) => Number(b.recommended === true) - Number(a.recommended === true)),
	}));
	return { ...card, questions };
}

/** Whether `answer` answers its question: something picked or written, one thing only where one is asked for. */
export function answersQuestion(
	{ options, several }: CardInput["questions"][number],
	{ picked, other }: CardAnswer["answers"][number],
): boolean {
	const count = picked.length + (other === undefined ? 0 : 1);
	return (
		count > 0 &&
		(several === true || count === 1) &&
		new Set(picked).size === picked.length &&
		picked.every((label) => options.some((option) => option.label === label)) &&
		(other === undefined || other.trim() !== "")
	);
}

/** The card's heading: its title, else its only question, else how many there are. */
export function headingOf({ title, questions }: CardInput): string {
	return title ?? (questions.length === 1 ? questions[0]!.question : `${questions.length} questions`);
}

/** Whether the heading is already the question: the only one of a card without a title. */
export function isHeading({ title, questions }: CardInput): boolean {
	return title === undefined && questions.length === 1;
}

/** An older card: 1 had no attachments, 2 one marked area a picture. */
function marksOf(old: unknown): unknown {
	if (Array.isArray(old)) return old.map(marksOf);
	if (typeof old !== "object" || old === null) return old;
	const { mark, ...rest } = old as Readonly<Record<string, unknown>>;
	const now = Object.fromEntries(Object.entries(rest).map(([name, value]) => [name, marksOf(value)]));
	return mark === undefined ? now : { ...now, marks: [{ kind: "area", ...(mark as object) }] };
}

/** The request a decision card is: the first answer or decline settles it. */
export const DecisionCard = decisionCardsPlugin.request("card", {
	// Pi keeps the version and shape it last took, and takes no card of another shape under the same version: raise it with
	// every change of `input` or `answer`, and read the older ones in `migrate` (`test/upgrade.test.ts` says when).
	version: 3,
	migrate: { input: (old) => marksOf(old) as CardInput, answer: (old) => old as CardAnswer },
	input: CardInput,
	answer: CardAnswer,
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: participant },
	// The longest Pi allows: an expired card leaves the Inbox with nothing decided.
	lasts: 90 * 86_400_000,
	title: messages.message("card"),
	describe: headingOf,
	waiting: "Waiting for your decision",
	// Its courier (`courier.ts`) brings the agent the answers: no bare status message from Pi.
	notice: false,
	validateAnswer: ({ questions }, { answers }) => {
		if (answers.length !== questions.length || !questions.every((asked, at) => answersQuestion(asked, answers[at]!)))
			throw invalid("args", "Every question needs a valid answer.", { message: messages.message("invalidAnswer") });
	},
});

/**
 * A settled card as the transcript keeps it: every question with its answer, in the card's order, readable without the
 * card itself. `recommended`: the picked options that were recommended. A declined or expired card has no questions.
 */
export const CardReply = obj({
	request: str<RequestId>(),
	status: oneOf("resolved", "declined", "expired"),
	title: str(),
	questions: arr(
		obj({
			question: str(),
			picked: arr(str()),
			recommended: arr(str()),
			other: opt(str()),
			note: opt(str()),
		}),
	),
});
export type CardReply = Static<typeof CardReply>;

/** A settled card in the conversation that asked: the person's message (`reply.tsx` draws it). */
export const CardReplyEntry = decisionCardsPlugin.entry<CardReply>("reply");

/** Each question of `input` with its answer. */
export function answeredQuestions(input: CardInput, answers: CardAnswer["answers"]): CardReply["questions"] {
	return input.questions.map(({ question, options }, at) => {
		const { picked = [], other, note } = answers[at] ?? {};
		const recommended = options.filter((option) => option.recommended && picked.includes(option.label));
		return {
			question,
			picked: [...picked],
			recommended: recommended.map(({ label }) => label),
			...(other === undefined ? {} : { other }),
			...(note === undefined ? {} : { note }),
		};
	});
}

/** The agents' tools, one switch each. */
export const CARD_SWITCHES = ["ask", "answers"] as const;

/** The decision card tools: seeded in Pi, switchable at every place. */
export const CardToolsKind = decisionCardsPlugin.thing("tools", toolSwitches(CARD_SWITCHES, "Decision cards"));
