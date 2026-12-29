// What an agent can attach to a card or to one question: pictures, before and after, variants, a diff, a table. The agent
// names picture files (`AskedAttachments`); the card holds their kept copies (`Attachments`, `pictures.ts`).

import { arr, described, int, lit, obj, opt, type Static, str, union } from "@earendil-works/pi-roam/v1";

/** The most pictures one attachment shows: past ten, a carousel's dots can't be counted at a glance. */
const PICTURES_MAX = 10;

const Caption = str({ min: 1, max: 300 });
const Cell = str({ max: 1000 });

const Place = int({ min: 0 });
const Point = obj({ x: Place, y: Place });
const Text = str({ min: 1, max: 200 });

const Mark = union([
	obj({ kind: lit("area"), x: Place, y: Place, width: int({ min: 1 }), height: int({ min: 1 }), text: opt(Text) }),
	obj({ kind: lit("arrow"), from: Point, to: Point, text: opt(Text) }),
	obj({ kind: lit("text"), x: Place, y: Place, text: Text }),
]);
export type Mark = Static<typeof Mark>;
const Marks = arr(Mark, { min: 1, max: 9 });

const MARKS =
	"Points out what matters on the picture, in the file's own pixels from its top left; people can hide them. An area is " +
	"outlined and the rest dimmed; an arrow points at `to`; a text stands at its place. Keep each `text` to a few words, " +
	"and mark only what matters: the card zooms to the marks, so marks far apart zoom less.";

const askedPicture = {
	path: described(str({ min: 1, max: 4096 }), "A PNG, JPEG, WebP or GIF on your machine, at most 5 MB. It is copied."),
	marks: opt(described(Marks, MARKS)),
};

/** A kept picture: its id in the card's session, its file's name and its size in pixels. */
const keptPicture = {
	picture: str({ min: 1, max: 100 }),
	name: str({ max: 255 }),
	width: int({ min: 1 }),
	height: int({ min: 1 }),
	marks: opt(Marks),
};

const askedCaption = opt(described(Caption, "What to notice, in a few words."));

const Diff = obj({
	kind: lit("diff"),
	name: opt(described(Caption, "The file or text it changes.")),
	diff: described(
		str({ min: 1, max: 20_000 }),
		'Lines starting with "+" (added), "-" (removed) or a space (unchanged). Unified diffs work. Only the part that matters.',
	),
});

const Table = obj({
	kind: lit("table"),
	columns: described(arr(Cell, { min: 2, max: 8 }), "The heading of each column; the first may be empty."),
	rows: described(
		arr(arr(Cell, { min: 2, max: 8 }), { min: 1, max: 50 }),
		"One cell per column. The first is the row's heading.",
	),
	caption: askedCaption,
});

export const AskedAttachments = arr(
	union([
		obj({
			kind: lit("pictures"),
			pictures: described(
				arr(obj({ ...askedPicture, caption: described(Caption, "What it shows, in a few words.") }), {
					min: 1,
					max: PICTURES_MAX,
				}),
				"One picture, or several as a carousel.",
			),
		}),
		obj({ kind: lit("before-after"), before: obj(askedPicture), after: obj(askedPicture), caption: askedCaption }),
		obj({
			kind: lit("variants"),
			variants: described(
				arr(obj({ ...askedPicture, label: described(Caption, "Same words as the option it belongs to.") }), {
					min: 2,
					max: 4,
				}),
				"Alternatives beside each other.",
			),
			caption: askedCaption,
		}),
		Diff,
		Table,
	]),
	{ min: 1, max: 6 },
);
export type AskedAttachments = Static<typeof AskedAttachments>;

export const Attachments = arr(
	union([
		obj({
			kind: lit("pictures"),
			pictures: arr(obj({ ...keptPicture, caption: Caption }), { min: 1, max: PICTURES_MAX }),
		}),
		obj({ kind: lit("before-after"), before: obj(keptPicture), after: obj(keptPicture), caption: opt(Caption) }),
		obj({
			kind: lit("variants"),
			variants: arr(obj({ ...keptPicture, label: Caption }), { min: 2, max: 4 }),
			caption: opt(Caption),
		}),
		Diff,
		Table,
	]),
	{ min: 1, max: 6 },
);
export type Attachments = Static<typeof Attachments>;
export type Attachment = Attachments[number];

const PictureSchema = obj(keptPicture);
export type KeptPicture = Static<typeof PictureSchema>;

/** The pictures of `attachments`, in order. */
export function picturesOf(attachments: Attachments = []): readonly KeptPicture[] {
	return attachments.flatMap((each) => {
		if (each.kind === "pictures") return each.pictures;
		if (each.kind === "before-after") return [each.before, each.after];
		return each.kind === "variants" ? each.variants : [];
	});
}

/** A diff's lines by what they do; a unified diff's file header, before its first `@@`, is left out. */
export function diffLines(diff: string): readonly { readonly sign: "+" | "-" | " " | "@"; readonly text: string }[] {
	const lines = diff.replace(/\n$/, "").split(/\r?\n/);
	const first = lines.findIndex((line) => line.startsWith("@@"));
	const header =
		first > 0 &&
		lines.slice(0, first).every((line) => /^(diff |index |--- |\+\+\+ |\w+ (mode|file mode) )/.test(line));
	return (header ? lines.slice(first) : lines).map((line) => {
		if (line.startsWith("@@")) return { sign: "@", text: line };
		const sign = line[0];
		return sign === "+" || sign === "-" || sign === " " ? { sign, text: line.slice(1) } : { sign: " ", text: line };
	});
}

type Area = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

/** The room each mark takes. */
export function areasOf(marks: readonly Mark[] = []): readonly Area[] {
	return marks.map((mark) => {
		if (mark.kind === "area") return mark;
		if (mark.kind === "text") return { x: mark.x, y: mark.y, width: 0, height: 0 };
		const { from, to } = mark;
		return {
			x: Math.min(from.x, to.x),
			y: Math.min(from.y, to.y),
			width: Math.abs(from.x - to.x),
			height: Math.abs(from.y - to.y),
		};
	});
}

/**
 * The part of a `width` x `height` picture a card shows: all of it without `marks`, else they and a little around them.
 * At least 640 pixels wide where the picture is, so what is marked reads in place, and from 2:1 to 4:5 in shape, unless
 * what is marked is taller than that itself.
 */
export function viewAround({ width, height }: Pick<KeptPicture, "width" | "height">, marks: readonly Area[]): Area {
	if (marks.length === 0) return { x: 0, y: 0, width, height };
	const left = Math.min(...marks.map(({ x }) => x));
	const top = Math.min(...marks.map(({ y }) => y));
	const right = Math.max(...marks.map((mark) => mark.x + mark.width));
	const bottom = Math.max(...marks.map((mark) => mark.y + mark.height));
	const padded = (size: number) => size + 2 * Math.min(size / 4, 80);
	const tall = padded(bottom - top);
	const wide = Math.min(width, Math.max(padded(right - left), 640, (tall * 4) / 5));
	const shape = Math.max(1 / 2, Math.min(3 / 4, height / width));
	const view = { width: wide, height: Math.min(height, Math.max(tall, wide * shape)) };
	const within = (middle: number, size: number, all: number) => Math.max(0, Math.min(all - size, middle - size / 2));
	return {
		x: within((left + right) / 2, view.width, width),
		y: within((top + bottom) / 2, view.height, height),
		...view,
	};
}
