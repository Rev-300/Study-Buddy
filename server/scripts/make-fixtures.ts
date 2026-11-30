// Generates small test files for the parsers in server/tests/fixtures/.
// Run: npx tsx scripts/make-fixtures.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { docx, pdf, pptx } from "./lib/docs.js";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "tests", "fixtures");
fs.mkdirSync(OUT, { recursive: true });
const write = (name: string, data: Buffer | string) => fs.writeFileSync(path.join(OUT, name), data);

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
