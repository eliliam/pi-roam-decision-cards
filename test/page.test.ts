// The card in a real browser: nothing is preselected, Send waits for every answer, an unfinished card survives a reload,
// and what is sent is what was picked.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
} from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	targetPath,
} from "@earendil-works/pi-roam/v1/testing";
import { picturesOf } from "../attachments.ts";
import type { CardInput } from "../contract.ts";
import { PictureStore } from "../picture-store.ts";
import { ask, pi, png, ROOT } from "./setup.ts";

const CARD = {
	title: "Clean-up",
	questions: [
		{ question: "Which part?", options: [{ label: "A", recommended: true }, { label: "B" }] },
		{ question: "Which checks?", several: true, options: [{ label: "One" }, { label: "Two" }] },
	],
};
const SEND = "[data-decision-send]";
type Pictures = Reference<typeof PictureStore>;

/** Waits until the card is there and hasn't moved for half a second: a page scrolls as it opens, and a click could miss. */
const still = (selector: string) => `new Promise((done) => {
	let last, since;
	const look = () => {
		const top = document.querySelector("${selector}")?.getBoundingClientRect().top;
		if (top === undefined || top !== last) [last, since] = [top, performance.now()];
		if (top !== undefined && performance.now() - since > 500) done(true);
		else requestAnimationFrame(look);
	};
	look();
})`;
const STILL = still(SEND);
const STILL_REPLY = still("[data-decision-reply]");
/** Clicks the option or button whose text starts with `text`, in question `at`. */
const click = (at: number, text: string) =>
	`[...document.querySelectorAll("[data-decision-question]")[${at}].querySelectorAll("label, button")].find((e) => e.textContent.startsWith(${JSON.stringify(text)})).click()`;

