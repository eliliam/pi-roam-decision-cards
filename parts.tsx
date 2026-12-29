// What every view of a card draws: its context, its options, and its questions with their answers.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Chip, Collapsible, Stack } from "@earendil-works/elanor-react";
import { ChatBubbleIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import styles from "./card.module.css";
import type { CardInput, CardReply } from "./contract.ts";
import { messages } from "./messages.ts";

/**
 * The card's icon. It marks the card Pi draws around it (`data-reveal-border` is Pi's mark of one), for the card's own
 * look: Pi takes a card's form away once it is declined, and all its content for a moment while it reads it again, but
 * the card itself stays, and its mark with it.
 */
export function CardIcon() {
	const icon = useRef<HTMLSpanElement>(null);
	useLayoutEffect(() => {
		icon.current?.closest("[data-reveal-border]")?.setAttribute("data-decision-card", "");
	}, []);
	return (
		<span ref={icon} className={styles.icon}>
			<ChatBubbleIcon />
		</span>
	);
}

export function CardContext({ input: { points, matters, background } }: { readonly input: CardInput }) {
	const { t } = useMessages(messages);
	if (points === undefined && matters === undefined && background === undefined) return null;
	return (
		<Stack align="stretch" gap="small">
			{points !== undefined && (
				<ul className={styles.points}>
					{points.map((point) => (
						<li key={point}>
							<Prose text={point} />
						</li>
					))}
				</ul>
			)}
			{matters !== undefined && <Prose text={`**${t("matters")}** ${matters}`} />}
			{background !== undefined && (
				<Collapsible.Root>
					<Collapsible.Trigger className={styles.trigger}>{t("background")}</Collapsible.Trigger>
					<Collapsible.Panel>
						<Prose text={background} />
					</Collapsible.Panel>
				</Collapsible.Root>
			)}
		</Stack>
	);
}

export function Prose({ text }: { readonly text: string }) {
	return (
		<div className={styles.prose}>
			<Markdown text={text} breaks />
		</div>
	);
}

export function OptionText({ option }: { readonly option: CardInput["questions"][number]["options"][number] }) {
	const { t } = useMessages(messages);
	const { label, pros = [], cons = [], recommended } = option;
	return (
		<div>
			<span className={styles.name}>
				{label}
				{recommended && (
					<Chip.Root density="compact" variant="outline">
						<Chip.Label>{t("recommended")}</Chip.Label>
					</Chip.Root>
				)}
			</span>
			{pros.length + cons.length > 0 && (
				<ul className={styles.sides}>
					{pros.map((text) => (
						<Side key={text} sign="+" name={t("pro")}>
							{text}
						</Side>
					))}
					{cons.map((text) => (
						<Side key={text} sign="−" name={t("con")} quiet>
							{text}
						</Side>
					))}
				</ul>
			)}
		</div>
	);
}

function Side({
	sign,
	name,
	quiet,
	children,
}: {
	readonly sign: string;
	readonly name: string;
	readonly quiet?: boolean;
	readonly children: ReactNode;
}) {
	return (
		<li data-quiet={quiet ? "" : undefined}>
			<span role="img" aria-label={name}>
				{sign}
			</span>
			<span>{children}</span>
		</li>
	);
}

const STATUS = { resolved: "answeredCard", declined: "declinedCard", expired: "expiredCard" } as const;

/** How a card ended, by glyph and word; `plain`: the word alone, without what it means. */
export function Status({ status, plain }: { readonly status: CardReply["status"]; readonly plain?: boolean }) {
	const { t } = useMessages(messages);
	const answered = status === "resolved";
	return (
		<span className={styles.state} data-answered={answered ? "" : undefined}>
			<span aria-hidden="true">{answered ? "✓" : "✕"}</span>
			<span>
				{t(STATUS[status])}
				{!answered && !plain && ` · ${t("nothingDecided")}`}
			</span>
		</span>
	);
}

/** Each question with its answers and note. `headed`: the heading above is already the only question. */
export function Answers({
	questions,
	headed,
}: {
	readonly questions: CardReply["questions"];
	readonly headed: boolean;
}) {
	return (
		<div>
			{questions.map(({ question, picked, recommended, other, note }) => (
				<div
					key={question}
					className={styles.answered}
					data-several={picked.length + (other === undefined ? 0 : 1) > 1 ? "" : undefined}
				>
					{!headed && <p className={styles.quiet}>{question}</p>}
					<Picks picked={picked} recommended={recommended} other={other} />
					{note !== undefined && <NoteText text={note} />}
				</div>
			))}
		</div>
	);
}

/** What was picked: one answer as a line, several as one list. */
function Picks({
	picked,
	recommended,
	other,
}: Pick<CardReply["questions"][number], "picked" | "recommended" | "other">) {
	const { t } = useMessages(messages);
	const answers = [
		...picked.map((label) => (
			<span key={label} className={styles.picked}>
				{label}
				{recommended.includes(label) && <span className={styles.how}>{t("recommended")}</span>}
			</span>
		)),
		...(other === undefined
			? []
			: [
					<span key="" className={styles.picked}>
						<span>
							<span className={styles.how}>{t("otherWas", "")}</span>
							{other}
						</span>
					</span>,
				]),
	];
	if (answers.length < 2) return answers;
	return (
		// biome-ignore lint/a11y/noRedundantRoles: Safari tells no list without bullets of its own
		// biome-ignore lint/a11y/useSemanticElements: it is one already
		<ul className={styles.picks} role="list">
			{answers.map((answer) => (
				<li key={answer.key}>{answer}</li>
			))}
		</ul>
	);
}

/** A note, set in under its answer: it belongs to that, and never reads as another question. */
export function NoteText({ text }: { readonly text: string }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.noteText}>
			<span className={styles.noteName}>{t("noteWas")}</span>
			<p>{text}</p>
		</div>
	);
}
