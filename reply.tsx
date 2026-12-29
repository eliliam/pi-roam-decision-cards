// A settled card in the transcript: the person's message, whose bubble and time the transcript draws.

import { checkValue } from "@earendil-works/pi-roam/v1";
import { useRequest } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import styles from "./card.module.css";
import { CardInput, CardReply } from "./contract.ts";
import { Answers, Status } from "./parts.tsx";
import { ViewDecision } from "./view.tsx";

export function ReplyBody({ entry }: EntryRendererProps<CardReply>) {
	// Stored JSON: an entry of another shape draws nothing rather than breaking the transcript.
	return checkValue(CardReply, entry.data) === undefined ? <Reply reply={entry.data} /> : null;
}

function Reply({ reply: { request, status, title, questions } }: { readonly reply: CardReply }) {
	// The words are the entry's own; only the whole card is read, by those who may. Its last read stays while a new one
	// is on its way.
	const { shown, unavailable } = useRequest(request);
	const read = checkValue(CardInput, shown?.input) === undefined ? (shown?.input as CardInput) : undefined;
	const [kept, keep] = useState(read);
	if (read !== undefined && kept === undefined) keep(read);
	return (
		<div className={styles.reply} data-decision-reply={status}>
			<div className={styles.replyHead}>
				<Status status={status} plain />
				{!unavailable && (
					<ViewDecision request={request} status={status} input={read ?? kept} questions={questions} />
				)}
			</div>
			<p className={styles.replyTitle}>{title}</p>
			<Answers headed={questions.length === 1 && questions[0]!.question === title} questions={questions} />
		</div>
	);
}
