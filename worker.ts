// The agents' decision card tools: `ask` sends a card, `answers` reads what was answered. For the main conversation only
// (`scope: "main"`): a subagent that needs a decision asks its main agent.

import {
	agentTool,
	arr,
	type Context,
	contribute,
	defineFacet,
	described,
	invalid,
	obj,
	opt,
	PersonId,
	type RequestId,
	SessionRequestReceipt,
	str,
} from "@earendil-works/pi-roam/v1";
import { chord, defineExtension, type ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	HarnessPlugins,
	switchedTools,
	switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import type { AskedAttachments } from "./attachments.ts";
import {
	type AskedCard,
	AskedFields,
	CARD_SWITCHES,
	type CardInput,
	CardToolsKind,
	cardProblem,
	recommendedFirst,
} from "./contract.ts";
import { Courier, raiseCard } from "./courier.ts";
import { CardAnswers, CardOutcome } from "./own.ts";
import { keptAttachments } from "./pictures.ts";
import { decisionCardsPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	contribute(host, decisionCardsPlugin.id("couriers"), (part) => {
		// Always installed, so waiting couriers resume where the tools aren't given any more.
		part.contribute(HarnessPlugins, [defineExtension({ name: decisionCardsPlugin.id("tasks"), tasks: [Courier] })]);
	});
	switchedTools(self, CardToolsKind, [askTool(), answersTool()]);
	switchesTools(self, CardToolsKind, {
		description:
			"Decision cards: how you ask people anything you need answered. Always ask here, never as questions in chat.",
		instructions:
			"Put questions that belong together on one card. Give each option its pros and cons, mark the one you " +
			"recommend, and give enough context to decide without reading the chat. The answers " +
			"arrive as the person's message, question by question. A recommendation is never an answer. Attach pictures " +
			"when people decide about something they can see: before-after for a change, variants for alternatives.",
		names: CARD_SWITCHES,
		seed: "Decision cards",
		scope: "main",
	});
});

function askTool() {
	return defineTool({
		name: agentTool(CardToolsKind.name, "ask"),
		description:
			"Sends people in this session a card with one or more questions. Returns at once with the `request`; " +
			"the answers come to this conversation as the person's message. Keep working on what the " +
			"answer can't change. With `waits: true`, end your turn right after this call. Declined means nothing was " +
			"decided. Withdraw a card you no longer need with pi__things__workspace__withdraw.",
		parameters: obj({
			...AskedFields,
			to: opt(described(arr(PersonId), "People in this session to ask. Omit to use the session's recipients.")),
		}),
		structuredOutputSchema: SessionRequestReceipt,
		scope: "main",
		execute: async ({ to, ...asked }, api, context) => {
			const problem = cardProblem(asked);
			if (problem !== undefined) throw invalid("args", problem);
			const card = recommendedFirst(await keptCard(asked, api.env, context));
			const { conversationId, callId } = api;
			const input = { card, call: callId, ...(to === undefined ? {} : { to }) };
			const background = { ownership: { kind: "conversation" }, conversationId, background: true } as const;
			const taskId = await api.commit((tx) => tx.createTask(Courier, input, background), context);
			return answered(await raiseCard(input, { conversationId, taskId }, context));
		},
	});
}

/** `asked` with its pictures kept. */
async function keptCard(
	{ attachments, questions, ...card }: AskedCard,
	env: ExecutionEnv | undefined,
	context: Context,
): Promise<CardInput> {
	const kept = async (asked: AskedAttachments | undefined) =>
		asked === undefined ? {} : { attachments: await keptAttachments(asked, env, context) };
	const own = await kept(attachments);
	const asked = [];
	for (const { attachments: each, ...question } of questions) asked.push({ ...question, ...(await kept(each)) });
	return { ...card, ...own, questions: asked };
}

function answersTool() {
	return defineTool({
		name: agentTool(CardToolsKind.name, "answers"),
		description:
			"Reads a decision card this session sent again; its answers already came as a message. Its status and, once " +
			"resolved, one answer per question in the card's order: the `picked` options' labels, the text written for Other (`other`) and a `note`.",
		parameters: obj({ request: described(str<RequestId>(), "The `request` that ask answered.") }),
		structuredOutputSchema: CardOutcome,
		replay: "safe",
		scope: "main",
		execute: async ({ request }, _api, context) =>
			answered(await chord(async (ctx) => (await ctx.get(CardAnswers, {})).read({ request }, ctx), context)),
	});
}
