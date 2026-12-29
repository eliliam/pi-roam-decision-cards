// The marks on a picture: areas outlined and the rest dimmed, arrows, and their words. Drawn over it, never into it, in
// colors of their own: a picture is as light or dark as it is, whatever the page's theme.

import { Tooltip } from "@earendil-works/elanor-react";
import { useMessages, VisibilityIcon, VisibilityOffIcon } from "@earendil-works/pi-roam/v1/web";
import { useId, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { areasOf, type KeptPicture, type Mark } from "./attachments.ts";
import styles from "./markup.module.css";
import { messages } from "./messages.ts";
import { type Box, lineOf, type Point, placeLabels, targetOf } from "./place-labels.ts";

/** Fills the picture's box; `view`: the part of it that is seen, in its own pixels. */
export function Markup({
	picture: { width, height, marks = [] },
	view,
	corner = false,
}: {
	readonly picture: Pick<KeptPicture, "width" | "height" | "marks">;
	readonly view: Box;
	/** Whether the switch stands in its bottom right corner: no label goes there. */
	readonly corner?: boolean;
}) {
	const mask = useId();
	const areas = marks.filter((mark) => mark.kind === "area");
	return (
		<span className={styles.markup} data-decision-marks="" aria-hidden="true">
			<svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="presentation">
				{areas.length > 0 && (
					<>
						<mask id={mask}>
							<rect width={width} height={height} fill="#fff" />
							{areas.map((area) => (
								<rect
									key={keyOf(area)}
									x={area.x}
									y={area.y}
									width={area.width}
									height={area.height}
									fill="#000"
								/>
							))}
						</mask>
						<rect className={styles.dim} width={width} height={height} mask={`url(#${mask})`} />
					</>
				)}
				{/* Dark under light: seen on any picture. */}
				{[styles.halo, styles.line].map((layer) => (
					<g key={layer} className={layer}>
						{marks.map((mark) =>
							mark.kind === "area" ? (
								<rect key={keyOf(mark)} x={mark.x} y={mark.y} width={mark.width} height={mark.height} />
							) : mark.kind === "arrow" ? (
								<line
									data-arrow=""
									key={keyOf(mark)}
									x1={mark.from.x}
									y1={mark.from.y}
									x2={mark.to.x}
									y2={mark.to.y}
								/>
							) : null,
						)}
					</g>
				))}
			</svg>
			{marks.map(
				(mark) =>
					mark.kind === "arrow" && (
						<svg
							key={keyOf(mark)}
							className={styles.head}
							viewBox="0 0 16 16"
							role="presentation"
							style={{
								left: `${(100 * mark.to.x) / width}%`,
								top: `${(100 * mark.to.y) / height}%`,
								rotate: `${Math.atan2(mark.to.y - mark.from.y, mark.to.x - mark.from.x)}rad`,
							}}
						>
							<path d="M1 2 16 8 1 14Z" />
						</svg>
					),
			)}
			<Labels marks={marks} width={width} view={view} corner={corner} />
		</span>
	);
}

/** How far the viewer around `element` is zoomed in; 1 on a card. */
function zoomOf(element: Element): number {
	const zoom = getComputedStyle(element).getPropertyValue("--image-viewer-zoom");
	return Number(/scale\(([\d.]+)\)/.exec(zoom)?.[1] ?? 1) || 1;
}

const spot = ({ x, y }: Point): Box => ({ x, y, width: 0, height: 0 });

const keyOf = (mark: Mark) => JSON.stringify(mark);

/** The marks' words, placed once their size is known and again whenever the picture's changes. */
function Labels({
	marks,
	width,
	view,
	corner,
}: {
	readonly marks: readonly Mark[];
	readonly width: number;
	readonly view: Box;
	readonly corner: boolean;
}) {
	const layer = useRef<HTMLSpanElement>(null);
	const shape = JSON.stringify({ marks, width, view, corner });
	useLayoutEffect(() => {
		const element = layer.current;
		if (element === null) return;
		const { marks, width, view, corner } = JSON.parse(shape) as Parameters<typeof Labels>[0];
		const place = () => {
			// Laid out, not as shown: a zoom scales the labels with the picture.
			const scale = element.offsetWidth / width;
			if (scale === 0) return;
			// Full screen zooms the picture; its marks keep their size, so zooming in uncovers what they stand on.
			const zoom = zoomOf(element);
			const markup = element.parentElement!;
			markup.style.setProperty("--zoom", String(zoom));
			// Each line ends under its head, whose tip is on the spot.
			const arrows = marks.filter((mark) => mark.kind === "arrow");
			for (const [at, line] of markup.querySelectorAll("[data-arrow]").entries()) {
				const { from, to } = arrows[at % arrows.length]!;
				const length = Math.hypot(to.x - from.x, to.y - from.y);
				const kept = Math.max(0, 1 - 12 / (scale * zoom) / length);
				line.setAttribute("x2", String(from.x + (to.x - from.x) * kept));
				line.setAttribute("y2", String(from.y + (to.y - from.y) * kept));
			}
			// In pixels as they are seen, so room and distances mean the same at every zoom.
			const pixels = scale * zoom;
			const seen = (box: Box): Box => ({
				x: box.x * pixels,
				y: box.y * pixels,
				width: box.width * pixels,
				height: box.height * pixels,
			});
			const window = seen(view);
			element.style.setProperty("--seen", `${view.width * scale}px`);
			const labels = marks
				.filter((mark) => mark.text !== undefined)
				.map((mark, at) => {
					const { offsetWidth: width, offsetHeight: height } = element.children[at] as HTMLElement;
					if (mark.kind === "arrow")
						return { width, height, at: seen(spot(mark.from)), from: seen(spot(mark.to)) };
					return { width, height, at: seen(areasOf([mark])[0]!), over: mark.kind === "text" };
				});
			const keepClear = marks.flatMap((mark) => {
				if (mark.kind === "text") return [];
				return mark.kind === "area" ? seen(mark) : targetOf(seen(spot(mark.from)), seen(spot(mark.to)));
			});
			const [right, bottom] = [window.x + window.width, window.y + window.height];
			if (corner) keepClear.push({ x: right - 52, y: bottom - 52, width: 52, height: 52 });
			const paths = arrows.flatMap(({ from, to }) => lineOf(seen(spot(from)), seen(spot(to))));
			const inset = { x: window.x + 4, y: window.y + 4, width: window.width - 8, height: window.height - 8 };
			for (const [at, { x, y }] of placeLabels(labels, inset, keepClear, paths).entries())
				Object.assign((element.children[at] as HTMLElement).style, { left: `${x / zoom}px`, top: `${y / zoom}px` });
		};
		place();
		const watch = new ResizeObserver(place);
		watch.observe(element);
		// The viewer says its zoom in a style above.
		const viewer = element.closest("[data-decision-viewer]");
		let last = zoomOf(element);
		const zoomed = new MutationObserver(() => {
			const now = zoomOf(element);
			if (now === last) return;
			last = now;
			place();
		});
		if (viewer !== null) zoomed.observe(viewer, { attributes: true, attributeFilter: ["style"], subtree: true });
		return () => {
			watch.disconnect();
			zoomed.disconnect();
		};
	}, [shape]);
	return (
		<span ref={layer} className={styles.labels}>
			{marks.map(
				(mark) =>
					mark.text !== undefined && (
						<span key={keyOf(mark)} className={styles.label}>
							{mark.text}
						</span>
					),
			)}
		</span>
	);
}

/** What the marks say, for who can't see them. */
export const wordsOf = (marks: readonly Mark[]) => marks.flatMap(({ text }) => text ?? []).join("; ");

// The pictures whose marks are hidden, by what opens them together: a card's and its full screen agree.
const hidden = new Set<string>();
const watchers = new Set<() => void>();

function watch(changed: () => void): () => void {
	watchers.add(changed);
	return () => watchers.delete(changed);
}

export function useMarksShown(gallery: string): boolean {
	return useSyncExternalStore(watch, () => !hidden.has(gallery));
}

/**
 * Hides and shows the marks of `gallery`: an eye, open while they show, over the bottom right corner of what it stands in,
 * always there and nowhere else. `of`: the picture's name, where several have an eye. `unmarked`: the picture shown has no
 * marks, of several that do.
 */
export function MarksSwitch({
	gallery,
	of,
	unmarked = false,
}: {
	readonly gallery: string;
	readonly of?: string | undefined;
	readonly unmarked?: boolean;
}) {
	const { t } = useMessages(messages);
	const shown = useMarksShown(gallery);
	const name = t(unmarked ? "noMarks" : shown ? "hideMarks" : "showMarks");
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<button
						type="button"
						aria-label={of === undefined ? name : `${name}: ${of}`}
						aria-disabled={unmarked}
						className={styles.switch}
						data-decision-marks-switch=""
						onClick={() => {
							if (unmarked) return;
							if (shown) hidden.add(gallery);
							else hidden.delete(gallery);
							for (const changed of watchers) changed();
						}}
					/>
				}
			>
				{shown ? <VisibilityIcon /> : <VisibilityOffIcon />}
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup>{name}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
