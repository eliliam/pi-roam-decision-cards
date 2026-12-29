// A card's courier: the background task that brings its answers to the conversation that asked. Pi's own notice says only
// that a plugin's request settled, so the card has none (`notice: false`) and the courier writes the message: as the
// person who answered, with every question and answer, for the agent to read and the transcript to draw (`reply.tsx`).
//
// It is Durable's: it resumes after a restart, a Stop doesn't end it (`background`), and the message is admitted in the
// commit that ends it, so it comes once. A phase that throws ends a task for good, so a lost connection is waited out
// here, and answers whose person can't be read any more are still delivered, as the plugin's message.

import { setTimeout as delay } from "node:timers/promises";
import { type Context, checkValue, isChordError, type PersonId, type RequestId } from "@earendil-works/pi-roam/v1";
import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import {
	chord,
	defineTask,
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import {
	answeredQuestions,
	CardAnswer,
	type CardInput,
	type CardReply,
	CardReplyEntry,
	DecisionCard,
	headingOf,
} from "./contract.ts";
import { CardAnswers } from "./own.ts";
import { decisionCardsPlugin } from "./plugin.ts";

/** The card it carries, whom it asks, and the tool call that sent it. */
export type CourierInput = { card: CardInput; to?: PersonId[]; call: string };

type CourierState = { phase: "raise" } | { phase: "deliver"; request: RequestId };

const DONE = { status: "terminal", outcome: { status: "completed", result: null } } as const;

export const Courier = defineTask<CourierInput, CourierState, null>({
	name: decisionCardsPlugin.id("courier"),
	version: 1,
	initial: () => ({ phase: "raise" }),
	phases: {
		// The tool raises the same request for its receipt: one invocation, so one card, whichever comes first.
		raise: async (task, runtime, context) => {
			const sent = await patiently(() => raiseCard(task.input, runtime, context), context);
			if (sent === undefined) return runtime.commit(() => DONE, context);
			const { request } = sent;
			return runtime.commit(
				() => ({
					status: "sleeping",
					signals: [RequestSettled.key(request)],
					checkpoint: { phase: "deliver", request },
				}),
				context,
			);
		},
		deliver: async (task, runtime, context) => {
			const { request } = task.state.checkpoint;
			const settled = await runtime.readSignal(RequestSettled, request, context);
			if (settled?.kind !== "value") throw new Error("decision cards: a courier woke without its settlement");
			const message = await messageOf(request, task.input.card, settled.value, context);
			const conversation = await runtime.conversation(runtime.conversationId, context);
			return runtime.commit(async (tx) => {
				if (message !== undefined && conversation !== undefined) await conversation.admit(tx, message);
				return DONE;
			}, context);
		},
	},
	abort: (_task, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

/** Sends the card as its courier's, the task its settlement then wakes. */
export function raiseCard(
	{ card, to, call }: CourierInput,
	{ conversationId, taskId }: Pick<Parameters<typeof withRequestInvocation>[0], "conversationId" | "taskId">,
	context: Context,
) {
	return raiseAsAgents(
		DecisionCard,
		{ input: card, why: card.decides ?? "", ...(to === undefined ? {} : { to }) },
		withRequestInvocation({ conversationId, taskId, callId: call }, context),
	);
}

/** The message a settled card is; none for one its agent withdrew. */
async function messageOf(
	request: RequestId,
	card: CardInput,
	{ status, result }: RequestSettledValue,
	context: Context,
) {
	if (status === "closed") return undefined;
	const answers = checkValue(CardAnswer, result) === undefined ? (result as CardAnswer).answers : [];
	const reply: CardReply = {
		request,
		status,
		title: headingOf(card),
		questions: status === "resolved" ? answeredQuestions(card, answers) : [],
	};
	const read = () => chord(async (ctx) => (await ctx.get(CardAnswers, {})).read({ request }, ctx), context);
	const by = (await patiently(read, context))?.by;
	const author =
		by === undefined
			? ({ kind: "plugin", plugin: decisionCardsPlugin.name, name: "Decision cards" } as const)
			: ({ kind: "person", ...by } as const);
	return {
		...inputDraft(author, replyText(reply), [], { kind: CardReplyEntry.kind, data: reply }),
		whenBusy: "steer" as const,
		requestId: `decision-card:${request}`,
	};
}

const STATUS_WORDS = {
	resolved: "answered",
	declined: "declined: nothing was decided",
	expired: "expired without an answer: nothing was decided",
} as const;

/** What the agent reads: the card's questions, each with its answer. */
export function replyText({ request, status, title, questions }: CardReply): string {
	const lines = questions.flatMap(({ question, picked, other, note }, at) => [
		`${at + 1}. ${escaped(question)}`,
		...picked.map((label) => `   Picked: ${escaped(label)}`),
		...(other === undefined ? [] : [`   Own answer: ${escaped(other)}`]),
		...(note === undefined ? [] : [`   Note: ${escaped(note)}`]),
	]);
	return [
		`<decision-card request="${escaped(request)}" title="${escaped(title)}" status="${STATUS_WORDS[status]}">`,
		...lines,
		"</decision-card>",
	].join("\n");
}

/** `text` as words only: it can't end the element it stands in. */
function escaped(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

const REFUSALS = ["invalid", "forbidden", "gone"] as const;

/** `run`'s answer, tried again while the server can't be reached; `undefined` once it refuses. */
async function patiently<T>(run: () => Promise<T>, context: Context): Promise<T | undefined> {
	for (let wait = 1_000; ; wait = Math.min(2 * wait, 60_000)) {
		try {
			return await run();
		} catch (error) {
			context.abortSignal?.throwIfAborted();
			if (REFUSALS.some((code) => isChordError(error, code))) return undefined;
			await delay(wait, undefined, context.abortSignal === undefined ? {} : { signal: context.abortSignal });
		}
	}
}
