// Upload helpers for the notes tests: hand-built multipart bodies (so file names and
// field names can be anything) and tiny fixture builders (PDF, DOCX, PPTX) in memory.
import JSZip from "jszip";
import { api, type App } from "./app.ts";

export type Part = { field?: string; name?: string | null; data: Buffer | string; type?: string; rawHeader?: string };

/** Builds a multipart/form-data body by hand. `name: null` = a plain (non-file) field. */
export function multipart(parts: Part[]): { body: Buffer; contentType: string } {
  const boundary = "----sbTestBoundary" + Math.random().toString(16).slice(2);
  const chunks: Buffer[] = [];
  for (const p of parts) {
    const field = p.field ?? "file";
    const disp =
      p.rawHeader ??
      (p.name === null
        ? `Content-Disposition: form-data; name="${field}"`
        : `Content-Disposition: form-data; name="${field}"; filename="${p.name ?? "notes.txt"}"\r\nContent-Type: ${p.type ?? "application/octet-stream"}`);
    chunks.push(Buffer.from(`--${boundary}\r\n${disp}\r\n\r\n`, "utf8"));
    chunks.push(Buffer.isBuffer(p.data) ? p.data : Buffer.from(p.data, "utf8"));
    chunks.push(Buffer.from("\r\n"));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

/** POSTs parts to /api/courses/:id/notes. Network errors (reset by server) come back as status 0. */
export async function uploadParts(app: App, courseId: string, parts: Part[]) {
  const { body, contentType } = multipart(parts);
  try {
    const res = await fetch(`${app.base}/api/courses/${courseId}/notes`, {
      method: "POST",
      headers: { "Content-Type": contentType },
      body,
    });
    const text = await res.text();
    let data: any = text;
    try {
      data = JSON.parse(text);
    } catch {}
    return { status: res.status, data, headers: res.headers };
  } catch (err) {
    return { status: 0, data: { error: String((err as Error).cause ?? err) }, headers: new Headers() };
  }
}

export const upload = (app: App, courseId: string, name: string, data: Buffer | string) =>
  uploadParts(app, courseId, [{ name, data }]);

export async function newCourse(app: App, name = "Test course"): Promise<string> {
  const r = await api(app, "POST", "/api/courses", { name });
  if (r.status !== 201) throw new Error(`course create failed: ${r.status}`);
  return r.data.id;
}

/** Asserts-friendly check that a response is an `{ error: string }` JSON error. */
export const isJsonError = (r: { data: any }) =>
  r.data && typeof r.data === "object" && typeof r.data.error === "string" && r.data.error.length > 0;

/** Server still answers after something nasty. */
export async function stillAlive(app: App): Promise<boolean> {
  if (!app.alive()) return false;
  const r = await api(app, "GET", "/api/courses");
  return r.status === 200 && Array.isArray(r.data);
}

// ---------- in-memory fixtures ----------

/** Minimal valid PDF, one page per entry. `extraTrailer` lets tests inject e.g. an /Encrypt dict. */
export function makePdf(pages: string[], opts: { extraObjs?: string[]; extraTrailer?: string } = {}): Buffer {
  const objs: string[] = [];
  const kids = pages.map((_, i) => `${3 + i * 2} 0 R`).join(" ");
  objs.push("<< /Type /Catalog /Pages 2 0 R >>");
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  const font = 3 + pages.length * 2;
  pages.forEach((text, i) => {
    const lines = text.split("\n").map((l, j) => `BT /F1 12 Tf 72 ${720 - j * 16} Td (${l.replace(/[()\\]/g, "\\$&")}) Tj ET`);
    const stream = lines.join("\n");
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${4 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`);
  });
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  objs.push(...(opts.extraObjs ?? []));
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R ${opts.extraTrailer ?? ""}>>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** Number of the object makePdf gives to the first extra object. */
export const firstExtraObj = (pageCount: number) => 3 + pageCount * 2 + 1;

/** PPTX with one slide file per entry; `slideXml` overrides a slide's whole XML. */
export async function makePptx(slides: string[], opts: { slideXml?: Record<number, string>; noPresentation?: boolean } = {}) {
  const zip = new JSZip();
  const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  slides.forEach((t, i) => {
    const xml = opts.slideXml?.[i + 1] ?? `<?xml version="1.0"?><p:sld ${A}><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
    zip.file(`ppt/slides/slide${i + 1}.xml`, xml);
  });
  if (!opts.noPresentation) {
    zip.file("ppt/_rels/presentation.xml.rels", `<Relationships>${slides.map((_, i) => `<Relationship Id="rId${i + 10}" Target="slides/slide${i + 1}.xml"/>`).join("")}</Relationships>`);
    zip.file("ppt/presentation.xml", `<p:presentation xmlns:r="r"><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 10}"/>`).join("")}</p:sldIdLst></p:presentation>`);
  }
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 9 } });
}

/** DOCX built from raw <w:body> XML (paragraphs). */
export async function makeDocx(bodyXml: string): Promise<Buffer> {
  const zip = new JSZip();
  const RELS = (x: string) => `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${x}</Relationships>`;
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file("_rels/.rels", RELS(`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>`));
  zip.file("word/_rels/document.xml.rels", RELS(`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`));
  zip.file("word/styles.xml", `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${[1, 2, 3, 4]
    .map((n) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/></w:style>`)
    .join("")}</w:styles>`);
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${bodyXml}</w:body></w:document>`);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 9 } });
}

export const para = (text: string, style?: string) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
