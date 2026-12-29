// The whole card, read-only, over the conversation: from the person's message and from the answered card.

import { Checkbox, Radio, Stack } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { SheetFrame, useMessages, useRequest, useSheet } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useSyncExternalStore } from "react";
import { AttachmentList } from "./attachments.tsx";
import styles from "./card.module.css";
import { type CardInput, type CardReply, headingOf, isHeading } from "./contract.ts";
import { messages } from "./messages.ts";
import { CardContext, NoteText, OptionText, Prose, Status } from "./parts.tsx";
import { OwnViewer } from "./picture-viewer.tsx";

/** A card to look at: as it was asked, with what was picked. */
type Shown = {
	readonly request: RequestId;
	readonly input: CardInput;
	readonly questions: CardReply["questions"];
	readonly status: CardReply["status"];
};

// The card open now. It belongs to the page (`DecisionSheet`), not to the link that opened it: Pi takes a card's form,
// and a message's read, away for a moment on every reread, and a sheet closes with the component that opened it.
let shown: Shown | undefined;
const watchers = new Set<() => void>();

function show(card: Shown | undefined): void {
	shown = card;
	for (const changed of watchers) changed();
}

function watch(changed: () => void): () => void {
	watchers.add(changed);
	return () => watchers.delete(changed);
}

/** The link that opens the card; without `input` (not read yet) only its room, so nothing moves when it comes. */
export function ViewDecision({ input, ...card }: Omit<Shown, "input"> & { readonly input: CardInput | undefined }) {
	const { t } = useMessages(messages);
	return (
		<button
			type="button"
			className={styles.view}
			data-decision-view=""
			hidden={input === undefined}
			onClick={() => input !== undefined && show({ ...card, input })}
		>
			{t("view")}
			<span aria-hidden="true"> ›</span>
		</button>
	);
}

/** The open card, for the page's life (`pageHold`). */
export function DecisionSheet() {
	const card = useSyncExternalStore(watch, () => shown);
	const { open, close, isOpen } = useSheet();
	// Someone who may no longer read the card stops seeing it.
	const { unavailable } = useRequest(card?.request);
	useEffect(() => {
		if (card !== undefined) open("decision", { ended: () => show(undefined) });
	}, [card, open]);
	useEffect(() => {
		if (unavailable) close();
	}, [unavailable, close]);
	if (card === undefined || !isOpen("decision")) return null;
	return (
		<SheetFrame title={headingOf(card.input)} onClose={close}>
			<OwnViewer>
				<WholeCard {...card} />
			</OwnViewer>
		</SheetFrame>
	);
}

function WholeCard({ request, input, questions, status }: Shown) {
	const { t } = useMessages(messages);
	const { length } = input.questions;
	return (
		<Stack align="stretch" gap="medium" className={styles.form} data-decision-whole="">
			<Status status={status} />
			{input.decides !== undefined && <p className={styles.quiet}>{input.decides}</p>}
			<CardContext input={input} />
			<AttachmentList request={request} attachments={input.attachments} />
			{input.questions.map(({ question, context, attachments, several, options }, at) => {
				const { picked = [], other, note } = questions[at] ?? {};
				return (
					<section
						key={question}
						aria-label={question}
						className={styles.question}
						data-headed={isHeading(input) ? "" : undefined}
					>
						{length > 1 && <p className={styles.quiet}>{t("questionOf", at + 1, length)}</p>}
						{!isHeading(input) && <h3 className={styles.ask}>{question}</h3>}
						{context !== undefined && <Prose text={context} />}
						<AttachmentList request={request} attachments={attachments} />
						{options.map((option) => {
							const on = picked.includes(option.label);
							return (
								<div key={option.label} className={styles.option} data-on={on ? "" : undefined}>
									<div className={styles.row} data-still="">
										<Mark on={on} several={several === true} name={option.label} />
										<OptionText option={option} />
									</div>
								</div>
							);
						})}
						{other !== undefined && (
							<div className={styles.option} data-on="">
								<div className={styles.row} data-still="">
									<Mark on several={several === true} name={t("other")} />
									<span className={styles.words}>{t("otherWas", other)}</span>
								</div>
							</div>
						)}
						{note !== undefined && <NoteText text={note} />}
					</section>
				);
			})}
		</Stack>
	);
}

/** An option's control as it was left: nothing here can be changed. */
function Mark({ on, several, name }: { readonly on: boolean; readonly several: boolean; readonly name: string }) {
	return several ? (
		<Checkbox.Root aria-label={name} checked={on} readOnly tabIndex={-1}>
			<Checkbox.Indicator />
		</Checkbox.Root>
	) : (
		<Radio.Group className={styles.mark} role="presentation" readOnly value={on}>
			<Radio.Root aria-label={name} tabIndex={-1} value={true}>
				<Radio.Indicator />
			</Radio.Root>
		</Radio.Group>
	);
}
