// Generates small test files for the parsers in server/tests/fixtures/.
// Run: npx tsx scripts/make-fixtures.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "tests", "fixtures");
fs.mkdirSync(OUT, { recursive: true });
const write = (name: string, data: Buffer | string) => fs.writeFileSync(path.join(OUT, name), data);

/** A valid PDF with one text page per entry (empty string = a page with no text, like a scan). */
function pdf(pages: string[]): Buffer {
  const objs: string[] = [];
  const kids = pages.map((_, i) => `${3 + i * 2} 0 R`).join(" ");
  objs.push("<< /Type /Catalog /Pages 2 0 R >>");
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  const font = 3 + pages.length * 2;
  pages.forEach((text, i) => {
    const lines = text.split("\n").map((l, j) => `BT /F1 12 Tf 72 ${720 - j * 16} Td (${l.replace(/[()\\]/g, "\\$&")}) Tj ET`);
    const stream = lines.join("\n");
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${4 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  });
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const CT = (overrides: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides}</Types>`;
const REL = (id: string, type: string, target: string) =>
  `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
const RELS = (items: string) => `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items}</Relationships>`;

async function docx(paras: { style?: string; text: string }[]): Promise<Buffer> {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", CT('<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'));
  zip.file("_rels/.rels", RELS(REL("rId1", "officeDocument", "word/document.xml")));
  zip.file("word/_rels/document.xml.rels", RELS(REL("rId1", "styles", "styles.xml")));
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  zip.file("word/styles.xml", `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}>${[1, 2]
    .map((n) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/></w:style>`)
    .join("")}</w:styles>`);
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = paras
    .map((p) => `<w:p>${p.style ? `<w:pPr><w:pStyle w:val="${p.style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${esc(p.text)}</w:t></w:r></w:p>`)
    .join("");
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${body}</w:body></w:document>`);
  return zip.generateAsync({ type: "nodebuffer" });
}

/** PPTX whose slide FILES are numbered 1..n but shown in `order` (file numbers). */
async function pptx(slides: string[][], order?: number[]): Promise<Buffer> {
  const zip = new JSZip();
  const n = slides.length;
  const show = order ?? slides.map((_, i) => i + 1);
  zip.file("[Content_Types].xml", CT('<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'));
  zip.file("_rels/.rels", RELS(REL("rId1", "officeDocument", "ppt/presentation.xml")));
  zip.file("ppt/_rels/presentation.xml.rels", RELS(slides.map((_, i) => REL(`rId${i + 10}`, "slide", `slides/slide${i + 1}.xml`)).join("")));
  zip.file("ppt/presentation.xml", `<?xml version="1.0" encoding="UTF-8"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst>${show
    .map((f, i) => `<p:sldId id="${256 + i}" r:id="rId${f + 9}"/>`)
    .join("")}</p:sldIdLst></p:presentation>`);
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  slides.forEach((paras, i) => {
    const body = paras.map((t) => `<a:p><a:r><a:t>${esc(t)}</a:t></a:r></a:p>`).join("");
    zip.file(`ppt/slides/slide${i + 1}.xml`, `<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody>${body}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`);
  });
  if (n === 0) zip.file("ppt/slides/.keep", "");
  return zip.generateAsync({ type: "nodebuffer" });
}

write("lecture3.pdf", pdf([
  "Lecture 3: Training neural networks\nBackpropagation applies the chain rule backwards.",
  "The learning rate controls the size of each weight update.\nToo high diverges; too low is slow.",
  "Overfitting: the model memorises training data.\nRegularisation & dropout help.",
]));
write("scanned.pdf", pdf(["", ""]));
write("broken.pdf", "%PDF-1.4\nthis is not really a pdf\n");
write("notes.docx", await docx([
  { text: "Course intro before any heading." },
  { style: "Heading1", text: "Perceptrons" },
  { text: "A perceptron outputs 1 if the weighted sum plus bias is above zero." },
  { text: "It cannot learn XOR & other non-linear functions." },
  { style: "Heading2", text: "Activation functions" },
  { text: "ReLU, sigmoid and tanh add non-linearity." },
]));
write("week2-slides.pptx", await pptx(
  Array.from({ length: 11 }, (_, i) => [`Slide file ${i + 1} title`, `Point A on file ${i + 1} & <stuff>`]),
  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
));
write("reordered.pptx", await pptx([["Shown third"], ["Shown first"], ["Shown second"]], [2, 3, 1]));
write("summary.md", "# Week 1\nNeurons and **weights**.\n\n## Week 2\nGradient descent.\n");
write("plain.txt", Array.from({ length: 85 }, (_, i) => `Line ${i + 1} about AI.`).join("\n"));
write("archive.zip", await new JSZip().file("a.txt", "hi").generateAsync({ type: "nodebuffer" }));
write("empty.txt", "");
console.log("fixtures written to", OUT);
