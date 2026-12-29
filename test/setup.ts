// A real Pi with this plugin and a scripted model, for the tests: a session whose agent runs scripts, and its texts.

import { rmSync } from "node:fs";
import { cp, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	Request,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	type PagePerson,
	type TestServer,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import type { CardAnswer } from "../contract.ts";

const SOURCE = fileURLToPath(new URL("../", import.meta.url));

/**
 * A copy of this plugin without its `node_modules`: a test server refuses Pi Roam's published files
 * (`/v1/harness`) when Pi Roam lies inside the plugin's folder. A Pi's own install lies elsewhere.
 */
export const ROOT = await mkdtemp(join(tmpdir(), "decision-cards-plugin-"));
await cp(SOURCE, ROOT, { recursive: true, filter: (path) => !/\/(node_modules|\.git|test)(\/|$)/.test(path) });
process.on("exit", () => rmSync(ROOT, { recursive: true, force: true }));

/** The model's answer that runs `code` as a script. */
export const script = (code: string) => callAnswer("codemode", { code });

/** The script that sends `card`. */
export const ask = (card: unknown) => script(`return await tools.decision_cards__tools__ask(${JSON.stringify(card)});`);

/** A PNG of one color. */
export function png(width: number, height: number, color: readonly [number, number, number] = [90, 140, 200]): Buffer {
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type), data]);
		const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
		length.writeUInt32BE(data.length);
		sum.writeUInt32BE(crc32(body));
		return Buffer.concat([length, body, sum]);
	};
	const head = Buffer.alloc(13);
	head.writeUInt32BE(width, 0);
	head.writeUInt32BE(height, 4);
	head.set([8, 2, 0, 0, 0], 8);
	const row = Buffer.from([0, ...Array.from({ length: width }, () => color).flat()]);
	const rows = Buffer.concat(Array.from({ length: height }, () => row));
	return Buffer.concat([
		Buffer.from("89504e470d0a1a0a", "hex"),
		chunk("IHDR", head),
		chunk("IDAT", deflateSync(rows)),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

/** A Pi's helpers for `owner`, with one project to make sessions in. */
export async function pi(t: TestServer, owner: PagePerson) {
	const by = { kind: "person", person: owner.person } as const;
	const folder = ids.folder(await mkdtemp(join(tmpdir(), "decision-cards-")));
	process.on("exit", () => rmSync(folder, { recursive: true, force: true }));
	const [root, home] = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const top = await things.pi({}, ctx);
		const made = await makeWorkspace(things, Project, { workspace: top, name: "Bob", input: { folder }, by }, ctx);
		return [top, made.workspace] as const;
	}, context);

	const as = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
		(await t.client(owner, context)).root(fn, context);

	const feedOf = async (session: SessionId, ctx: Ctx<PiRoamPrincipal>) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
		return ctx.get(AgentConversation, { session, conversation: main });
	};

	return {
		as,
		/** File `name` in the project's folder. */
		file: (name: string) => join(folder, name),
		path: (session: SessionId): readonly WorkspaceId[] => [root, home, session],
		/** A session whose model gives the `answers` in turn. */
		session: async (answers: readonly string[], name = "Clean-up plan"): Promise<SessionId> => {
			const provider = await testModelProvider(t, { workspace: home, by: owner, script: answers }, context);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			return t.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const input = { model };
				const made = await makeWorkspace(things, SessionWorkspace, { workspace: home, name, input, by }, ctx);
				return sessionOf(made.workspace);
			}, context);
		},
		send: (session: SessionId, text = "Go.") =>
			as(async (ctx) => {
				const feed = await feedOf(session, ctx);
				await withTicks(feed, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
			}),
		/** Waits until `session`'s main conversation (or its `conversation`), as JSON, holds `text`; that JSON. */
		says: (session: SessionId, text: string, conversation?: string): Promise<string> =>
			as(async (ctx) => {
				const feed =
					conversation === undefined
						? await feedOf(session, ctx)
						: await ctx.get(AgentConversation, { session, conversation: conversation as never });
				const read = withTicks(feed, "read")!;
				const has = (view: unknown) => JSON.stringify((view as ConversationView | null)?.entries ?? []);
				return has(await until(read.view, (view) => has(view).includes(text), within(text, ctx)));
			}),
		/** How many messages with a card's answers `session`'s conversation holds. */
		replies: (session: SessionId): Promise<number> =>
			as(async (ctx) => {
				const read = withTicks(await feedOf(session, ctx), "read")!;
				const view = await until(read.view, (now) => now !== null, within("the conversation", ctx));
				return (view as ConversationView).entries.filter(({ kind }) => kind === "decision-cards.reply").length;
			}),
		/** The owner's Stop. */
		stop: (session: SessionId) => as(async (ctx) => withTicks(await feedOf(session, ctx), "stop")!.abort(ctx)),
		/** The cards the owner may answer now. */
		waiting: () =>
			as(async (ctx) => (await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx)).rows),
		answer: (request: string, answer: CardAnswer) =>
			as(async (ctx) => (await ctx.get(Request, { request: request as never })).answer!({ answer }, ctx)),
		decline: (request: string) =>
			as(async (ctx) => (await ctx.get(Request, { request: request as never })).decline!({}, ctx)),
	};
}
