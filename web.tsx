// The decision cards on the page: the card's form in the conversation and in Waiting for me, and the tools' switches.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ChatBubbleIcon, CheckRow, pageHold, requestForm } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { DecisionForm } from "./card.tsx";
import { CARD_SWITCHES, CardReplyEntry, CardToolsKind, DecisionCard } from "./contract.ts";
import { messages } from "./messages.ts";
import { CardIcon } from "./parts.tsx";
import { PageViewer } from "./picture-viewer.tsx";
import { ReplyBody } from "./reply.tsx";
import { DecisionSheet } from "./view.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	requestForm(self, DecisionCard, DecisionForm, {
		title: messages.message("card"),
		icon: CardIcon,
		keepDraft: true,
	});
	entryRenderer(self, CardReplyEntry, ReplyBody);
	// A page hold usually draws nothing: these draw the open card and the open picture, so they outlive what opened them.
	// The page test covers them after an update of Pi Roam.
	pageHold(self, DecisionSheet);
	pageHold(self, PageViewer);
	switchesPage(self, CardToolsKind, {
		makeRow: CheckRow,
		title: messages.message("kindTitle"),
		icon: ChatBubbleIcon,
		switches: CARD_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: { ask: { label: messages.message("toolAsk") }, answers: { label: messages.message("toolAnswers") } },
	});
});
