# Slice rules

Each slice: **Goal → Ask Eyad → Build steps (one commit each) → Verify → Pitfalls.**
Questions listed under "Ask Eyad" are suggestions. Ask them in the AGENTS.md format (numbered, A/B/C, your pick marked), plus any others you find.


### Slice 6 — Demo polish
**Goal:** a smooth, crash-free demo with a preloaded course.

**Ask Eyad:** which files go into the sample course (e.g. AI Lab slides); the course name; anything that looks off in the screenshots so far.

**Build steps:**
1. `scripts/seed-sample.ts` + `npm run seed`: creates the "AI Lab" course from `server/data/sample/` (idempotent: running it twice doesn't duplicate). → commit `scripts: seed sample course`
2. Empty states, loading states and error toasts on every screen; disable buttons while busy. → commit `client: empty/loading/error states`
3. Visual pass from Eyad's screenshot feedback. → commit `client: polish`
4. README: what it is, how to run, architecture diagram, screenshots, the AI's role. → commit `docs: readme for demo`

**Verify, the full demo script with no errors, twice in a row:**
1. `npm run dev` → open app → the AI Lab course is there
2. Ask a question → streaming answer with citations → click a citation
3. "Explain simpler" on that answer
4. Generate a 5-question quiz → answer all → score
5. Create a new course → upload a PDF live → ask about it
6. Restart the app → everything is still there

---