it("keeps an unfinished card over a reload and sends what was picked", { skip: BROWSER_SKIP }, async () => {
	const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
	try {
		const { browser } = page;
		const p = await pi(page.server, page.as);
		const session = await p.session([ask(CARD), "Sent.", "Thanks."]);
		await p.send(session);
		await p.says(session, "Sent.");
		const path = targetPath(p.path(session), { kind: "workspace", workspace: session });
		const sendable = `!document.querySelector("${SEND}").disabled && document.querySelector("${SEND}").ariaDisabled !== "true"`;
		await page.open(path);
		await browser.evaluate(STILL);
		assert.equal(
			await browser.evaluate('document.querySelectorAll("section [data-checked]").length'),
			0,
			"preselected",
		);
		await browser.evaluate(click(0, "A"));
		await browser.evaluate(click(1, "Two"));
		await browser.wait(sendable);
		// A mouse click on Other goes on to its field: typing needs no second click.
		await browser.click("[data-decision-question]:has([role=checkbox]) [data-decision-other]");
		await browser.wait(`!(${sendable})`);
		await browser.wait('document.activeElement?.ariaLabel === "Your answer"');
		await browser.call("Input.insertText", { text: "Mine" });
		// Shift+Enter adds a line, Enter ends the typing.
		const enter = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" };
		await browser.call("Input.dispatchKeyEvent", { type: "keyDown", modifiers: 8, ...enter });
		await browser.call("Input.insertText", { text: "Two lines" });
		await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...enter });
		await browser.wait('document.activeElement?.ariaLabel !== "Your answer"');
		await browser.wait(sendable);
		// Unticked and ticked again, Other still has its text.
		await browser.evaluate(click(1, "Other"));
		await browser.wait("!document.querySelector('[data-decision-question] textarea')");
		await browser.evaluate(click(1, "Other"));
		await browser.wait("document.querySelector('[data-decision-question] textarea')?.value === 'Mine\\nTwo lines'");
		await page.open(path);
		await browser.evaluate(STILL);
		await browser.wait(sendable);
		await browser.click(SEND);
		// Send is gone: the focus goes on to what took its place.
		await browser.wait("document.activeElement?.matches('[data-decision-view]')");
		await browser.wait('document.querySelector("[data-decision-reply]")?.textContent.includes("Two lines")');
		// The answers are in the message alone.
		await browser.wait(
			'((text) => text?.includes("View decision") && !text.includes("Two lines"))(document.querySelector("[data-decision-card]")?.textContent)',
		);
		// The message opens the whole card.
		await browser.evaluate(STILL_REPLY);
		await browser.click("[data-decision-reply] [data-decision-view]");
		await browser.wait('document.querySelector("[data-decision-whole]")?.textContent.includes("Which part?")');
		await browser.wait('document.querySelector("[data-decision-whole]").textContent.startsWith("✓Answered")');
		assert.deepEqual(await p.waiting(), []);
		assert.equal(
			await browser.evaluate("Object.keys(localStorage).filter((k) => k.includes('decision-cards')).length"),
			0,
		);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

it("stays still while other cards come and go, and keeps Other's text", { skip: BROWSER_SKIP }, async () => {
	const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
	try {
		const { browser } = page;
		const p = await pi(page.server, page.as);
		const card = { questions: [{ question: "Start tonight?", options: [{ label: "Yes" }, { label: "No" }] }] };
		const session = await p.session([ask(card), "Sent.", "Thanks."]);
		await p.send(session);
		await p.says(session, "Sent.");
		await page.open(targetPath(p.path(session), { kind: "workspace", workspace: session }));
		await browser.evaluate(STILL);
		await browser.click("[data-decision-other]");
		await browser.wait('document.activeElement?.ariaLabel === "Your answer"');
		await browser.call("Input.insertText", { text: "Later" });
		await browser.evaluate(click(0, "Yes"));
		await browser.wait("!document.querySelector('[data-decision-question] textarea')");
		await browser.evaluate(click(0, "Other"));
		await browser.wait("document.querySelector('[data-decision-question] textarea')?.value === 'Later'");
		// The heading is the question: the card must not repeat it, however briefly.
		await browser.evaluate(`(() => {
			globalThis.repeated = 0;
			const look = () => {
				for (const p of document.querySelectorAll("[data-decision-question] p"))
					if (p.textContent === "Start tonight?") globalThis.repeated++;
			};
			new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true });
		})()`);
		const other = await p.session([ask(card), "Sent.", "Thanks."]);
		await p.send(other);
		await p.says(other, "Sent.");
		const inbox = (count: string) => `document.querySelector("[aria-label^=Inbox]")?.ariaLabel.includes("${count}")`;
		await browser.wait(inbox("2 requests"));
		const second = (await p.waiting())[0]!.request;
		await p.decline(second);
		await browser.wait(inbox("1 request "));
		await browser.click(SEND);
		await browser.wait('document.querySelector("[data-decision-reply]")?.textContent.includes("Later")');
		assert.equal(await browser.evaluate("globalThis.repeated"), 0);
		// The open card stays while other cards come and go and while the connection drops, from the message and the card.
		const whole = 'document.querySelector("[data-decision-whole]") !== null';
		await browser.evaluate(`(() => {
			const { send } = WebSocket.prototype;
			WebSocket.prototype.send = function (data) {
				globalThis.socket = this;
				return send.call(this, data);
			};
			globalThis.timesGone = 0;
			// The answered card keeps its ground, though Pi takes its answers away to read them again.
			globalThis.bare = 0;
			new MutationObserver(() => {
				const card = document.querySelector("[data-reveal-border]");
				if (!card) return;
				const { backgroundColor, borderTopColor } = getComputedStyle(card);
				const strong = Object.assign(document.createElement("i"), { style: "color: var(--semantic-color-border-primary)" });
				document.head.append(strong);
				if (backgroundColor === "rgba(0, 0, 0, 0)" || borderTopColor !== getComputedStyle(strong).color) globalThis.bare++;
				strong.remove();
			}).observe(document.body, { childList: true, subtree: true });
			new MutationObserver(() => {
				if (globalThis.looking && !(${whole})) globalThis.timesGone++;
			}).observe(document.body, { childList: true, subtree: true });
		})()`);
		for (const from of ["[data-decision-reply] [data-decision-view]", "[data-decision-view]"]) {
			await browser.evaluate(still(from));
			await browser.click(from);
			await browser.wait(whole);
			await browser.evaluate("globalThis.looking = true");
			const again = await p.session([ask(card), "Sent.", "Thanks."]);
			await p.send(again);
			await p.says(again, "Sent.");
			await p.decline((await p.waiting())[0]!.request);
			await browser.wait(`!(${inbox("request")})`);
			assert.equal(await browser.evaluate("globalThis.bare"), 0, "the card keeps its ground and outline");
			await browser.wait("globalThis.socket !== undefined");
			await browser.evaluate("globalThis.socket.close()");
			await new Promise((done) => setTimeout(done, 4000));
			assert.equal(await browser.evaluate(`${whole} && globalThis.timesGone === 0`), true, from);
			assert.equal(await browser.evaluate("globalThis.bare"), 0, "the card keeps its ground without a connection");
			await browser.evaluate("globalThis.looking = false; globalThis.bare = 0");
			await browser.escape();
			await browser.wait(`!(${whole})`);
		}
		// A declined card has no form at all.
		await page.open(targetPath(p.path(other), { kind: "workspace", workspace: other }));
		await browser.wait('document.querySelector("[data-decision-reply=declined]")');
		await browser.wait(
			'getComputedStyle(document.querySelector("[data-reveal-border]")).backgroundColor !== "rgba(0, 0, 0, 0)"',
		);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

it("adds a line on Enter where fingers type", { skip: BROWSER_SKIP }, async () => {
	const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: PHONE }, context);
	try {
		const { browser } = page;
		const p = await pi(page.server, page.as);
		const session = await p.session([
			ask({ questions: [{ question: "Start?", options: [{ label: "Yes" }] }] }),
			"Sent.",
		]);
		await p.send(session);
		await p.says(session, "Sent.");
		await page.open(targetPath(p.path(session), { kind: "workspace", workspace: session }));
		await browser.evaluate(STILL);
		await browser.evaluate(click(0, "Add a note"));
		await browser.wait('document.activeElement?.matches("[data-decision-question] textarea")');
		await browser.call("Input.insertText", { text: "One" });
		await browser.enter();
		await browser.call("Input.insertText", { text: "Two" });
		await browser.wait('document.activeElement?.value === "One\\nTwo"');
	} finally {
		await page.close(context);
	}
});

it(
	"switches before and after, steps through pictures, and shows them full screen",
	{ skip: BROWSER_SKIP },
	async () => {
		const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
		try {
			const { browser } = page;
			const p = await pi(page.server, page.as);
			const [before, after] = [p.file("before.png"), p.file("after.png")];
			await writeFile(before, png(300, 200, [200, 60, 60]));
			await writeFile(after, png(300, 200, [60, 160, 90]));
			const attachments = [
				{
					kind: "before-after",
					before: { path: before },
					after: { path: after, marks: [{ kind: "area", x: 0, y: 0, width: 30, height: 20, text: "Here" }] },
				},
				{
					kind: "pictures",
					pictures: [before, after].map((path, at) => ({
						path,
						caption: at === 0 ? "Picture 1" : "Picture 2, longer than the first",
					})),
				},
			];
			const session = await p.session([
				ask({ title: "Look", attachments, questions: CARD.questions }),
				"Sent.",
				"Thanks.",
			]);
			await p.send(session);
			await p.says(session, "Sent.");
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `globalThis.sockets = []; globalThis.WebSocket = class extends WebSocket {
					constructor(...args) { super(...args); globalThis.sockets.push(this); }
				};`,
			});
			await page.open(targetPath(p.path(session), { kind: "workspace", workspace: session }));
			await browser.evaluate(STILL);
			await browser.wait('document.querySelectorAll("[data-decision-picture] img").length === 4');
			const seen = `[...document.querySelectorAll('[data-decision-attachment="before-after"] [data-decision-picture]')]
			.filter((e) => e.checkVisibility({ visibilityProperty: true })).map((e) => e.ariaLabel).join()`;
			assert.equal(await browser.evaluate(seen), "Show full screen: After, with marks: Here");
			// The switch is in the picture's bottom right corner.
			const corner = `(() => {
				const eye = document.querySelector("[data-decision-attachment] [data-decision-marks-switch]").getBoundingClientRect();
				const all = [...document.querySelectorAll("[data-decision-attachment] [data-decision-picture]")];
				const picture = all.find((e) => e.ariaLabel.includes("with marks")).getBoundingClientRect();
				return Math.max(picture.right - eye.right, picture.bottom - eye.bottom);
			})()`;
			const away = (await browser.evaluate(corner)) as number;
			assert.ok(away >= 0 && away <= 16, `${away} from the corner`);
			// Pressed, it hides the marks and opens nothing; it stays where it was, and brings them back.
			const eye = "[data-decision-attachment] [data-decision-marks-switch]";
			const drawn = 'document.querySelectorAll("[data-decision-attachment] [data-decision-marks]").length';
			await browser.evaluate(still(eye));
			await browser.click(eye);
			await browser.wait(`${drawn} === 0`);
			assert.equal(await browser.evaluate('document.querySelector("[data-decision-viewer]")'), null);
			assert.equal(await browser.evaluate(corner), away, "it never moves");
			await browser.click(eye);
			await browser.wait(`${drawn} === 1`);
			await browser.evaluate(
				'[...document.querySelectorAll("button")].find((e) => e.textContent === "Before").click()',
			);
			await browser.wait(`${seen} === "Show full screen: Before"`);
			// Pressed again in the same place, it flips back, and again.
			const flip = '[data-decision-attachment="before-after"] [aria-pressed]';
			await browser.click(flip);
			await browser.wait(`${seen} === "Show full screen: After, with marks: Here"`);
			await browser.click(flip);
			await browser.wait(`${seen} === "Show full screen: Before"`);
			const arrow = 'document.querySelector("[aria-label=\\"Next picture\\"]").offsetTop';
			const was = await browser.evaluate(arrow);
			await browser.evaluate('document.querySelector("[aria-label=\\"Next picture\\"]").click()');
			await browser.wait(
				`[...document.querySelectorAll("[aria-live=polite] > p")]
					.filter((e) => e.checkVisibility({ visibilityProperty: true })).map((e) => e.textContent).join() === "2 of 2 · Picture 2, longer than the first"`,
			);
			assert.equal(await browser.evaluate(arrow), was, "the arrows stay where they were");
			// Open over a card, it outlives the card's form, which goes while the page reconnects.
			await browser.evaluate('document.querySelector("[data-decision-picture]").click()');
			await browser.wait('document.querySelector("[data-decision-viewer]")');
			// The outline is where the mark is: the picture's top left tenth.
			const off = `(() => {
				const box = (e) => e.getBoundingClientRect();
				const mark = document.querySelector("[data-decision-attachment] [data-decision-marks]");
				const whole = box(mark), area = box(mark.querySelector("g rect"));
				return Math.round(Math.abs(area.x - whole.x) + Math.abs(area.y - whole.y) + Math.abs(area.width - whole.width / 10));
			})()`;
			assert.ok(((await browser.evaluate(off)) as number) <= 1, "the outline is where the mark is");
			// The marks stay in full screen; hidden there, they are hidden on the card too, and back again.
			const marks = (where: string) => `document.querySelectorAll("${where} [data-decision-marks]").length`;
			const hide = 'document.querySelector("[data-decision-viewer] [data-decision-marks-switch]").click()';
			await browser.evaluate(
				'document.querySelector("[data-decision-viewer] [aria-label=\\"Next picture\\"]").click()',
			);
			await browser.wait(`${marks("[data-decision-viewer]")} === 1`);
			await browser.wait(
				'document.getElementById(document.querySelector("[data-decision-viewer]").getAttribute("aria-describedby"))?.textContent === "Marks: Here"',
			);
			// Zoomed in, the picture grows and a label keeps its size, so what it stood on comes free.
			const label =
				'document.querySelector("[data-decision-viewer] [data-decision-marks] > span > span").getBoundingClientRect().width';
			const size = (await browser.evaluate(label)) as number;
			await browser.evaluate(
				'document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "+", bubbles: true }))',
			);
			await browser.wait(
				'getComputedStyle(document.querySelector("[data-decision-viewer] [data-decision-marks]")).getPropertyValue("--zoom") > 1',
			);
			await new Promise((done) => setTimeout(done, 600));
			assert.ok(Math.abs(((await browser.evaluate(label)) as number) - size) < 2, "a label keeps its size");
			await browser.evaluate(
				'document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "0", bubbles: true }))',
			);
			await browser.evaluate(hide);
			await browser.wait(`${marks("body")} === 0`);
			const clean = `(() => {
				const picture = document.querySelector("[data-decision-viewer] [data-current] img");
				return picture !== null && picture.checkVisibility({ opacityProperty: true }) && picture.getBoundingClientRect().width >= 200;
			})()`;
			const described =
				'document.getElementById(document.querySelector("[data-decision-viewer]").getAttribute("aria-describedby")).textContent';
			assert.equal(await browser.evaluate(described), "", "hidden marks say nothing");
			await browser.wait(clean);
			await browser.evaluate(hide);
			await browser.wait(`${marks("[data-decision-attachment]")} === 1 && ${marks("[data-decision-viewer]")} === 1`);
			await browser.evaluate(`(globalThis.viewerGone = 0, new MutationObserver(() => {
			if (!document.querySelector("[data-decision-viewer]")) globalThis.viewerGone += 1;
		}).observe(document.body, { childList: true, subtree: true }))`);
			assert.ok(await browser.evaluate("globalThis.sockets.length > 0"));
			await browser.evaluate("globalThis.sockets.forEach((socket) => socket.close())");
			await new Promise((done) => setTimeout(done, 4000));
			assert.equal(await browser.evaluate("globalThis.viewerGone"), 0);
			await browser.evaluate('document.querySelector("[data-decision-viewer] [aria-label=Close]").click()');
			await browser.wait(
				'!document.querySelector("[data-decision-viewer]") && document.querySelectorAll("[data-decision-picture] img").length === 4',
			);
			// From the whole card, over the conversation: closing the picture leaves the card open.
			const { request } = (await p.waiting())[0]!;
			await p.answer(request, { answers: [{ picked: ["A"] }, { picked: ["One"] }] });
			await p.says(session, "Thanks.");
			await browser.wait('document.querySelector("[data-decision-reply] [data-decision-view]:not([hidden])")');
			await browser.click("[data-decision-reply] [data-decision-view]");
			await browser.wait('document.querySelector("[data-decision-whole] button[data-decision-picture]")');
			await browser.evaluate(
				'document.querySelectorAll("[data-decision-whole] [data-decision-picture]")[1].click()',
			);
			await browser.wait('document.querySelector("[data-decision-viewer]")?.textContent.includes("After2/2")');
			const cover =
				'((c) => (c.startsWith("rgba") || c.includes("/") ? c : "opaque"))(getComputedStyle(document.querySelector("[data-decision-viewer]")).backgroundColor)';
			assert.equal(await browser.evaluate(cover), "opaque", "nothing shows through from the card under it");
			// Stepped to the one the card hides: the focus goes back to the one that is seen.
			await browser.evaluate(
				'document.querySelector("[data-decision-viewer] [aria-label=\\"Previous picture\\"]").click()',
			);
			await browser.wait('document.querySelector("[data-decision-viewer]")?.textContent.includes("Before1/2")');
			await browser.evaluate('document.querySelector("[data-decision-viewer] [aria-label=Close]").click()');
			await browser.wait('!document.querySelector("[data-decision-viewer]")');
			await browser.wait('document.activeElement?.ariaLabel?.startsWith("Show full screen: After")');
			assert.ok(await browser.evaluate('!!document.querySelector("[data-decision-whole]")'));
		} finally {
			await page.close(context);
		}
	},
);

