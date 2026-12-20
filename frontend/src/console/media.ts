/** The scene selector and server responses can only select bundled stills. */
export function stillAsset(frame: string) {
  switch (frame) {
    case "dawn":
      return "dawn.jpg";
    case "delhi":
      return "delhi.jpg";
    case "highway":
      return "highway.jpg";
    case "mist":
      return "mist.jpg";
    default:
      return undefined;
  }
}

/** Check the container before making a blob URL. The browser must still
 * decode the media and the original bytes must match any source manifest. */
export async function roadVideo(file: File) {
  const header = new DataView(await file.slice(0, 12).arrayBuffer());
  let type: string;
  if (header.byteLength >= 12 && header.getUint32(4) === 0x66747970) {
    type = "video/mp4"; // ISO base media file type box (ftyp)
  } else if (header.byteLength >= 8 && header.getUint32(0) === 0x1a45dfa3) {
    type = "video/webm"; // EBML header
  } else {
    throw Error("Choose an MP4 or WebM video.");
  }
  // Normalize the MIME type without loading the entire clip into memory.
  return new File([file], file.name, { type, lastModified: file.lastModified });
}

/** Check JPEG or PNG magic bytes before reading an uploaded photo. */
export async function roadPhoto(file: File) {
  if (file.size > 4400000) throw Error("Choose a JPEG or PNG below 4.4 MB.");
  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  let type: string;
  if (
    header.length >= 3 &&
    header[0] === 0xff &&
    header[1] === 0xd8 &&
    header[2] === 0xff
  ) {
    type = "image/jpeg";
  } else if (
    header.length >= 8 &&
    header[0] === 0x89 &&
    header[1] === 0x50 &&
    header[2] === 0x4e &&
    header[3] === 0x47 &&
    header[4] === 0x0d &&
    header[5] === 0x0a &&
    header[6] === 0x1a &&
    header[7] === 0x0a
  ) {
    type = "image/png";
  } else {
    throw Error("Choose a JPEG or PNG below 4.4 MB.");
  }
  return new File([file], file.name, { type, lastModified: file.lastModified });
}
