## 5. Core modules (shared rules)

### llm.ts
- `chat(messages, opts?) → Promise<string>` (non-streaming, for quiz JSON)
- `chatStream(messages, onToken, signal) → Promise<string>` (streaming, returns the full text)
- Reads `QWEN_BASE_URL`, `QWEN_MODEL` from env. Timeout of 120 s per request.
- **Strip thinking:** Qwen models may emit `<think>…</think>` blocks or a `reasoning_content` delta. Never show either to the user. While streaming, buffer until `</think>` is passed (or until it's clear none is coming).
- When the browser disconnects (`req.on("close")`), abort the model request with an `AbortController`.
- On a model error: throw a clear `Error("Model request failed: <status> <body snippet>")`.

### chunk.ts
- Input: `[{ text, location }]` from a parser. Output: `Chunk[]`.
- Target about 1,000 characters per chunk, with 150 characters of overlap, split on paragraph/sentence boundaries where possible.
- A chunk never spans two locations (two pages or slides), so citations stay exact.
- Skip empty or whitespace-only chunks.

### search.ts
- One MiniSearch index per course, built lazily from that course's note files and cached in memory. Rebuild on note upload/delete.
- Fields: `text` (boost 1), `fileName` (boost 0.5). Options: `prefix: true`, `fuzzy: 0.2`.
- `search(courseId, query, k = 6) → Chunk[]`.
- If 0 results → the chat route tells the model there are no matching notes (see prompts).

### storage.ts
- `readJson<T>(path, fallback)`, `writeJson(path, data)` (atomic), `ensureDir(path)`, `removeDir(path)`.
- All paths are built with `path.join` from a single `DATA_DIR`. Never trust IDs from the URL without checking they're UUIDs (prevents `../` path tricks).

### prompts.ts (all prompts live here)
- **answerSystem:** "You are Study Buddy. Answer ONLY from the provided notes. Cite every claim with the tag shown on each note excerpt, e.g. [lecture3.pdf p.12]. If the notes don't contain the answer, say: 'Your notes for this course don't cover that.' and suggest what to upload. Be concise and clear."
- **answerUser:** the question plus excerpts, each formatted as `[fileName p.12]\n<text>`.
- **quizSystem / quizUser:** return ONLY JSON matching `{ "questions": [ { "question", "choices": [4 strings], "answerIndex": 0-3, "explanation", "sourceTag" } ] }`. `sourceTag` must be one of the provided tags.
- **explainSystem:** "Re-explain this for a student who found it confusing: one everyday analogy, one concrete example, plain words. Keep the citations."
- Keep the last 6 messages of chat history for context. Cap the excerpts at about 6,000 characters total.

---
