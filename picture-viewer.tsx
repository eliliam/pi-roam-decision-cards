// Pictures full screen, whole, with their marks unless hidden, as a sheet: Back closes it. A card's belongs to the page
// (`PageViewer`), as Pi takes a card's form away while it reconnects; View decision has its own inside its sheet, so the
// two stack.

import { IconButton, ImageViewer, type ImageViewerHandle, type ImageViewerItem } from "@earendil-works/elanor-react";
import { DownloadIcon, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, use, useId, useState } from "react";
import styles from "./attachments.module.css";
import type { KeptPicture } from "./attachments.ts";
import markup from "./markup.module.css";
import { MarksSwitch, Markup, useMarksShown, wordsOf } from "./markup.tsx";
import { messages } from "./messages.ts";
import { useKept } from "./use-pictures.ts";

/** A picture as the viewer shows it; `keys`: every picture it opened with, kept while it is open. */
export type ViewedPicture = ImageViewerItem & {
	readonly keys: string;
	readonly marks?: KeptPicture["marks"];
	/** Whether any picture it opened with has marks. */
	readonly switched: boolean;
};

const pageHandle = ImageViewer.createHandle<ViewedPicture>();

/** The viewer pictures open in: the page's, unless a sheet around them has its own. */
const ViewerHandle = createContext<ImageViewerHandle<ViewedPicture>>(pageHandle);

export const useViewerHandle = () => use(ViewerHandle);

/** The page's viewer, for the page's life (`pageHold`). */
export function PageViewer() {
	return <Viewer handle={pageHandle} />;
}

/** `children` with a viewer of their own. */
export function OwnViewer({ children }: { readonly children: ReactNode }) {
	const [handle] = useState(() => ImageViewer.createHandle<ViewedPicture>());
	return (
		<ViewerHandle value={handle}>
			{children}
			<Viewer handle={handle} />
		</ViewerHandle>
	);
}

function Viewer({ handle }: { readonly handle: ImageViewerHandle<ViewedPicture> }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const words = useId();
	return (
		<ImageViewer.Root
			handle={handle}
			open={sheet.isOpen("picture")}
			onOpenChange={(open) => (open ? sheet.open("picture") : sheet.close())}
		>
			<ImageViewer.Popup
				aria-describedby={words}
				className={styles.viewer}
				label={(index, count) => t("pictureOf", index + 1, count)}
				zoom={{}}
				data-decision-viewer=""
			>
				<Shown />
				<MarkWords id={words} />
				<ViewerName />
				<ImageViewer.Actions aria-label={t("pictureActions")}>
					<SavePicture />
				</ImageViewer.Actions>
				<ViewerMarks />
				<ImageViewer.Close aria-label={t("closePicture")} />
				<ImageViewer.Previous aria-label={t("previousPicture")} />
				<ImageViewer.Next aria-label={t("nextPicture")} />
			</ImageViewer.Popup>
		</ImageViewer.Root>
	);
}

/** The pictures, their marks over them. */
function Shown() {
	const { picture: current } = ImageViewer.usePicture<ViewedPicture>();
	const marked = useMarksShown(current.keys);
	return (
		<ImageViewer.Picture<ViewedPicture>
			renderItem={(picture) =>
				picture.marks && (
					<div className={markup.full}>
						<img alt="" src={picture.src} draggable={false} />
						{marked && (
							<Markup picture={picture} view={{ x: 0, y: 0, width: picture.width, height: picture.height }} />
						)}
					</div>
				)
			}
		/>
	);
}

/** What the marks on the picture say, for who can't see them. */
function MarkWords({ id }: { readonly id: string }) {
	const { t } = useMessages(messages);
	const { picture } = ImageViewer.usePicture<ViewedPicture>();
	const marked = useMarksShown(picture.keys);
	return (
		<p id={id} className={markup.unseen} aria-live="polite">
			{marked && picture.marks && t("marks", wordsOf(picture.marks))}
		</p>
	);
}

function ViewerMarks() {
	const { picture } = ImageViewer.usePicture<ViewedPicture>();
	return picture.switched && <MarksSwitch gallery={picture.keys} unmarked={picture.marks === undefined} />;
}

/** Which one is shown: Before and After look alike. */
function ViewerName() {
	const { picture } = ImageViewer.usePicture<ViewedPicture>();
	useKept(picture.keys);
	return (
		<ImageViewer.Count className={styles.viewerName}>
			{(index, count) => (
				<>
					<span>{picture.alt}</span>
					<span>{`${index + 1}/${count}`}</span>
				</>
			)}
		</ImageViewer.Count>
	);
}

/** Saves the picture from its loaded copy: the page may not fetch it by its address. */
function SavePicture() {
	const { t } = useMessages(messages);
	const { picture } = ImageViewer.usePicture<ViewedPicture>();
	const save = () => {
		const link = document.createElement("a");
		link.href = picture.src;
		link.download = picture.filename ?? "";
		link.click();
	};
	return (
		<IconButton aria-label={t("savePicture")} onClick={save}>
			<DownloadIcon />
		</IconButton>
	);
}
