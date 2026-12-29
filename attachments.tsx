// What an agent attached, between a card's or a question's text and its choices: pictures, before and after, variants, a
// diff, a table. A press on a picture opens it whole, full screen.

import { Button, ImageViewer, SegmentedControl, Table } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { ChevronLeftIcon, ChevronRightIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useMemo, useRef, useState } from "react";
import styles from "./attachments.module.css";
import { type Attachment, type Attachments, areasOf, diffLines, type KeptPicture, viewAround } from "./attachments.ts";
import { MarksSwitch, Markup, useMarksShown, wordsOf } from "./markup.tsx";
import { messages } from "./messages.ts";
import { useViewerHandle, type ViewedPicture } from "./picture-viewer.tsx";
import { type LoadedPictures, pictureKey, usePictures } from "./use-pictures.ts";

type Of<Kind extends Attachment["kind"]> = Extract<Attachment, { kind: Kind }>;

export function AttachmentList({
	request,
	attachments = [],
}: {
	readonly request: RequestId;
	readonly attachments: Attachments | undefined;
}) {
	return attachments.map((each, at) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a sent card never changes
		<figure key={at} className={styles.attachment} data-decision-attachment={each.kind}>
			{each.kind === "pictures" && <Pictures request={request} attachment={each} />}
			{each.kind === "before-after" && <BeforeAfter request={request} attachment={each} />}
			{each.kind === "variants" && <Variants request={request} attachment={each} />}
			{each.kind === "diff" && <Diff attachment={each} />}
			{each.kind === "table" && <DataTable attachment={each} />}
			{"caption" in each && each.caption !== undefined && (
				<figcaption className={styles.caption}>{each.caption}</figcaption>
			)}
		</figure>
	));
}

/** A picture and what it is called where it can't be seen, or alone. */
type Named = {
	readonly picture: KeptPicture;
	readonly name: string;
	/** The areas its view keeps in sight; its own mark when left out. */
	readonly around?: ReturnType<typeof areasOf>;
};

function BeforeAfter({
	request,
	attachment,
}: {
	readonly request: RequestId;
	readonly attachment: Of<"before-after">;
}) {
	const { t } = useMessages(messages);
	const [side, setSide] = useState<"before" | "after">("after");
	const sides = ["before", "after"] as const;
	const { before, after } = attachment;
	// Of one size, both show the same part, so a switch compares like with like.
	const same = before.width === after.width && before.height === after.height;
	const around = [...areasOf(before.marks), ...areasOf(after.marks)];
	const gallery = useGallery(
		request,
		sides.map((each) => ({ picture: attachment[each], name: t(each), ...(same ? { around } : {}) })),
	);
	return (
		<>
			{/* Any press flips, on the selected side too: again and again without moving the mouse. */}
			<SegmentedControl.Root<"before" | "after">
				aria-label={t("version")}
				className={styles.sides}
				value={[side]}
				onClick={() => setSide((shown) => (shown === "after" ? "before" : "after"))}
			>
				{sides.map((each) => (
					<SegmentedControl.Item key={each} value={each}>
						{t(each)}
					</SegmentedControl.Item>
				))}
			</SegmentedControl.Root>
			{/* Both are laid out, one is seen: switching moves nothing and loads nothing. */}
			<div className={styles.stack}>
				{sides.map((each, at) => (
					<div key={each} data-hidden={each === side ? undefined : ""} inert={each !== side}>
						<Picture gallery={gallery} at={at} />
					</div>
				))}
			</div>
		</>
	);
}

function Variants({ request, attachment }: { readonly request: RequestId; readonly attachment: Of<"variants"> }) {
	const gallery = useGallery(
		request,
		attachment.variants.map((picture) => ({ picture, name: picture.label })),
	);
	return (
		<div className={styles.variants}>
			{attachment.variants.map(({ label }, at) => (
				<div key={label}>
					<p className={styles.label}>{label}</p>
					<Picture gallery={gallery} at={at} />
				</div>
			))}
		</div>
	);
}

function Pictures({
	request,
	attachment: { pictures },
}: {
	readonly request: RequestId;
	readonly attachment: Of<"pictures">;
}) {
	const gallery = useGallery(
		request,
		pictures.map((picture) => ({ picture, name: picture.caption })),
	);
	return (
		<>
			{pictures.length === 1 ? (
				<>
					<Picture gallery={gallery} at={0} />
					<p className={styles.caption}>{pictures[0]!.caption}</p>
				</>
			) : (
				<Carousel gallery={gallery} />
			)}
		</>
	);
}

