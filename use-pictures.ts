// The cards' pictures in the page: each asked once through its card and shown from memory (the page's policy lets an image
// load no address that needs a sign-in). They belong to the page, not to who shows them: Pi takes a card's form away
// while it reconnects, and a picture let go is kept a while longer, so nothing loads twice or goes blank.

import { type RequestId, reportError } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { CardPictures } from "./own.ts";

/** How long a picture no one shows is kept. */
const KEPT_MS = 60_000;

/** `again`: it failed before. */
type Entry = {
	again?: boolean;
	state: "new" | "loading" | "failed" | "loaded";
	source: string;
	holds: number;
	timer?: number;
};

const entries = new Map<string, Entry>();
const watchers = new Set<() => void>();
let version = 0;

function changed(): void {
	version += 1;
	for (const watcher of watchers) watcher();
}

function subscribe(watcher: () => void): () => void {
	watchers.add(watcher);
	return () => watchers.delete(watcher);
}

/** A picture's place in the page: its card and its id. */
export const pictureKey = (request: RequestId, picture: string) => `${request} ${picture}`;

/** Holds the pictures of `keys`; answers the release. */
function hold(keys: readonly string[]): () => void {
	for (const key of keys) {
		const entry = entries.get(key) ?? { state: "new", source: "", holds: 0 };
		window.clearTimeout(entry.timer);
		entry.holds += 1;
		entries.set(key, entry);
	}
	return () => {
		for (const key of keys) {
			const entry = entries.get(key)!;
			entry.holds -= 1;
			if (entry.holds > 0) continue;
			entry.timer = window.setTimeout(() => {
				URL.revokeObjectURL(entry.source);
				entries.delete(key);
			}, KEPT_MS);
		}
	};
}

/** Keeps the pictures of `keys` (joined by a line break) while the component is there. */
export function useKept(keys: string): void {
	useEffect(() => hold(keys.split("\n")), [keys]);
}

export type LoadedPictures = {
	/**
	 * A picture's address in the page once it is there; else whether it is on its way, failed, asked again after that, or
	 * can't be asked for now.
	 */
	readonly of: (picture: string) => {
		readonly source?: string;
		readonly state: "loaded" | "loading" | "failed" | "retrying" | "lost";
	};
	/** Asks again for one that failed. */
	readonly retry: (picture: string) => void;
};

export function usePictures(request: RequestId, pictures: readonly string[]): LoadedPictures {
	const held = useHeld(CardPictures, {}, []);
	const reader = held.kind === "ready" ? held.held : undefined;
	const lost = held.kind === "failed" || held.kind === "unavailable";
	const action = useAction(reader);
	useSyncExternalStore(subscribe, () => version);
	const names = [...new Set(pictures)].join("\n");
	const load = async (picture: string) => {
		const entry = entries.get(pictureKey(request, picture));
		if (reader === undefined || entry === undefined || entry.state === "loaded" || entry.state === "loading") return;
		entry.state = "loading";
		changed();
		const read = await action.overlap((ctx) => reader.plain.read({ request, picture }, ctx));
		if (read.kind === "done") {
			const bytes = read.value.bytes as Uint8Array<ArrayBuffer>;
			entry.source = URL.createObjectURL(new Blob([bytes], { type: read.value.mime }));
			entry.state = "loaded";
		} else {
			entry.state = "failed";
			entry.again = true;
			reportError("decision cards: a picture's bytes", read.error);
		}
		changed();
	};
	const loadNow = useEffectEvent(load);
	useKept(pictures.map((picture) => pictureKey(request, picture)).join("\n"));
	const ready = reader !== undefined;
	// Again once the connection is back: only what isn't there or on its way is asked.
	// biome-ignore lint/correctness/useExhaustiveDependencies: another card asks for its own
	useEffect(() => {
		if (!ready) return;
		for (const picture of names.split("\n")) void loadNow(picture);
	}, [ready, request, names]);
	return {
		of: (picture) => {
			const entry = entries.get(pictureKey(request, picture));
			if (entry?.state === "loaded") return { source: entry.source, state: "loaded" };
			if (lost) return { state: "lost" };
			if (entry?.state === "loading" && entry.again) return { state: "retrying" };
			return { state: entry?.state === "failed" ? "failed" : "loading" };
		},
		retry: (picture) => void load(picture),
	};
}