it("says that a picture can't be loaded, and loads it on Try again", { skip: BROWSER_SKIP }, async () => {
	const page = await openPage(
		{ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP, allowWarnings: "a picture fails" },
		context,
	);
	try {
		const { browser } = page;
		const p = await pi(page.server, page.as);
		const path = p.file("shot.png");
		await writeFile(path, png(300, 200));
		const attachments = [{ kind: "pictures", pictures: [{ path, caption: "A shot" }] }];
		const session = await p.session([ask({ title: "Look", attachments, questions: CARD.questions }), "Sent."]);
		await p.send(session);
		await p.says(session, "Sent.");
		const store = <T>(run: (pictures: Pictures, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
			page.server.host.root(async (ctx) => run(await ctx.get(PictureStore, {}), ctx), context);
		const { picture } = picturesOf(((await p.waiting())[0]!.input as CardInput).attachments)[0]!;
		const kept = await store((pictures, ctx) => pictures.read({ session, picture }, ctx));
		await store((pictures, ctx) => pictures.forget({ session }, ctx));
		await page.open(targetPath(p.path(session), { kind: "workspace", workspace: session }));
		await browser.wait('document.querySelector("[data-decision-missing=failed]")?.offsetHeight >= 200');
		await store((pictures, ctx) => pictures.keep({ session, picture, ...kept }, ctx));
		await browser.evaluate('document.querySelector("[data-decision-missing] button").click()');
		await browser.wait('document.querySelector("[data-decision-picture] img")');
	} finally {
		await page.close(context);
	}
});
