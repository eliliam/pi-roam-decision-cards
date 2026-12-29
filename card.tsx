// A decision card's body: its context, its questions and Send; once answered, View decision, as the answers are in the
// message. The page draws the heading, `decides` and the status above it. The same form in the conversation and in
// Waiting for me.

import { Button, Checkbox, Radio, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { type RequestFormProps, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { AttachmentList } from "./attachments.tsx";
import styles from "./card.module.css";
import { answeredQuestions, answersQuestion, type CardAnswer, type CardInput, isHeading } from "./contract.ts";
import { answerOf, type Draft, dropDraft, keepDraft, readDraft } from "./draft.ts";
import { messages } from "./messages.ts";
import { CardContext, OptionText, Prose } from "./parts.tsx";
import { ViewDecision } from "./view.tsx";

type CardQuestion = CardInput["questions"][number];

/** The card just sent from this page: View decision takes the place of Send, and the focus with it. */
let justSent: { readonly request: RequestId; readonly at: number } | undefined;

export function DecisionForm(form: RequestFormProps<CardInput, CardAnswer>) {
	const { input, mine, status } = form;
	const { request } = form;
	// Settled, by whoever and wherever: its unfinished answers go.
	useEffect(() => {
		if (status !== "open") dropDraft(request);
	}, [request, status]);
	const settled = useRef<HTMLDivElement>(null);
	// Pi takes the answers away and brings them back while it reads the card again, so for a moment each time counts.
	useEffect(() => {
		const view = settled.current?.querySelector<HTMLElement>("[data-decision-view]");
		if (justSent?.request !== request || !view) return;
		if (Date.now() - justSent.at > 5000) justSent = undefined;
		else if (document.activeElement === document.body) view.focus({ preventScroll: true });
	});
	if (status === "open") return <OpenCard key={request} {...form} />;
	if (!mine) return null;
	const answers = answeredQuestions(input, mine.answers);
	return (
		<div ref={settled} className={styles.form}>
			<ViewDecision request={request} status="resolved" input={input} questions={answers} />
		</div>
	);
}

function OpenCard({
	request,
	input,
	canAnswer,
	refreshing,
	pending,
	failed,
	answer,
	decline,
}: RequestFormProps<CardInput, CardAnswer>) {
	const { t } = useMessages(messages);
	const { questions } = input;
	const [drafts, setDrafts] = useState(() => readDraft(request, questions));
	const change = (at: number, draft: Draft) => {
		const next = drafts.map((old, index) => (index === at ? draft : old));
		setDrafts(next);
		keepDraft(request, next);
	};
	const answers = drafts.map(answerOf);
	const done = questions.filter((question, at) => isDone(question, drafts[at]!)).length;
	const [sending, setSending] = useState(false);
	const [declining, setDeclining] = useState(false);
	const cutOff = useLasting(refreshing);
	const send = () => {
		setSending(true);
		justSent = { request, at: Date.now() };
		void answer({ answers }).finally(() => setSending(false));
	};
	return (
		<Stack align="stretch" gap="medium" className={styles.form}>
			<CardContext input={input} />
			<AttachmentList request={request} attachments={input.attachments} />
			{questions.map((question, at) => (
				<QuestionPart
					key={question.question}
					request={request}
					question={question}
					place={questions.length > 1 ? t("questionOf", at + 1, questions.length) : undefined}
					// Cut off from its request, the page may have taken its heading away.
					headed={isHeading(input) && !cutOff}
					draft={drafts[at]!}
					disabled={pending || (!canAnswer && !refreshing)}
					onChange={(draft) => change(at, draft)}
				/>
			))}
			{failed && (cutOff || !refreshing) && (
				<Text className={styles.error} role="alert">
					{t(cutOff ? "reconnecting" : "failed")}
				</Text>
			)}
			<div className={styles.footer}>
				<span className={styles.quiet}>
					{t(input.waits ? "waits" : "continues")}
					{questions.length > 1 && ` · ${t("answered", done, questions.length)}`}
				</span>
				{(canAnswer || refreshing) && (
					<div className={styles.actions}>
						<Button
							type="button"
							hierarchy="tertiary"
							disabled={!canAnswer || (pending && !declining)}
							pending={declining}
							onClick={() => {
								setDeclining(true);
								void decline().finally(() => setDeclining(false));
							}}
						>
							{t("decline")}
						</Button>
						<Button
							type="button"
							data-decision-send=""
							disabled={!canAnswer || done < questions.length || (pending && !sending)}
							pending={sending}
							onClick={send}
						>
							{t(sending ? "sending" : "send")}
						</Button>
					</div>
				)}
			</div>
		</Stack>
	);
}

/** Whether `now` has held for a second: a card reads its request again often, for a moment, and must not move then. */
function useLasting(now: boolean): boolean {
	const [lasting, setLasting] = useState(false);
	useEffect(() => {
		if (!now) {
			setLasting(false);
			return;
		}
		const timer = setTimeout(() => setLasting(true), 1000);
		return () => clearTimeout(timer);
	}, [now]);
	return now && lasting;
}

/** Whether a question's draft can be sent: a picked Other needs its text. */
function isDone(question: CardQuestion, draft: Draft): boolean {
	return (!draft.otherOn || draft.other.trim() !== "") && answersQuestion(question, answerOf(draft));
}

function QuestionPart({
	request,
	question,
	place,
	headed,
	draft,
	disabled,
	onChange,
}: {
	readonly request: RequestId;
	readonly question: CardQuestion;
	readonly place: string | undefined;
	readonly headed: boolean;
	readonly draft: Draft;
	readonly disabled: boolean;
	readonly onChange: (draft: Draft) => void;
}) {
	const { t } = useMessages(messages);
	const several = question.several === true;
	const hint = [place, several ? t("pickSeveral") : undefined].filter((part) => part !== undefined).join(" · ");
	const other = draft.otherOn;
	// Picking Other by pointer goes on to its text; arrow keys pass over it.
	const [pointed, setPointed] = useState(false);

	const rows = (
		<Stack align="stretch" gap="small">
			{question.options.map((option, at) => {
				const on = draft.picked.includes(option.label);
				return (
					<div key={option.label} className={styles.option} data-on={on ? "" : undefined}>
						{/* biome-ignore lint/a11y/noLabelWithoutControl: the control is Elanor's, inside the label */}
						<label className={styles.row}>
							{several ? (
								<Checkbox.Root
									checked={on}
									disabled={disabled}
									onCheckedChange={(checked) =>
										onChange({
											...draft,
											// In the card's order, whatever the order of the clicks.
											picked: question.options
												.map(({ label }) => label)
												.filter((label) =>
													label === option.label ? checked : draft.picked.includes(label),
												),
										})
									}
								>
									<Checkbox.Indicator />
								</Checkbox.Root>
							) : (
								<Radio.Root value={at} disabled={disabled}>
									<Radio.Indicator />
								</Radio.Root>
							)}
							<OptionText option={option} />
						</label>
					</div>
				);
			})}
			<div className={styles.option} data-on={other ? "" : undefined}>
				{/* biome-ignore lint/a11y/noLabelWithoutControl: the control is Elanor's, inside the label */}
				<label className={styles.row} data-decision-other="">
					{several ? (
						<Checkbox.Root
							checked={other}
							disabled={disabled}
							onCheckedChange={(checked) => onChange({ ...draft, otherOn: checked })}
						>
							<Checkbox.Indicator />
						</Checkbox.Root>
					) : (
						<Radio.Root value={OTHER} disabled={disabled}>
							<Radio.Indicator />
						</Radio.Root>
					)}
					<span>{t("other")}</span>
				</label>
				{other && (
					<div className={styles.otherText}>
						<TextArea
							aria-label={t("otherText")}
							placeholder={t("otherNeeded")}
							autoFocus={pointed && draft.other === ""}
							disabled={disabled}
							maxLength={10_000}
							rows={2}
							value={draft.other}
							onKeyDown={endOnEnter}
							enterKeyHint={touch() ? "enter" : "done"}
							onValueChange={(text: string) => onChange({ ...draft, other: text })}
						/>
					</div>
				)}
			</div>
		</Stack>
	);

	const pickedAt = other ? OTHER : question.options.findIndex(({ label }) => draft.picked.includes(label));
	const pick = (value: number) =>
		onChange({
			...draft,
			picked: value === OTHER ? [] : [question.options[value]!.label],
			otherOn: value === OTHER,
		});
	return (
		<section
			onPointerDown={() => setPointed(true)}
			onKeyDown={() => setPointed(false)}
			className={styles.question}
			data-headed={headed ? "" : undefined}
			aria-label={question.question}
			data-decision-question=""
		>
			{hint !== "" && <p className={styles.quiet}>{hint}</p>}
			{!headed && <h4 className={styles.ask}>{question.question}</h4>}
			{question.context !== undefined && <Prose text={question.context} />}
			<AttachmentList request={request} attachments={question.attachments} />
			{several ? (
				rows
			) : (
				<Radio.Group
					aria-label={question.question}
					value={pickedAt}
					onValueChange={(value) => pick(value as number)}
				>
					{rows}
				</Radio.Group>
			)}
			<Note note={draft.note} disabled={disabled} onChange={(text) => onChange({ ...draft, note: text })} />
		</section>
	);
}

/** Whether fingers type here: their keyboards have no Shift+Enter, so Enter adds a line and a tap elsewhere ends typing. */
const touch = () => matchMedia("(pointer: coarse)").matches;

/** Enter ends typing in a field, Shift+Enter adds a line. An Enter that picks an input method's word does neither. */
function endOnEnter(event: KeyboardEvent<HTMLTextAreaElement>): void {
	if (event.key !== "Enter" || event.shiftKey || touch() || event.nativeEvent.isComposing) return;
	event.preventDefault();
	event.currentTarget.blur();
}

/** Other's value among the options' places in a radio group. No option picked is -1. */
const OTHER = -2;

function Note({
	note,
	disabled,
	onChange,
}: {
	readonly note: string | undefined;
	readonly disabled: boolean;
	readonly onChange: (text: string) => void;
}) {
	const { t } = useMessages(messages);
	const id = useId();
	if (note === undefined) {
		return (
			<div>
				<Button
					type="button"
					hierarchy="tertiary"
					density="compact"
					className={styles.addNote}
					disabled={disabled}
					onClick={() => onChange("")}
				>
					{t("addNote")}
				</Button>
			</div>
		);
	}
	return (
		<div className={styles.note}>
			<label className={styles.quiet} htmlFor={id}>
				{t("note")}
			</label>
			<TextArea
				id={id}
				autoFocus={note === ""}
				disabled={disabled}
				maxLength={10_000}
				rows={2}
				value={note}
				onKeyDown={endOnEnter}
				enterKeyHint={touch() ? "enter" : "done"}
				onValueChange={onChange}
			/>
		</div>
	);
}
