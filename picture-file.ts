// A picture file's type and size, read from its first bytes: what it is, whatever its name says. Not SVG: that is a
// document.

export type PictureFile = { readonly mime: string; readonly width: number; readonly height: number };

/** What `bytes` are, or `undefined` for no PNG, JPEG, WebP or GIF. */
export function pictureFile(bytes: Uint8Array): PictureFile | undefined {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const text = (at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));
	try {
		if (text(1, 3) === "PNG" && text(12, 4) === "IHDR") return sized("png", view.getUint32(16), view.getUint32(20));
		if (text(0, 4) === "GIF8") return sized("gif", view.getUint16(6, true), view.getUint16(8, true));
		if (text(0, 4) === "RIFF" && text(8, 4) === "WEBP") return webp(view, text(12, 4));
		if (view.getUint16(0) === 0xffd8) return jpeg(view);
	} catch (error) {
		// Cut short: no picture.
		if (!(error instanceof RangeError)) throw error;
	}
	return undefined;
}

function sized(type: string, width: number, height: number): PictureFile | undefined {
	return width > 0 && height > 0 ? { mime: `image/${type}`, width, height } : undefined;
}

function webp(view: DataView, chunk: string): PictureFile | undefined {
	if (chunk === "VP8X") {
		const side = (at: number) => 1 + view.getUint16(at, true) + (view.getUint8(at + 2) << 16);
		return sized("webp", side(24), side(27));
	}
	if (chunk === "VP8L") {
		const bits = view.getUint32(21, true);
		return sized("webp", 1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff));
	}
	if (chunk === "VP8 ") return sized("webp", view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
	return undefined;
}

/** Walks a JPEG's segments to the frame header; a photo stored on its side (EXIF 5 to 8) shows turned. */
function jpeg(view: DataView): PictureFile | undefined {
	let turned = false;
	for (let at = 2; ; ) {
		if (view.getUint8(at) !== 0xff) return undefined;
		const marker = view.getUint8(at + 1);
		if (marker === 0xff) {
			at += 1;
			continue;
		}
		if (marker === 0xe1) turned = orientation(view, at + 4) > 4;
		// The frame headers, without the tables that share their range.
		if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
			const [height, width] = [view.getUint16(at + 5), view.getUint16(at + 7)];
			return turned ? sized("jpeg", height, width) : sized("jpeg", width, height);
		}
		at += 2 + view.getUint16(at + 2);
	}
}

/** The EXIF orientation of the segment whose content starts at `at`; 1 (upright) without one. */
function orientation(view: DataView, at: number): number {
	if (view.getUint32(at) !== 0x45786966) return 1;
	const tiff = at + 6;
	const little = view.getUint16(tiff) === 0x4949;
	const table = tiff + view.getUint32(tiff + 4, little);
	const count = view.getUint16(table, little);
	for (let entry = 0; entry < count; entry++) {
		const field = table + 2 + entry * 12;
		if (view.getUint16(field, little) === 0x0112) return view.getUint16(field + 8, little);
	}
	return 1;
}
