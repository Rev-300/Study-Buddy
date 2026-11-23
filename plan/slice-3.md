# Slice rules

Each slice: **Goal → Ask Eyad → Build steps (one commit each) → Verify → Pitfalls.**
Questions listed under "Ask Eyad" are suggestions. Ask them in the AGENTS.md format (numbered, A/B/C, your pick marked), plus any others you find.


### Slice 3 — Chats with citations
**Goal:** multiple saved chats per course; questions answered only from that course's notes, streaming, with citations.

**Ask Eyad:** auto-title chats from the first question, or "New chat"; how citations look (inline tags vs. chips under the answer vs. both); whether clicking a citation shows the source excerpt.

**Build steps:**
1. `search.ts` (MiniSearch per course, cache, invalidate). → commit `server: course note search`
2. `prompts.ts` answer prompts. → commit `server: answer prompts`
3. `routes/chats.ts` CRUD. → commit `server: chats CRUD`
4. Messages route: save user message → search top 6 → send `sources` event → stream tokens → save assistant message with sources → `done`. If the client disconnects mid-stream, save what arrived. → commit `server: streaming answers with sources`
5. Client chat list (new/switch/rename/delete) + ChatView (markdown rendering, streaming, auto-scroll, stop button) + citation chips. → commit `client: chats with streaming and citations`

**Verify:**
- Ask about something in the notes → answer with ≥1 correct citation (check the page against the file)
- Ask something unrelated ("Who won the 2010 World Cup?") → "Your notes for this course don't cover that"
- Course A's notes never show up in Course B's answers
- Two chats in one course keep separate histories; restart → both still there
- Stop mid-answer → the partial answer is saved, and no error
- **Screenshot.**

**Pitfalls:** keyword search misses synonyms, so if a question gets 0 hits, retry once with the question's longest words only before giving up. Don't send the whole chat history; send the last 6 messages.