/** Pictures side by side in a strip that snaps to one: swiped, scrolled or stepped by its arrows. */
function Carousel({ gallery }: { readonly gallery: Gallery }) {
	const { t } = useMessages(messages);
	const strip = useRef<HTMLDivElement>(null);
	const [at, setAt] = useState(0);
	// Where it is going: a second press on the way goes one further.
	const target = useRef(0);
	const resting = useRef<number>(undefined);
	const { named } = gallery;
	const go = (to: number) => {
		const element = strip.current;
		if (element === null || to < 0 || to >= named.length) return;
		const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
		target.current = to;
		element.scrollTo({ left: to * element.clientWidth, behavior: still ? "instant" : "smooth" });
	};
	return (
		<section aria-label={t("pictures")} aria-roledescription={t("carousel")}>
			<div
				ref={strip}
				className={styles.strip}
				onScroll={({ currentTarget: { scrollLeft, clientWidth } }) => {
					if (clientWidth === 0) return;
					const now = Math.round(scrollLeft / clientWidth);
					setAt(now);
					// Swiped or stepped, where it rests is where the next step starts.
					window.clearTimeout(resting.current);
					resting.current = window.setTimeout(() => {
						target.current = now;
					}, 150);
				}}
			>
				{named.map(({ name }, index) => (
					<div key={`${index} ${name}`} className={styles.slide} inert={index !== at}>
						<Picture gallery={gallery} at={index} />
					</div>
				))}
			</div>
			{/* Under the picture, so nothing covers it. Still focusable at an end, so the keyboard keeps its place. */}
			<div className={styles.steps}>
				<button
					type="button"
					className={styles.step}
					aria-label={t("previousPicture")}
					aria-disabled={at === 0}
					onClick={() => go(target.current - 1)}
				>
					<ChevronLeftIcon />
				</button>
				<div>
					{/* Every caption keeps its room, so the arrows stay under the finger that taps them. */}
					<div className={styles.stack} aria-live="polite">
						{named.map(({ name }, index) => (
							<p key={`${index} ${name}`} className={styles.place} data-hidden={index === at ? undefined : ""}>
								{t("pictureOf", index + 1, named.length)} · {name}
							</p>
						))}
					</div>
					<div className={styles.dots} aria-hidden="true">
						{named.map(({ name }, index) => (
							<span key={`${index} ${name}`} data-on={index === at ? "" : undefined} />
						))}
					</div>
				</div>
				<button
					type="button"
					className={styles.step}
					aria-label={t("nextPicture")}
					aria-disabled={at === named.length - 1}
					onClick={() => go(target.current + 1)}
				>
					<ChevronRightIcon />
				</button>
			</div>
		</section>
	);
}

/** Pictures that open full screen together. */
type Gallery = {
	readonly named: readonly Named[];
	/** Every picture of it, as one key: what is kept, and what its marks are hidden by. */
	readonly keys: string;
	readonly pictures: LoadedPictures;
	/** The loaded ones, each with its `place` in `named`. */
	readonly items: readonly (ViewedPicture & { readonly place: number })[];
};

function useGallery(request: RequestId, named: readonly Named[]): Gallery {
	const pictures = usePictures(
		request,
		named.map(({ picture }) => picture.picture),
	);
	const keys = named.map(({ picture }) => pictureKey(request, picture.picture)).join("\n");
	const shape = JSON.stringify(named.map((each) => ({ ...each, source: pictures.of(each.picture.picture).source })));
	// Full screen steps through those that are there. The viewer finds a thumbnail by its item: the same items while nothing they show changed.
	const items = useMemo(() => {
		const shown = JSON.parse(shape) as readonly (Named & { readonly source?: string })[];
		const switched = shown.some(({ picture }) => picture.marks !== undefined);
		return shown.flatMap(({ picture: { name: filename, width, height, marks }, name, source }, place) =>
			source === undefined
				? []
				: [{ src: source, alt: name, filename, width, height, keys, place, marks, switched }],
		);
	}, [shape, keys]);
	return { named, pictures, items, keys };
}

const MISSING = {
	loaded: "pictureLoading",
	loading: "pictureLoading",
	failed: "pictureFailed",
	retrying: "pictureFailed",
	lost: "pictureLost",
} as const;

/** The tallest a picture stands in a card. */
const TALLEST = 520;

