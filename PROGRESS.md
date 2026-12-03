# PROGRESS.md

Legend: [ ] todo · [~] in progress · [x] done
Update this file at the end of every slice. Core slices go in order; extras only start after Slice 6 is done.

## Core

### Slice 0 — Skeleton + model ping  [x]
- [x] /client, /server, .gitignore, .env.example, README exist
- [x] `npm run dev` starts client and server with one command
- [x] `GET /api/health` returns `{ ok: true }`
- [x] Test page: send a message → Qwen's reply streams in
- [x] Dark mode base layout in place
- [x] Pushed
- Notes: verified Nov 23 with qwen3.8-27b, thinking off. Short reply ~9 s, 3-sentence reply ~30 s. `.env` overrides shell vars (launcher set PORT=5173).

### Slice 1 — Courses  [x]
- [x] Create, rename and delete a course (delete asks to confirm)
- [x] Course list in the UI; clicking a course opens it
- [x] Courses saved and still there after restarting the app
- [x] Pushed

- Notes: verified Nov 23 in the browser (create Math + History, rename Math to Calculus, delete History, restart). API: empty/too-long names give 400, non-UUID ids give 404, delete removes the course folder.
- Review (Nov 24, break-it subagent, 3 rounds, covers Slices 0+1): `npm test` = 232 tests, 228 pass, 0 fail, 4 todo. Bugs found and fixed: lost updates on concurrent course changes, model connection left open after stream errors, raw parse errors shown to users, think-tag leaks, BOM/damaged courses.json, already-aborted signal, delete order, router crash on bad %-escapes. Open todos (known limits, accepted): reasoning streamed before a stray `</think>` (2 tests), long reasoning before a stray `</think>`, literal `<think>` in a real answer hides the rest. Model switched to qwen3.5-9b; start hold removed (DECISIONS #53, #54).

### Slice 2 — Upload notes to a course  [x]
- [x] Upload PDF, TXT, MD, DOCX, PPTX to the open course
- [x] Text extracted with its location (page / slide / section), chunked and saved per course
- [x] Notes list shows name, type, size of extracted text, upload date
- [x] Remove a note (asks to confirm)
- [x] Unsupported or broken file → clear error message, app doesn't crash
- [x] Pushed
- Notes: verified Nov 24 with generated files (all 5 types, slide order 1..11, zip/scanned/broken/empty/duplicate/26 MB errors) via curl and in the browser (drag-and-drop, progress, per-file errors, remove + confirm).
- Review (Nov 24, break-it subagent, 4 rounds): suite now 382 tests, 378 pass, 0 fail, 4 todo. Found and fixed: zip-bomb crash (PPTX/DOCX), duplicate-name and course-delete races, chunker dropping leading punctuation, code-fence/heading-only/UTF-16 text issues, emoji names, heading-spam crash, unsavable tiny-section notes, note-cache leak, slow huge PDFs (page cap), 6 UI issues.
- Left: Eyad uploads his real AI Lab files and sends a screenshot. Test course "ZZ slice2 curl test" can be deleted.

### Slice 3 — Chats with citations  [x]
- [x] Multiple chats per course: new chat, switch chats, rename, delete
- [x] Question → search this course's notes → Qwen answers, streaming
- [x] Every answer cites sources, e.g. `[lecture3.pdf p.12]`
- [x] Question not covered by the notes → says so instead of making things up
- [x] Chat history saved and still there after restarting
- [x] Pushed
- Notes: verified Nov 24 in the browser with qwen3.5-9b: cited answers (~7 s), not-covered with no sources, chip excerpt popover, auto titles, Stop keeps the partial answer, chats survive reload. Course isolation and restart persistence covered by tests.
- Review (Nov 24, break-it subagent, 3 rounds): suite 427 tests, 423 pass, 0 fail, 4 todo. Found and fixed: chips pointing at excerpts the model never saw, chat delete/create/rename races with course delete, not-covered detection (quotes, bold, curly apostrophe, heading), damaged chat files, empty replies, answers not stopped when leaving a chat, popover cut off.
- Left: Eyad asks questions about his real notes and sends a screenshot. Test course "ZZ slice3 test" can be deleted.

### Slice 4 — Quiz me  [x]
(Design changed by Eyad, DECISIONS #67–75.)
- [x] Pick the notes and how many multiple-choice and short-answer questions (up to 20)
- [x] Written in batches of 5 with a progress bar; every question validated (4 distinct choices, valid answer, real citation); bad JSON → retry once → friendly error
- [x] One question at a time, answers saved as you go; Submit reveals score (points + %), answers, short-answer feedback and citations
- [x] Short answers graded by the model: correct / partly (½) / wrong
- [x] Saved quizzes in the Quiz tab: "Quiz N" names, rename, delete, retake
- [x] Pushed
- Notes: verified Nov 24 on qwen3.5-9b: 6 questions in 112 s, 4 in 65 s, 5 (3 mc + 2 short) in 81 s; submit + short-answer grading 5–9 s; answers never sent before Submit.
- Review (Nov 24, break-it subagent, 3 rounds): suite 527 tests, 523 pass, 0 fail, 4 todo (100 quiz tests). 12 bugs found and fixed (null items, typed retry, duplicates, submit 404, damaged/null quiz files, brace chatter, quadratic JSON search, keeping batches written before a model failure, numeric choices, list refresh, confirm dialogs). One test changed with reviewer agreement (DECISIONS #78).
- Left: test courses "ZZ slice3 test" and "ZZ quiz dev test" can be deleted.

### Slice 5 — Explain simpler  [x]
- [x] "Explain simpler" on any chat answer and quiz explanation
- [x] Returns an analogy + example, still citing the notes
- [x] Pushed
- Notes: verified Nov 25; button under every assistant answer (hidden on "not covered"), and under every quiz question explanation on results screen. Streams inline in a box below the original. Saved in chat/quiz JSON (persists after reload; cleared on retake). POST /api/courses/:id/explain supports chat (chatId+messageId), quiz (quizId+questionId), and standalone (text+sources).
- Review (Nov 25, break-it subagent, 1 round): suite 549 tests, 545 pass, 0 fail, 4 todo (pre-existing think-filter limits). 20 explain tests covering acceptance (chat/quiz/standalone, SSE, citations, persistence, retake), input validation (bad IDs, mixed modes, disallowed targets), concurrency (409 on same target, concurrent different targets, races with delete/retake), model failures (<think> stripping, http500, hang, garbage, empty, blank, cut-off), and client abort. 4 bugs found and fixed: (1) Stop on "Explain again" before first token wiped previous explanation, (2) concurrent quiz explanations reset each other, (3) explaining a Stop'd chat answer didn't persist, (4) whitespace-only stream left blank box + saveSimpler errors not surfaced as SSE.

### Slice 6 — Demo polish  [~]
- [x] Sample course preloaded with notes: 3 original demo lectures in server/data/sample/demo-* (DECISIONS #84), loaded with `npm run seed`
- [x] Navigation between courses, chats, notes and quizzes feels smooth
- [x] Empty states, loading states and error messages everywhere
- [x] README: try-it-yourself guide, architecture diagram, screenshots, troubleshooting
- [~] Full demo flow: run 1 passed all 6 steps (Nov 28); run 2 stopped when Bionic shut down mid-quiz. Re-run once Bionic is fast again.
- [x] Pushed (Dec 2), except the "What next" slide commit (local only)
- Review (break-it subagent, 3 rounds): suite 596 tests, 591 pass, 0 fail, 1 skipped, 4 todo. Fixed: seed races and lock, piled-up example chats, not-covered/name rules, quiz 5-minute model limit.
- Status Dec 2: Bionic speed dropped to ~3 tok/s (model loaded with parallel 4, context 16384, speculative decoding off). Fix in Bionic: parallel 1, context 8192, speculative decoding on.
- Presentation (Dec 4): 14-slide deck at https://claude.ai/artifact/BKxHQFmnTCyZiMdRR7yxDr (source in docs/presentation/). Left for Eyad: record the demo video (Snipping Tool, trim to 2:15 in Clipchamp), add one point from Chowa et al. in slide 12 notes, make the GitHub repo public.
- Old test course "Old AI Lab (test)" still in the app; delete when convenient.

## Extras (only after all core slices are done)
- [ ] More file types: Excel/CSV, images and scanned PDFs (OCR), HTML pages
- [ ] Weak topics: save wrong answers, list the most-missed topics, "quiz my weak spots"
- [ ] Teach-back: explain a concept, get a score plus what was right and what was missing
- [ ] Flashcards
- [ ] Study streak (Duolingo-style) for days you use Study Buddy
