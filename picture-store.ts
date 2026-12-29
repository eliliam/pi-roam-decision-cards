// The pictures on cards, on the server: one copy per session and content, gone with the session. A picture is read through
// its card, as the person looking: whoever may not read the card can't see its pictures.

import {
	allow,
	checkValue,
	constant,
	deny,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	invalid,
	method,
	obj,
	type PiRoamPrincipal,
	Request,
	SessionId,
	sessionOf,
	str,
} from "@earendil-works/pi-roam/v1";
import { picturesOf } from "./attachments.ts";
import { CardInput, DecisionCard } from "./contract.ts";
import { CardPictures, SessionPictures } from "./own.ts";
import { decisionCardsPlugin } from "./plugin.ts";

/** Never changed once written: the key's `picture` is the hash of what it holds. */
const Pictures = decisionCardsPlugin.table("pictures", {
	version: 1,
	columns: { session: SessionId, picture: str(), mime: str(), base64: str(), keptAt: EpochMs },
	key: ["session", "picture"],
});

const Key = { session: SessionId, picture: str() };

export const PictureStore = decisionCardsPlugin.local("picture-store", {
	version: 1,
	params: {},
	members: {
		keep: method(obj({ ...Key, mime: str(), base64: str() })),
		read: method(obj(Key), obj({ mime: str(), base64: str() })),
		forget: method(obj({ session: SessionId })),
	},
});

export function servePictures(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PictureStore, (_params, store) => {
		const pictures = store.table(Pictures);
		return {
			keep: (row, ctx) =>
				store.tx(async (tx) => {
					if ((await tx.get(pictures, { session: row.session, picture: row.picture })) === undefined)
						tx.put(pictures, { ...row, keptAt: epochNow() });
					return null;
				}, ctx),
			read: (key, ctx) =>
				store.tx(async (tx) => {
					const row = await tx.get(pictures, key);
					if (row === undefined) throw invalid("args", "This picture is no longer kept.");
					return { mime: row.mime, base64: row.base64 };
				}, ctx),
			forget: ({ session }, ctx) =>
				store.tx(async (tx) => {
					tx.deleteWhere(pictures, (row) => eq(row.session, session));
					return null;
				}, ctx),
		};
	});
	host.serve(
		SessionPictures,
		(_params, _principal, { session }) => ({
			keep: async ({ picture, mime, bytes }, ctx) => {
				const base64 = Buffer.from(bytes).toString("base64");
				await (await ctx.get(PictureStore, {})).keep({ session, picture, mime, base64 }, ctx);
				return null;
			},
		}),
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("decision cards: a session's agents only"),
				),
		},
	);
	host.serve(
		CardPictures,
		() => ({
			read: async ({ request, picture }, ctx) => {
				// Read as the caller: refuses a card they may not read.
				const card = await (await ctx.get(Request, { request })).read?.({}, ctx);
				if (card === undefined) throw invalid("args", "This card can't be read.");
				if (card.type !== DecisionCard.name || checkValue(CardInput, card.input) !== undefined)
					throw invalid("args", "This request is not a decision card.");
				const { attachments, questions } = card.input as CardInput;
				const shown = [attachments, ...questions.map((question) => question.attachments)].flatMap(picturesOf);
				if (!shown.some((each) => each.picture === picture))
					throw invalid("args", "This picture is not on this card.");
				const key = { session: sessionOf(card.workspace), picture };
				const { mime, base64 } = await (await ctx.get(PictureStore, {})).read(key, ctx);
				return { mime, bytes: new Uint8Array(Buffer.from(base64, "base64")) };
			},
		}),
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({}) : deny("decision cards: signed-in people only")),
		},
	);
}
