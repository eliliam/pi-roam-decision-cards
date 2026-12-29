// The decision cards on the server: the request type, the tools' switches, and the answers for the asking session.

import {
	allow,
	checkValue,
	constant,
	defineFacet,
	deny,
	invalid,
	SessionRequests,
	type Static,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { RequestOutcomeOf, serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { CARD_SWITCHES, CardAnswer, CardToolsKind, DecisionCard } from "./contract.ts";
import { CardAnswers } from "./own.ts";
import { PictureStore, servePictures } from "./picture-store.ts";
import { decisionCardsPlugin } from "./plugin.ts";

const CardSwitches = decisionCardsPlugin.thingValue(CardToolsKind, "switches", switchesValue(CARD_SWITCHES));

export default defineFacet((host, self) => {
	serveRequestTypes(self, [DecisionCard]);
	servePictures(host);
	// A session removed for good takes its pictures.
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(PictureStore, {})).forget({ session }, ctx);
	});
	serveToolSwitches(host, CardToolsKind, CARD_SWITCHES, CardSwitches);
	host.serve(
		CardAnswers,
		(_params, _principal, { session }) => ({
			read: async ({ request }, ctx) => {
				// Read as the calling worker: refuses a request this session didn't send.
				const row = await (await ctx.get(SessionRequests, { session })).read({ request }, ctx);
				if (row.type !== DecisionCard.name) throw invalid("args", "This request is not a decision card.");
				const outcome = (await ctx.get(RequestOutcomeOf, { request })).outcome.value;
				if (outcome.kind === "gone") throw invalid("args", "This card no longer exists.");
				if (outcome.kind === "declined")
					return { status: outcome.kind, by: { person: outcome.by, name: outcome.name ?? "" } };
				if (outcome.kind !== "resolved") return { status: outcome.kind };
				if (checkValue(CardAnswer, outcome.result) !== undefined)
					throw invalid("args", "This card's answers can't be read.");
				const one = outcome.answers.find(({ answer }) => answer !== null);
				return {
					status: outcome.kind,
					answers: (outcome.result as Static<typeof CardAnswer>).answers,
					...(one === undefined ? {} : { by: { person: one.person, name: one.name ?? "" } }),
				};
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
});
