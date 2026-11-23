# Slice rules

Each slice: **Goal → Ask Eyad → Build steps (one commit each) → Verify → Pitfalls.**
Questions listed under "Ask Eyad" are suggestions. Ask them in the AGENTS.md format (numbered, A/B/C, your pick marked), plus any others you find.


### Slice 1 — Courses
**Goal:** create, rename, delete and open courses; they survive restarts.

**Ask Eyad:** sidebar vs. home grid for courses; what an empty state says; confirm-delete wording.

**Build steps:**
1. `storage.ts` + `types.ts`. → commit `server: json storage helpers`
2. `routes/courses.ts` (CRUD). Delete removes `courses/<id>/` and the entry in `courses.json`. → commit `server: courses CRUD`
3. Client app shell: sidebar with course list, "New course", rename inline, delete with confirm, route `/course/:id`. → commit `client: course sidebar and routing`

**Verify:**
- curl create → list shows it → rename → list shows new name → delete → gone
- Empty name → 400
- Restart `npm run dev` → courses still there
- Eyad: create "Math" and "History", rename one, delete one, restart, check. **Screenshot.**

**Pitfalls:** validate IDs as UUIDs before building paths. Trim names and cap them at 60 chars.
