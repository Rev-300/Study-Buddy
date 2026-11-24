// Hand-built ZIP files whose entries can be huge when unpacked (zip bombs) without ever
// holding the unpacked data in memory: entry bodies are streamed through zlib.
import { once } from "node:events";
import zlib from "node:zlib";

export type Entry = { name: string; parts: () => Iterable<Buffer> };

async function deflate(parts: Iterable<Buffer>) {
  const d = zlib.createDeflateRaw({ level: 9 });
  const out: Buffer[] = [];
  d.on("data", (c: Buffer) => out.push(c));
  let crc = 0, size = 0;
  for (const p of parts) {
    crc = zlib.crc32(p, crc);
    size += p.length;
    if (!d.write(p)) await once(d, "drain");
  }
  d.end();
  await once(d, "end");
  return { data: Buffer.concat(out), crc, size };
}

export async function makeZip(entries: Entry[]): Promise<Buffer> {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const { data, crc, size } = await deflate(e.parts());
    const name = Buffer.from(e.name, "utf8");
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(8, 8);
    h.writeUInt16LE(0, 10); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(crc >>> 0, 14);
    h.writeUInt32LE(data.length, 18); h.writeUInt32LE(size, 22); h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0, 8); c.writeUInt16LE(8, 10);
    c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc >>> 0, 16); c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(size, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, name);
    local.push(h, name, data);
    offset += h.length + name.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}

/** prefix + `mb` megabytes of `fill` + suffix, yielded 1 MB at a time. */
export const padded = (prefix: string, mb: number, suffix: string, fill = " ") =>
  function* () {
    yield Buffer.from(prefix);
    // A whole number of `fill` repeats, so XML fills stay well-formed.
    const unit = Buffer.byteLength(fill);
    const block = Buffer.alloc(Math.floor((1024 * 1024) / unit) * unit, fill);
    for (let i = 0; i < mb; i++) yield block;
    yield Buffer.from(suffix);
  };

export const small = (text: string) => () => [Buffer.from(text, "utf8")];
