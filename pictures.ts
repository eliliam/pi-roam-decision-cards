// Keeps the pictures of a card about to be sent: read from the conversation's machine, checked, and copied to the server,
// so the card shows what was asked about even when a file changes or goes. One that can't be kept refuses the card, with
// the reason for the agent: nobody gets a card with a picture missing.

import { createHash } from "node:crypto";
import { type Context, invalid, lastName } from "@earendil-works/pi-roam/v1";
import { chord, type ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { type AskedAttachments, type Attachments, areasOf, type KeptPicture } from "./attachments.ts";
import { PICTURE_BYTES_MAX, SessionPictures } from "./own.ts";
import { pictureFile } from "./picture-file.ts";

type AskedPicture = { readonly path: string; readonly marks?: KeptPicture["marks"] };

/** `attachments` with each picture file kept and replaced by its copy. */
export async function keptAttachments(
	attachments: AskedAttachments,
	env: ExecutionEnv | undefined,
	context: Context,
): Promise<Attachments> {
	const keep = (picture: AskedPicture) => keptPicture(picture, env, context);
	const kept: Attachments = [];
	// One file at a time: a card's pictures never fill the memory together.
	for (const each of attachments) {
		if (each.kind === "pictures") {
			const pictures = [];
			for (const { caption, ...picture } of each.pictures) pictures.push({ ...(await keep(picture)), caption });
			kept.push({ ...each, pictures });
		} else if (each.kind === "before-after") {
			kept.push({ ...each, before: await keep(each.before), after: await keep(each.after) });
		} else if (each.kind === "variants") {
			const variants = [];
			for (const { label, ...picture } of each.variants) variants.push({ ...(await keep(picture)), label });
			kept.push({ ...each, variants });
		} else {
			if (each.kind === "table" && each.rows.some((row) => row.length !== each.columns.length))
				throw invalid("args", `The table has ${each.columns.length} columns, so every row needs that many cells.`);
			kept.push(each);
		}
	}
	return kept;
}

async function keptPicture(
	{ path, marks }: AskedPicture,
	env: ExecutionEnv | undefined,
	context: Context,
): Promise<KeptPicture> {
	const refused = (why: string) => invalid("args", `The card was not sent. "${path}" ${why}`);
	if (env === undefined) throw refused("can't be read: this conversation works on no machine.");
	const info = await env.fileInfo(path, context);
	if (!info.ok) throw refused(`can't be read: ${info.error.message}`);
	if (info.value.size > PICTURE_BYTES_MAX) throw refused("is larger than 5 MB. Crop or shrink it.");
	const read = await env.readBinaryFile(path, context);
	if (!read.ok) throw refused(`can't be read: ${read.error.message}`);
	const file = pictureFile(read.value);
	if (file === undefined) throw refused("is not a PNG, JPEG, WebP or GIF.");
	const { mime, width, height } = file;
	if (areasOf(marks).some((area) => area.x + area.width > width || area.y + area.height > height))
		throw refused(`is ${width} x ${height} pixels, and a mark reaches outside.`);
	// Named by its content: sent again, it is the same copy.
	const picture = createHash("sha256").update(read.value).digest("hex");
	await chord(
		async (ctx) => (await ctx.get(SessionPictures, {})).keep({ picture, mime, bytes: read.value }, ctx),
		context,
	);
	return { picture, name: lastName(path).slice(0, 255), width, height, ...(marks === undefined ? {} : { marks }) };
}
