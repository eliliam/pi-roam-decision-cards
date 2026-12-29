// What agents attach, on a real Pi: a picture is kept as it was, read only through its card and only by those who may read
// that, and gone with its session; a picture or table that can't be shown well refuses the card.

import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	owner as machineOwner,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { diffLines, picturesOf, viewAround } from "../attachments.ts";
import type { CardInput } from "../contract.ts";
import { CardPictures } from "../own.ts";
import { pictureFile } from "../picture-file.ts";
import { PictureStore } from "../picture-store.ts";
import { type Box, lineOf, placeLabels, targetOf } from "../place-labels.ts";
import { ask, pi, png, ROOT } from "./setup.ts";

let t: TestServer;
let p: Awaited<ReturnType<typeof pi>>;

before(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	p = await pi(t, await machineOwner(t, context));
});
after(() => t?.close(context));

const QUESTION = { question: "Which?", options: [{ label: "A" }, { label: "B" }] };
const read = (request: string, picture: string) =>
	p.as(async (ctx) => (await ctx.get(CardPictures, {})).read({ request: request as never, picture }, ctx));

it("keeps a picture as it was sent, for its card alone", async () => {
	const path = p.file("shot.png");
	const bytes = png(40, 20);
	await writeFile(path, bytes);
	const attachments = [
		{
			kind: "before-after",
			before: { path },
			after: { path, marks: [{ kind: "area", x: 1, y: 2, width: 3, height: 4 }] },
		},
	];
	const session = await p.session([
		ask({ questions: [{ ...QUESTION, attachments }] }),
		"Sent.",
		ask({ questions: [QUESTION] }),
		"Again.",
	]);
	await p.send(session);
	await p.says(session, "Sent.");
	await rm(path);
	const card = (await p.waiting())[0]!;
	const kept = (card.input as CardInput).questions[0]!.attachments![0]!;
	assert.ok(kept.kind === "before-after");
	assert.deepEqual([kept.after.width, kept.after.height, kept.after.name], [40, 20, "shot.png"]);
	assert.ok(!("path" in kept.after), "no path on the card");
	assert.deepEqual(Buffer.from((await read(card.request, kept.after.picture)).bytes), bytes);
	await p.send(session);
	await p.says(session, "Again.");
	const other = (await p.waiting()).find(({ request }) => request !== card.request)!;
	await assert.rejects(read(other.request, kept.after.picture), /not on this card/);
	for (const { request } of [card, other]) await p.decline(request);
	assert.equal((await read(card.request, kept.after.picture)).mime, "image/png", "a settled card keeps its pictures");
	const stranger = await person(t, { name: "Ada" }, context);
	const seen = (await t.client(stranger, context)).root(
		async (ctx) =>
			(await ctx.get(CardPictures, {})).read({ request: card.request, picture: kept.after.picture }, ctx),
		context,
	);
	await assert.rejects(seen, "someone who may not read the card");
	const stored = () =>
		t.host.root(
			async (ctx) => (await ctx.get(PictureStore, {})).read({ session, picture: kept.after.picture }, ctx),
			context,
		);
	assert.equal((await stored()).mime, "image/png");
	await t.host.root(
		async (ctx) => (await thingsStore(t.host, context)).removeWorkspace({ workspace: session as never }, ctx),
		context,
	);
	for (let tries = 0; tries < 50; tries++) {
		if (
			await stored().then(
				() => false,
				(error) => /no longer kept/.test(String(error)),
			)
		)
			return;
		await new Promise((done) => setTimeout(done, 100));
	}
	assert.fail("a session removed for good keeps no pictures");
});

it("refuses a card whose attachments can't be shown", async () => {
	await writeFile(p.file("notes.png"), "no picture");
	await writeFile(p.file("small.png"), png(10, 10));
	await writeFile(p.file("large.png"), Buffer.concat([png(10, 10), Buffer.alloc(5_000_000)]));
	const pictures = (path: string, ...marks: object[]) => ({
		kind: "pictures",
		pictures: [{ path: p.file(path), caption: "C", ...(marks.length ? { marks } : {}) }],
	});
	const one = (attachment: object) => ask({ questions: [QUESTION], attachments: [attachment] });
	const session = await p.session([
		one(pictures("gone.png")),
		one(pictures("notes.png")),
		one(pictures("large.png")),
		one(pictures("small.png", { kind: "area", x: 5, y: 5, width: 6, height: 1 })),
		one(pictures("small.png", { kind: "arrow", from: { x: 1, y: 1 }, to: { x: 1, y: 11 } })),
		one({
			kind: "table",
			columns: ["", "A"],
			rows: [
				["R", "1"],
				["S", "1", "2"],
			],
		}),
		"Refused.",
	]);
	await p.send(session);
	const said = await p.says(session, "Refused.");
	assert.deepEqual(await p.waiting(), []);
	for (const text of ["can't be read", "not a PNG", "larger than 5 MB", "10 x 10 pixels", "has 2 columns"])
		assert.ok(said.includes(text), text);
});

it("keeps a picture near the size limit", async () => {
	const path = p.file("near.png");
	await writeFile(path, Buffer.concat([png(10, 10), Buffer.alloc(4_900_000)]));
	const attachments = [{ kind: "pictures", pictures: [{ path, caption: "C" }] }];
	const session = await p.session([ask({ questions: [QUESTION], attachments }), "Sent."]);
	await p.send(session);
	await p.says(session, "Sent.");
	const { request, input } = (await p.waiting())[0]!;
	const kept = await read(request, picturesOf((input as CardInput).attachments)[0]!.picture);
	assert.ok(kept.bytes.length > 4_900_000);
	await p.decline(request);
});

