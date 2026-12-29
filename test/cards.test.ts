// The agents' tools on a real Pi: a card is answered or declined and the agent that sent it reads the answers; cards that
// can't be answered well are refused; other sessions and subagents get nothing.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { recommendedFirst } from "../contract.ts";
import { ask, pi, ROOT, script } from "./setup.ts";

let t: TestServer;
let p: Awaited<ReturnType<typeof pi>>;

before(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	p = await pi(t, await machineOwner(t, context));
});
after(() => t?.close(context));

const options = (count: number) => Array.from({ length: count }, (_, at) => ({ label: `Option ${at + 1}` }));
const CARD = {
	title: "Clean-up",
	questions: [
		{ question: "Which part?", options: options(10) },
		{ question: "Which checks?", several: true, options: options(3) },
	],
};
/** Reads the newest settled card of the session, as an agent does after the status message. */
const READ = script(`
	const { rows } = await tools.pi__things__workspace__requests({ closed: true });
	return await tools.decision_cards__tools__answers({ request: rows[0].request });`);

it("takes 10 options, and gives the agent the picks, Other and the note", async () => {
	const session = await p.session([ask(CARD), "Sent.", READ, "Read."]);
	await p.send(session);
	await p.says(session, "Sent.");
	const [row] = await p.waiting();
	assert.equal(row!.expiresAt - row!.raisedAt, 90 * 86_400_000, "in the Inbox for 90 days");
	const other = { picked: ["Option 1", "Option 3"], other: "My own check", note: "Soon" };
	await assert.rejects(p.answer(row!.request, { answers: [{ picked: ["Option 1"] }] }), "one answer missing");
	await assert.rejects(
		p.answer(row!.request, { answers: [{ picked: ["Option 1", "Option 2"] }, other] }),
		"two of one",
	);
	await assert.rejects(p.answer(row!.request, { answers: [{ picked: ["Else"] }, other] }), "not offered");
	await p.answer(row!.request, { answers: [{ picked: ["Option 10"] }, other] });
	const said = await p.says(session, "Read.");
	for (const text of ["Picked: Option 10", "Own answer: My own check", "Note: Soon", "resolved"])
		assert.ok(said.includes(text), text);
	assert.equal(await p.replies(session), 1);
	assert.ok(!said.includes("pi.things.request-status"), "no bare status message beside it");
});

it("tells the agent a declined card decided nothing", async () => {
	const session = await p.session([ask(CARD), "Sent.", READ, "Read."]);
	await p.send(session);
	await p.says(session, "Sent.");
	await p.decline((await p.waiting())[0]!.request);
	const said = await p.says(session, "Read.");
	assert.ok(said.includes("declined"));
	assert.ok(!said.includes("picked"));
});

it("refuses 11 options, an option twice, its own Other, two recommendations for one answer, and a question twice", async () => {
	const one = (list: readonly object[]) => ask({ questions: [{ question: "Which?", options: list }] });
	const session = await p.session([
		one(options(11)),
		one([{ label: "A" }, { label: "a" }]),
		one([{ label: "A" }, { label: "Other" }]),
		one([
			{ label: "A", recommended: true },
			{ label: "B", recommended: true },
		]),
		ask({
			questions: [
				{ question: "Which?", options: options(1) },
				{ question: "which? ", options: options(2) },
			],
		}),
		"Refused.",
	]);
	await p.send(session);
	const said = await p.says(session, "Refused.");
	assert.deepEqual(await p.waiting(), []);
	for (const text of [
		"at most 10 items",
		"same option twice",
		"the card adds it",
		"at most one option",
		"same question twice",
	])
		assert.ok(said.includes(text), text);
});

it("lists the recommended options first", () => {
	const labels = (recommended: readonly string[]) =>
		recommendedFirst({
			questions: [
				{
					question: "?",
					options: ["A", "B", "C", "D"].map((label) => ({ label, recommended: recommended.includes(label) })),
				},
			],
		}).questions[0]!.options.map(({ label }) => label);
	assert.deepEqual(labels(["C"]), ["C", "A", "B", "D"]);
	assert.deepEqual(labels(["B", "D"]), ["B", "D", "A", "C"]);
	assert.deepEqual(labels([]), ["A", "B", "C", "D"]);
});

it("refuses to read another session's card", async () => {
	const asking = await p.session([ask(CARD), "Sent."]);
	await p.send(asking);
	await p.says(asking, "Sent.");
	const { request } = (await p.waiting())[0]!;
	const read = `return await tools.decision_cards__tools__answers({ request: "${request}" });`;
	const session = await p.session([script(read), "Tried."]);
	await p.send(session);
	const said = await p.says(session, "Tried.");
	assert.ok(!said.includes('\\"status\\":\\"open'), said);
	await p.decline(request);
});

it("gives a subagent no cards", async () => {
	// The scripted model answers each conversation from its own place in the list: both agents run the second script.
	const spawn = 'return await tools.pi__subagents__tools__spawn({ name: "helper", task: "Ask.", once: true });';
	const session = await p.session([script(spawn), ask(CARD), "Tried."]);
	await p.send(session);
	const main = await p.says(session, "decision_cards__tools__ask");
	const helper = /"subject":\{"conversation":"(\d+)"/.exec(main)![1]!;
	const said = await p.says(session, "Tried.", helper);
	assert.ok(said.includes("Clean-up"), "the subagent tried");
	assert.ok(said.includes('"status":"error"') || said.includes('"isError":true'), said);
	await p.says(session, '"kind":"pi.things.request"');
	const waiting = await p.waiting();
	assert.equal(waiting.length, 1, "the main agent's card alone");
	await p.decline(waiting[0]!.request);
});

const ANSWERS = { answers: [{ picked: ["Option 1"] }, { picked: ["Option 2"] }] };
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

it("brings the answers once after a Stop, and after a restart", async () => {
	const stopped = await p.session([ask(CARD), script("await new Promise(() => {});"), "Heard."]);
	await p.send(stopped);
	await p.says(stopped, '"kind":"pi.things.request"');
	await p.stop(stopped);
	await p.answer((await p.waiting())[0]!.request, ANSWERS);
	await p.says(stopped, "Picked: Option 2");

	const restarted = await p.session([ask(CARD), "Sent.", "Heard."]);
	await p.send(restarted);
	await p.says(restarted, "Sent.");
	t = await t.restart(context);
	p = await pi(t, await machineOwner(t, context));
	await p.answer((await p.waiting())[0]!.request, ANSWERS);
	await p.says(restarted, "Heard.");
	t = await t.restart(context);
	p = await pi(t, await machineOwner(t, context));
	await p.says(restarted, "Heard.");
	await pause(1500);
	assert.equal(await p.replies(restarted), 1);
	assert.equal(await p.replies(stopped), 1);
});

it("says nothing when the agent withdraws its card", async () => {
	const withdraw = script(`
		const { rows } = await tools.pi__things__workspace__requests({});
		return await tools.pi__things__workspace__withdraw({ request: rows[0].request });`);
	const session = await p.session([ask(CARD), withdraw, "Withdrawn."]);
	await p.send(session);
	await p.says(session, "Withdrawn.");
	await pause(1500);
	assert.equal(await p.replies(session), 0);
});
