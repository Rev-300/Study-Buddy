// Protects against "zip bombs": a small .pptx/.docx whose contents unpack to hundreds of MB
// and would crash the server. Every entry is unpacked as a stream and counted, never held whole.
import JSZip from "jszip";
import { HttpError } from "../errors.js";

/** Total unpacked size allowed across all entries of one file. Real decks/docs are far below this. */
export const MAX_UNPACKED_BYTES = 200 * 1024 * 1024;
/** Largest single XML entry we will read into a string. */
export const MAX_XML_BYTES = 20 * 1024 * 1024;

const tooBig = () =>
  new HttpError(400, "This file unpacks to far more data than a normal document. It may be damaged or unsafe.");

/** Opens the zip and checks the real unpacked size of every entry (headers can lie, so we count). */
export async function openSafeZip(buffer: Buffer, notReadable: string): Promise<JSZip> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new HttpError(400, notReadable);
  }
  let total = 0;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const limit = /\.(xml|rels)$/i.test(entry.name) ? MAX_XML_BYTES : MAX_UNPACKED_BYTES;
    total += await countBytes(entry, Math.min(limit, MAX_UNPACKED_BYTES - total), notReadable);
  }
  return zip;
}

/** Unpacks one entry chunk by chunk, stopping as soon as it passes `limit` bytes. */
function countBytes(entry: JSZip.JSZipObject, limit: number, notReadable: string): Promise<number> {
  return new Promise((resolve, reject) => {
    let n = 0;
    let done = false;
    // internalStream is JSZip's chunked reader (not in its typings).
    const stream = (entry as unknown as { internalStream(t: string): ZipStream }).internalStream("uint8array");
    stream
      .on("data", (chunk: Uint8Array) => {
        n += chunk.length;
        if (n > limit && !done) {
          done = true;
          stream.pause();
          reject(tooBig());
        }
      })
      .on("error", () => {
        if (!done) {
          done = true;
          reject(new HttpError(400, notReadable));
        }
      })
      .on("end", () => {
        if (!done) {
          done = true;
          resolve(n);
        }
      })
      .resume();
  });
}

type ZipStream = {
  on(event: string, cb: (arg: never) => void): ZipStream;
  pause(): ZipStream;
  resume(): ZipStream;
};
