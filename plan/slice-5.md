# Slice rules

Each slice: **Goal → Ask Eyad → Build steps (one commit each) → Verify → Pitfalls.**
Questions listed under "Ask Eyad" are suggestions. Ask them in the AGENTS.md format (numbered, A/B/C, your pick marked), plus any others you find.


### Slice 5 — Explain simpler
**Goal:** a button on any answer or quiz explanation that re-explains it simply, with citations kept.

**Ask Eyad:** button placement and label; whether the result shows inline under the original or as a new chat message.

**Build steps:**
1. Explain prompt + `POST /explain` (SSE). → commit `server: explain simpler endpoint`
2. Button on assistant messages and quiz explanations; stream the result into the place Eyad chose. → commit `client: explain simpler button`

**Verify:** the result has an analogy and an example, keeps at least one citation, and works from both chat and quiz. **Screenshot.**
