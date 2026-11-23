# Slice rules

Each slice: **Goal → Ask Eyad → Build steps (one commit each) → Verify → Pitfalls.**
Questions listed under "Ask Eyad" are suggestions. Ask them in the AGENTS.md format (numbered, A/B/C, your pick marked), plus any others you find.


### Slice 4 — Quiz me
**Goal:** generate a multiple-choice quiz from a course's notes, answer one question at a time, get a score.

**Ask Eyad:** question count options (5/10/15); whether choices are shuffled; whether the user can pick specific notes; the score screen content.

**Build steps:**
1. Quiz prompts. → commit `server: quiz prompts`
2. Pick source chunks: sample evenly across the selected notes (not just the first pages), about 2 chunks per question, capped at about 8,000 chars. → commit `server: quiz source sampling`
3. Generate: `llm.chat` (non-streaming) → strip ```` ``` ```` fences → `JSON.parse` → validate every field (4 choices, answerIndex 0–3, sourceTag matches a provided tag). Drop invalid questions; if fewer than half are valid, retry once with "Return only valid JSON." If it still fails → 502 friendly error. → commit `server: quiz generation with validation`
4. Answer + get routes; the score is computed on the server. Never send `answerIndex` to the client before the question is answered. → commit `server: quiz answering and scoring`
5. Client QuizView: setup (count, notes) → generating state → one question at a time → instant right/wrong + explanation + citation → next → score screen → "New quiz". → commit `client: quiz flow`

**Verify:**
- Generate 5 → exactly 5 valid questions (or a clear error); every citation exists in the notes
- Network tab: no `answerIndex` in the generate response
- Answer all → the score matches the right answers; restart → the quiz is still viewable
- Simulate bad JSON (temporary flag) → retry, then a friendly error, not a crash
- **Screenshot.**

**Pitfalls:** a 27B model takes time on 10+ questions, so show a progress message ("Writing your quiz…"). If generating 10 at once fails, generate in batches of 5.