/** Picture `at` in its place: its room from the start, zoomed to the area it marks, the rest dimmed. */
function Picture({
	gallery: { named, pictures, items, keys: gallery },
	at,
}: {
	readonly gallery: Gallery;
	readonly at: number;
}) {
	const { t } = useMessages(messages);
	const handle = useViewerHandle();
	const { picture, name, around } = named[at]!;
	const { width, height, marks } = picture;
	const marked = useMarksShown(gallery);
	const { source, state } = pictures.of(picture.picture);
	const view = viewAround(picture, around ?? areasOf(marks));
	const room: CSSProperties = {
		aspectRatio: `${view.width} / ${view.height}`,
		// A part may stand a little larger than it is, never so much that it blurs.
		inlineSize: `min(100%, ${Math.round(Math.min(view.width === width ? width : 1.25 * view.width, (TALLEST * view.width) / view.height))}px)`,
	};
	if (source === undefined)
		return (
			<output className={styles.picture} style={room} data-decision-missing={state}>
				<div className={styles.missing}>
					<span>{t(MISSING[state])}</span>
					{(state === "failed" || state === "retrying") && (
						<Button
							type="button"
							hierarchy="tertiary"
							pending={state === "retrying"}
							onClick={() => pictures.retry(picture.picture)}
						>
							{t("retry")}
						</Button>
					)}
				</div>
			</output>
		);
	return (
		<div className={styles.frame} style={{ inlineSize: room.inlineSize }}>
			<ImageViewer.Trigger
				aria-label={marks === undefined ? t("showPicture", name) : t("showMarkedPicture", name, wordsOf(marks))}
				className={styles.picture}
				style={{ aspectRatio: room.aspectRatio }}
				data-decision-picture=""
				handle={handle}
				index={items.findIndex(({ place }) => place === at)}
				pictures={items}
			>
				<span
					className={styles.whole}
					style={{
						left: `${(-100 * view.x) / view.width}%`,
						top: `${(-100 * view.y) / view.height}%`,
						width: `${(100 * width) / view.width}%`,
						height: `${(100 * height) / view.height}%`,
					}}
				>
					<img alt="" src={source} />
					{marks !== undefined && marked && <Markup picture={picture} view={view} corner />}
				</span>
			</ImageViewer.Trigger>
			{marks !== undefined && <MarksSwitch gallery={gallery} of={named.length > 1 ? name : undefined} />}
		</div>
	);
}

/** Keeps the rest of a wrapped line under its start, two characters in; not so deep that a phone has no room for it. */
function hanging(text: string): CSSProperties {
	const indent = /^\s*/.exec(text)![0].replaceAll("\t", "  ").length;
	const hang = Math.min(indent + 2, 12);
	return { paddingInlineStart: `${hang}ch`, textIndent: `-${hang}ch` };
}

function Diff({ attachment: { name, diff } }: { readonly attachment: Of<"diff"> }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.diff}>
			{name !== undefined && <p className={styles.diffName}>{name}</p>}
			{/* biome-ignore lint/a11y/noNoninteractiveTabindex: a long one scrolls, by the keyboard too */}
			<section aria-label={name ?? t("changes")} className={styles.lines} tabIndex={0}>
				{diffLines(diff).map(({ sign, text }, at) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a sent diff never changes
					<div key={at} className={styles.line} data-sign={sign}>
						<span className={styles.sign}>{sign === "@" ? " " : sign}</span>
						<span style={hanging(text)}>{text}</span>
					</div>
				))}
			</section>
		</div>
	);
}

function DataTable({ attachment: { columns, rows } }: { readonly attachment: Of<"table"> }) {
	return (
		<div className={styles.table}>
			<Table.Container fade>
				<Table.Root>
					<Table.Head>
						<Table.Row>
							{columns.map((column, at) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: a sent table never changes
								<Table.HeaderCell key={at} scope="col">
									{column}
								</Table.HeaderCell>
							))}
						</Table.Row>
					</Table.Head>
					<Table.Body>
						{rows.map(([head, ...cells], at) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a sent table never changes
							<Table.Row key={at}>
								<Table.HeaderCell scope="row">{head}</Table.HeaderCell>
								{cells.map((cell, column) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: a sent table never changes
									<Table.Cell key={column}>{cell}</Table.Cell>
								))}
							</Table.Row>
						))}
					</Table.Body>
				</Table.Root>
			</Table.Container>
		</div>
	);
}
