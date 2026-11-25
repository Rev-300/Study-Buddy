// Every prompt the app sends to the model lives here (AGENTS.md).
import type { LlmMessage } from "./llm.js";
import type { Chunk, Location, Message } from "./types.js";

/** Citation tag for a location, e.g. [lecture3.pdf p.12], [week2.pptx slide 4], [notes.docx §Intro]. */
export function citeTag(fileName: string, loc: Location): string {
  const where =
    loc.kind === "page" ? `p.${loc.value}` : loc.kind === "slide" ? `slide ${loc.value}` : loc.kind === "lines" ? `lines ${loc.value}` : `§${loc.value}`;
  return `[${fileName} ${where}]`;
}

export const NOT_COVERED = "Your notes for this course don't cover that.";

export const answerSystem = `You are Study Buddy, a study helper for a university student.
Answer ONLY from the note excerpts in the user's message. Never add facts from outside the excerpts.
Rules:
- Use every excerpt that is relevant, even if it only states a fact without explaining it. Saying what the notes state IS an answer.
- Cite every claim with the exact tag shown above the excerpt it came from, e.g. [lecture3.pdf p.12]. Copy tags exactly; never invent one.
- If the notes answer only part of the question, answer that part with citations, then say in one sentence what the notes don't cover.
- Only if NO excerpt is relevant, reply exactly: "${NOT_COVERED}" followed by one short sentence suggesting the student upload notes on that topic. Add no facts and no citations in that case.
- Be clear and concise. Use short paragraphs or bullet points, and Markdown for lists and bold.`;

export const MAX_EXCERPT_CHARS = 6000;

const block = (c: Chunk) => `${citeTag(c.fileName, c.location)}\n${c.text}`;

/** The search hits that fit in the prompt (~6,000 characters). Only these may be shown as sources. */
export function fitExcerpts(chunks: Chunk[], maxChars = MAX_EXCERPT_CHARS): Chunk[] {
  const fit: Chunk[] = [];
  let used = 0;
  for (const c of chunks) {
    const len = block(c).length;
    if (used + len > maxChars && fit.length) break;
    fit.push(c);
    used += len;
  }
  return fit;
}

/** Excerpts block for the prompt. Pass chunks already chosen by fitExcerpts. */
export function excerpts(chunks: Chunk[]): string {
  return chunks.map((c) => block(c).slice(0, MAX_EXCERPT_CHARS)).join("\n\n---\n\n");
}

/** True if an answer is the "not covered" reply, even in quotes, bold, a heading or with a curly apostrophe. */
export function isNotCovered(answer: string): boolean {
  return answer.replace(/[‘’]/g, "'").replace(/^[\s"'“”*_>#]+/, "").startsWith(NOT_COVERED);
}

export function answerUser(question: string, chunks: Chunk[]): string {
  if (!chunks.length) {
    return `Note excerpts: (none — nothing in this course's notes matched the question)\n\nQuestion: ${question}`;
  }
  return `Note excerpts:\n\n${excerpts(chunks)}\n\nQuestion: ${question}`;
}

/** Full message list: system rules, the last few chat turns for context, then the new question with excerpts. */
export function answerMessages(history: Message[], question: string, chunks: Chunk[]): LlmMessage[] {
  const recent = history.slice(-6).map((m) => ({ role: m.role, content: m.content }) as LlmMessage);
  return [{ role: "system", content: answerSystem }, ...recent, { role: "user", content: answerUser(question, chunks) }];
}

/** Slice 0 model test page. */
export const testChatSystem = "You are Study Buddy, a friendly study helper. Keep replies short.";

// ---- Quiz (Slice 4)
export const RETRY_JSON = "Return only valid JSON. No text before or after it, no code fences.";

export const quizSystem = `You write exam questions for a university student, using ONLY the note excerpts given.
Return ONLY a JSON object, no other text, in exactly this shape:
{"questions":[
  {"type":"mc","question":"...","choices":["...","...","...","..."],"answerIndex":0,"explanation":"...","sourceTag":"[file p.1]"},
  {"type":"short","question":"...","answer":"...","explanation":"...","sourceTag":"[file p.1]"}
]}
Rules:
- "mc": exactly 4 choices, one correct, answerIndex is its position (0-3). Wrong choices must be plausible but clearly wrong according to the notes.
- "short": a question answerable in 1-2 sentences; "answer" is the model answer taken from the notes.
- "explanation": one or two sentences saying why the answer is right, based on the notes.
- "sourceTag": copy exactly one tag shown above the excerpt the question comes from.
- Each question tests a different fact. Spread questions across the excerpts. No questions about file names or page numbers.`;

export function quizUser(mc: number, short: number, chunks: Chunk[]): string {
  const want = [mc ? `${mc} multiple-choice ("mc")` : "", short ? `${short} short-answer ("short")` : ""].filter(Boolean).join(" and ");
  return `Write ${want} questions (${mc + short} in total) from these note excerpts:\n\n${excerpts(chunks)}`;
}

export const gradeSystem = `You grade a student's short answers against the model answers from their course notes.
For each item decide:
- "correct": the student's answer has the key idea of the model answer (wording can differ).
- "partial": the student's answer is on the right track but misses or confuses an important part.
- "wrong": the answer is wrong, off-topic or empty.
Give one short, kind sentence of feedback that says what was right or missing.
Return ONLY JSON in exactly this shape: {"grades":[{"id":"q1","verdict":"correct","feedback":"..."}]}`;

export function gradeUser(items: { id: string; question: string; answer: string; student: string }[]): string {
  return items
    .map((i) => `id: ${i.id}\nQuestion: ${i.question}\nModel answer: ${i.answer}\nStudent answer: ${i.student}`)
    .join("\n\n---\n\n");
}

// ---- Explain simpler (Slice 5)
export const explainSystem = `You are Study Buddy, a study helper for a university student.
Re-explain the given explanation in plain, everyday words for a student who found it confusing.
Rules:
- Include:
  1. A short plain-English explanation.
  2. **Analogy:** one everyday analogy.
  3. **Example:** one concrete example based on the notes.
- Use ONLY facts from the provided note excerpts (or the original explanation if no excerpts are given).
- Keep the exact citation tags from the excerpts or original text (e.g. [lecture3.pdf p.12]). Never invent a citation tag.
- Be concise and clear.`;

export function explainUser(text: string, chunks: Chunk[]): string {
  if (!chunks.length) return `Explanation to simplify:\n${text}`;
  return `Note excerpts:\n\n${excerpts(chunks)}\n\nExplanation to simplify:\n${text}`;
}

export function explainMessages(text: string, chunks: Chunk[]): LlmMessage[] {
  return [{ role: "system", content: explainSystem }, { role: "user", content: explainUser(text, chunks) }];
}
