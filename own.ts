// What the plugin's own facets share: the pictures of a session's cards, and, for its worker, the answers of a session's
// own cards and who gave them, for the courier that brings them (`courier.ts`) and for an agent that reads them again.

import {
	bytes,
	method,
	obj,
	oneOf,
	opt,
	PersonId,
	type RequestId,
	Server,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import { Answers } from "./contract.ts";
import { decisionCardsPlugin } from "./plugin.ts";

/** A card's state for the agent that sent it, with the answers once it is answered. */
export const CardOutcome = obj({
	status: oneOf("open", "resolved", "declined", "expired", "closed"),
	answers: opt(Answers),
	/** Who answered or declined it. */
	by: opt(obj({ person: PersonId, name: str() })),
});

/** The answers of the calling session's cards, for its worker only. */
export const CardAnswers = decisionCardsPlugin.remote("answers", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: { read: method(obj({ request: str<RequestId>() }), CardOutcome) },
});

/** The largest picture kept: 5 MB. */
export const PICTURE_BYTES_MAX = 5_000_000;

const Kept = { mime: str({ max: 100 }), bytes: bytes({ max: PICTURE_BYTES_MAX }) };

/** Keeps pictures for the calling session's cards, for its worker only. */
export const SessionPictures = decisionCardsPlugin.remote("session-pictures", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: { keep: method(obj({ picture: str({ min: 1, max: 100 }), ...Kept })) },
});

/** A card's pictures, for people who may read that card. */
export const CardPictures = decisionCardsPlugin.remote("pictures", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { read: method(obj({ request: str<RequestId>(), picture: str({ min: 1, max: 100 }) }), obj(Kept)) },
});