it("reads a picture's type and size from its bytes", () => {
	const bytes = (hex: string) => new Uint8Array(Buffer.from(hex.replaceAll(" ", ""), "hex"));
	assert.deepEqual(pictureFile(png(7, 9)), { mime: "image/png", width: 7, height: 9 });
	assert.deepEqual(pictureFile(bytes("474946383961 0300 0500")), { mime: "image/gif", width: 3, height: 5 });
	assert.deepEqual(pictureFile(bytes("ffd8 ffe0 0004 0000 ffc0 0011 08 0005 0003")), {
		mime: "image/jpeg",
		width: 3,
		height: 5,
	});
	assert.equal(pictureFile(bytes("ffd8 ffe0")), undefined);
	assert.equal(pictureFile(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>")), undefined);
});

it("reads plain and unified diffs", () => {
	assert.deepEqual(diffLines("-old\n+new\n same"), [
		{ sign: "-", text: "old" },
		{ sign: "+", text: "new" },
		{ sign: " ", text: "same" },
	]);
	const unified = diffLines(
		"diff --git a/x b/x\nindex 1..2 100644\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n--- a comment\n+b\n",
	);
	assert.deepEqual(
		unified.map(({ sign }) => sign),
		["@", "-", "+"],
	);
	assert.equal(diffLines("--- a comment\n+b")[0]!.sign, "-");
});

it("shows a marked area large enough to read, whatever the picture's shape", () => {
	const row = { x: 30, y: 400, width: 330, height: 60 };
	const small = { x: 338, y: 98, width: 330, height: 80 };
	const view = (width: number, height: number, ...marks: Parameters<typeof viewAround>[1]) =>
		Object.values(viewAround({ width, height }, marks)).map(Math.round);
	assert.deepEqual(view(1280, 900), [0, 0, 1280, 900], "no mark, the whole picture");
	assert.deepEqual(view(1280, 900, small), [183, 0, 640, 450]);
	assert.deepEqual(view(390, 844, row), [0, 284, 390, 293], "a phone's screenshot");
	assert.deepEqual(view(390, 2100, row), [0, 284, 390, 293], "a long page on a phone");
	assert.deepEqual(view(1280, 5000, small), [183, 0, 640, 480], "a long page");
	assert.deepEqual(view(1280, 900, { x: 1270, y: 890, width: 10, height: 10 }), [640, 450, 640, 450], "a corner");
	assert.deepEqual(view(1280, 900, { x: 320, y: 60, width: 640, height: 780 }), [240, 0, 800, 900], "a large area");
	const [x, , width] = view(1280, 900, { ...small, x: 0 }, { ...small, x: 700 });
	assert.ok(x === 0 && width! >= 1030, "both marks in sight");
});

it("puts each label beside its mark, in sight and clear of the others", () => {
	const view = { x: 0, y: 0, width: 330, height: 230 };
	const marked = [
		{ x: 20, y: 30, width: 90, height: 12 },
		{ x: 30, y: 110, width: 220, height: 40 },
	];
	const labels = [
		{ width: 140, height: 34, at: marked[0]! },
		{ width: 110, height: 18, at: marked[1]! },
		{ width: 120, height: 18, at: { x: 290, y: 60, width: 0, height: 0 }, over: true },
	];
	const boxes = placeLabels(labels, view, marked).map((place, at) => ({ ...labels[at]!, ...place }));
	const apart = (a: Box, b: Box) =>
		a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
	for (const [at, box] of boxes.entries()) {
		assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 330 && box.y + box.height <= 230, "in sight");
		for (const other of [...marked, ...boxes.slice(0, at)]) assert.ok(apart(box, other), "clear");
	}
});

it("leaves an arrow's line uncovered", () => {
	const view = { x: 0, y: 0, width: 600, height: 400 };
	const point = (x: number, y: number) => ({ x, y, width: 0, height: 0 });
	for (const [start, to] of [
		[point(590, 200), { x: 480, y: 60 }],
		[point(20, 380), { x: 300, y: 370 }],
		[point(300, 20), { x: 310, y: 300 }],
	] as const) {
		const line = lineOf(start, to);
		const area = { x: 200, y: 150, width: 150, height: 20 };
		const labels = [
			{ width: 130, height: 24, at: area },
			{ width: 120, height: 24, at: start, from: to },
		];
		for (const [at, place] of placeLabels(labels, view, [area], line).entries()) {
			const { width, height } = labels[at]!;
			const covered = line.filter(
				({ x, y }) => x > place.x && x < place.x + width && y > place.y && y < place.y + height,
			);
			assert.equal(covered.length, 0);
		}
	}
});

it("keeps labels off what an arrow points at", () => {
	// A title with room after it, where a close button is that another mark points at.
	const title = { x: 14, y: 10, width: 170, height: 20 };
	const close = { x: 200, y: 12, width: 30, height: 14 };
	const [from, to] = [
		{ x: 190, y: 74, width: 0, height: 0 },
		{ x: 212, y: 28 },
	];
	const labels = [
		{ width: 32, height: 18, at: title },
		{ width: 58, height: 18, at: from, from: to },
	];
	for (const [at, { x, y }] of placeLabels(
		labels,
		{ x: 0, y: 0, width: 240, height: 500 },
		[title, targetOf(from, to)],
		lineOf(from, to),
	).entries()) {
		const { width, height } = labels[at]!;
		assert.ok(
			x + width <= close.x || x >= close.x + close.width || y >= close.y + close.height || y + height <= close.y,
		);
	}
});
