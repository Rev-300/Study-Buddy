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

/** Excerpts block for the prompt, capped at ~6,000 characters in total. */
export function excerpts(chunks: Chunk[], maxChars = 6000): string {
  const parts: string[] = [];
  let used = 0;
  for (const c of chunks) {
    const block = `${citeTag(c.fileName, c.location)}\n${c.text}`;
    if (used + block.length > maxChars && parts.length) break;
    parts.push(block.slice(0, maxChars));
    used += block.length;
  }
  return parts.join("\n\n---\n\n");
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
