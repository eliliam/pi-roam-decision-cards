// Where the words of a picture's marks stand: each beside its mark, inside what is seen, clear of the marked areas and of
// each other as far as there is room.

export type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

export type Point = { readonly x: number; readonly y: number };

/**
 * A label of a size, for a mark in `at`; `over`: it stands on its mark (a text's place). `from`: it stands where an arrow
 * starts, on the side away from that point, so the arrow leaves it and never crosses it.
 */
export type Label = {
	readonly width: number;
	readonly height: number;
	readonly at: Box;
	readonly over?: boolean;
	readonly from?: Point;
};

/** What an arrow points at: a little around its tip and beyond it, where the thing itself is. */
export function targetOf(from: Point, to: Point): Box {
	const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
	const ahead = (away: number) => ({
		x: to.x + ((to.x - from.x) * away) / length,
		y: to.y + ((to.y - from.y) * away) / length,
	});
	const { x, y } = ahead(8);
	return { x: x - 20, y: y - 16, width: 40, height: 32 };
}

/** An arrow's line, for labels to keep off: points along it. */
export function lineOf(from: Point, to: Point): readonly Point[] {
	const steps = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / 8));
	return Array.from({ length: steps }, (_, at) => ({
		x: from.x + ((to.x - from.x) * (at + 0.5)) / steps,
		y: from.y + ((to.y - from.y) * (at + 0.5)) / steps,
	}));
}

const GAP = 6;

/** The place of each label's top left, in `labels`' order, within `view`. */
export function placeLabels(
	labels: readonly Label[],
	view: Box,
	keepClear: readonly Box[],
	lines: readonly Point[] = [],
): readonly Pick<Box, "x" | "y">[] {
	const placed = new Map<Label, Box>();
	// First those with a place of their own; an area has room on every side.
	for (const label of labels.toSorted((a, b) => Number(isFixed(b)) - Number(isFixed(a)))) {
		const { width, height, at, over, from } = label;
		const [left, right] = [at.x - width - GAP, at.x + at.width + GAP];
		const [above, below] = [at.y - height - GAP, at.y + at.height + GAP];
		const [middleX, middleY] = [at.x + (at.width - width) / 2, at.y + (at.height - height) / 2];
		const end = at.x + at.width - width;
		// The nearest first: of two as clear, the earlier wins.
		const places = [
			...(over ? [[middleX, middleY] as const] : []),
			...(from === undefined ? [] : awayFrom(from, at, width, height)),
			// A line of text has more room after it than above it.
			...(!over && from === undefined && at.height < 2 * height ? [[right, middleY] as const] : []),
			[at.x, above],
			[at.x, below],
			[end, above],
			[end, below],
			[right, middleY],
			[left, middleY],
			[middleX, above],
			[middleX, below],
		] as const;
		let best: Box | undefined;
		let least = Number.POSITIVE_INFINITY;
		for (const [x, y] of places) {
			const box = {
				x: Math.max(view.x, Math.min(view.x + view.width - width, x)),
				y: Math.max(view.y, Math.min(view.y + view.height - height, y)),
				width,
				height,
			};
			// Over another label neither reads; over what is marked, that doesn't.
			const cost =
				4 * sum([...placed.values()].map((other) => shared(box, other))) +
				2 * sum(keepClear.map((other) => shared(box, other))) +
				60 * lines.filter((point) => holds(box, point)).length +
				Math.abs(box.x - x) +
				Math.abs(box.y - y);
			if (cost < least) [best, least] = [box, cost];
		}
		placed.set(label, best!);
	}
	return labels.map((label) => {
		const { x, y } = placed.get(label)!;
		return { x, y };
	});
}

const isFixed = ({ over, from }: Label) => over === true || from !== undefined;

/** Where a label ends an arrow that starts in `at` and points at `to`: beyond its start, first along its longer way. */
function awayFrom(to: Point, at: Box, width: number, height: number): readonly (readonly [number, number])[] {
	const beside = [to.x < at.x ? at.x : at.x - width, at.y - height / 2] as const;
	const beyond = [at.x - width / 2, to.y < at.y ? at.y : at.y - height] as const;
	return Math.abs(to.x - at.x) > Math.abs(to.y - at.y) ? [beside, beyond] : [beyond, beside];
}

const holds = (box: Box, { x, y }: Point) => x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height;

const sum = (values: readonly number[]) => values.reduce((all, value) => all + value, 0);

/** The area two boxes share. */
function shared(a: Box, b: Box): number {
	const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
	const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
	return width > 0 && height > 0 ? width * height : 0;
}
