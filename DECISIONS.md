# DECISIONS.md

Every decision goes here. Never re-ask something already answered.
"Decided by": Eyad = asked and answered; agent = a small internal choice the agent made on its own.

| # | Slice | Question | Decision | Decided by |
|---|---|---|---|---|
| 1 | — | Frontend | Vite + React + Tailwind | Eyad |
| 2 | — | Backend | Node + Express | Eyad |
| 3 | — | Language | TypeScript | Eyad |
| 4 | — | Storage | JSON files | Eyad |
| 5 | — | Finding relevant notes | Keyword search (minisearch), no embeddings | Eyad |
| 6 | — | Streaming | Yes, answers stream in | Eyad |
| 7 | — | Structure | Courses, each with its own notes and multiple chats; answers only use that course's notes | Eyad |
| 8 | — | Chat history | Saved, persists after closing the app | Eyad |
| 9 | — | Core features | Ask notes + citations, quiz me, explain simpler, multiple chats per course | Eyad |
| 10 | — | Core file types | PDF, TXT, MD, DOCX, PPTX | Eyad |
| 11 | — | Extra file types (after core) | Excel/CSV, images/scanned PDFs (OCR), HTML | Eyad |
| 12 | — | Extra features (after core) | Weak topics, teach-back, flashcards, Duolingo-style study streak | Eyad |
| 13 | — | UI style | Clean dark mode (ChatGPT/Claude style) | Eyad |
| 14 | — | Demo data | Preload a sample course | Eyad |
| 15 | — | Rules file name | AGENTS.md | Eyad |
| 16 | — | Commits | One commit per logical change; push after each verified slice | Eyad |
| 17 | — | Deleting files | Ask Eyad first | Eyad |
| 18 | — | What the agent asks about | Anything user-facing or stack/library/data shape; small internal choices it decides and logs | Eyad |
| 19 | — | Stuck rule | Stop after 2 failed attempts at the same error | Eyad |
| 20 | — | Question format | Numbered, options A/B/C, agent's pick marked | Eyad |
| 21 | — | Where it runs | Repo and app on the PC, alongside the model | Eyad |
| 22 | — | Repo | github.com/Rev-300/study-buddy | Eyad |
| 23 | P | Model API base URL | `http://127.0.0.1:1235/v1` (Bionic; port 61186 is Bionic's UI, not the API) | agent (found) |
| 24 | P | Model id | `qwen/qwen3.8-27b` (also loaded: `text-embedding-nomic-embed-text-v1.5`, unused) | agent (found) |
| 25 | P | Streaming | Works: OpenAI-style `data:` chunks, ends with `data: [DONE]` | agent (found) |
| 26 | P | Thinking output | Replies carry a separate `reasoning_content` field (no `<think>` tags in `content`). Sending `"chat_template_kwargs":{"enable_thinking":false}` + `"reasoning_effort":"none"` gives 0 reasoning tokens | agent (found) |
| 27 | P | Speed (RX 6600 8GB, Ryzen 5 7600, 32GB RAM) | 27B model: ~2-3 tokens/s warm, first call after idle ~90s+ (model load). Too slow for a live demo as-is; see open question | agent (found) |
| 28 | — | Who builds | Claude Code (desktop app) writes the code; local Qwen (Bionic) powers the app at runtime. Build with the 27B now; switch to a smaller Qwen via `.env` when loaded | Eyad |
| 29 | — | Target date | Dec 4 presentation; Nov 27 bonus only if ahead | Eyad |
| 30 | — | Question batching | Ask questions for 2+ slices at once to save round trips | Eyad |
| 31 | 0 | App title | "Study Buddy" | Eyad |
| 32 | 0 | Accent colour | Emerald green | Eyad |
| 33 | 0 | Test page route | `/test` | Eyad |
| 34 | 0 | Docs | Add PLAN.md index; AGENTS.md/BRIEF.md say Claude Code builds, local Qwen runs the app | Eyad |
| 35 | 1 | Course layout | Left sidebar with course list; chats live inside the open course (ChatGPT style) | Eyad |
| 36 | 1 | Routing | Small built-in router (History API), no new library | Eyad |
| 37 | 1 | Empty state | "No courses yet. Create one to start uploading notes." | Eyad |
| 38 | 1 | Delete confirm | "Delete '<name>'? This removes its notes and chats for good." | Eyad |
| 39 | 0 | Model timeout | 120 s with no reply bytes (idle), not 120 s total, so long slow answers aren't cut off | agent |
| 40 | 0 | .env priority | `.env` overrides shell env vars (the preview launcher sets PORT=5173) | agent |
| 41 | 0 | Local tooling | `.claude/` (launch config) is gitignored | agent |
| 42 | 1 | Confirm UI | Reusable `ConfirmDialog` modal (Esc/backdrop cancels) instead of `window.confirm` | agent |
| 43 | — | Commit attribution | No "Co-Authored-By" or AI mention in commits, pushes or PRs | Eyad |
| 44 | 2 | Notes location | Tabs at the top of a course: Chats / Notes / Quiz | Eyad ("start slice 2" = my picks) |
| 45 | 2 | Upload method | Button + drag-and-drop | Eyad (picks) |
| 46 | 2 | Max file size | 25 MB | Eyad (picks) |
| 47 | 2 | Test files | Agent makes small test files; Eyad's real AI Lab files go in `server/data/sample/` when he adds them | Eyad (picks) |
| 48 | 3 | Chat titles | Auto from the first question | Eyad (picks) |
| 49 | 3 | Citation look | Inline tags in the text + clickable chips under the answer | Eyad (picks) |
| 50 | 3 | Clicking a citation | Pops up the exact excerpt | Eyad (picks) |
| 51 | 3 | Chat list | Left sidebar, under the open course | Eyad (picks) |
| 52 | — | Review rule | Every slice: a fresh subagent reviews it and writes break-it tests (`node:test`, `npm test`); all must pass before the slice passes; suite kept as regression tests. Rule lives in AGENTS.md; CLAUDE.md points to it | Eyad |
| 53 | — | Runtime model | `qwen/qwen3.5-9b` (Q4_K_M, 6.5 GB) replaces the 27B. Measured Nov 24: ~9 tok/s, first token 0.4 s, 0 reasoning tokens with thinking off; cites correctly, refuses off-topic, quiz JSON valid 3/3 (~15 s per question) | Eyad (downloaded) + agent (tested) |
| 54 | 0 | Think filter start hold | Removed. Replies stream from the first word. Thinking is blocked upstream (thinking off, reasoning_content ignored); the filter still strips `<think>` blocks and stray `</think>` tags, but reasoning streamed before a stray `</think>` can show (known limit, todo test) | Eyad |
| 55 | 2 | Test files location | Generated fixtures in `server/tests/fixtures/` (script `server/scripts/make-fixtures.ts`); `server/data/sample/` stays for the demo course | agent |
| 56 | 2 | Duplicate file names | Same name in one course (case-insensitive) → 409 "already in this course, remove it first" | agent |
| 57 | 2 | Citation names | DOCX text before the first heading = section "Start"; DOCX without headings = "part N" (15 paragraphs each); TXT/MD text before the first heading = line range | agent |
| 58 | 2 | Safety limits | Zip entries: XML ≤ 20 MB each, ≤ 200 MB unpacked total; ≤ 30M characters per note; ≤ 100,000 sections/chunks per file; PDFs ≤ 2,000 pages. Each gives a clear 400 | agent (from review) |
| 59 | 2 | New course lands on | Notes tab (an empty course needs notes first) | agent |
| 60 | 2 | Pages | Unknown URLs show "Page not found"; tab names are case-insensitive | agent (from review) |
| 61 | 3 | Excerpt for a chip | New endpoint `GET /api/courses/:id/chunks/:chunkId` → `{ fileName, location, text }` (needed for #50) | agent |
| 62 | 3 | Sources shown | Only the excerpts actually sent to the model (fit in ~6,000 chars); chips show the tags the answer cites (all if it cites none); "not covered" answers keep no sources | agent (from review) |
| 63 | 3 | One answer at a time | A second question in the same chat while one streams → 409 "Wait for the current answer…"; other chats are unaffected | agent |
| 64 | 3 | Search tuning | Stop words dropped from queries; prefix search only for words ≥ 4 letters, fuzzy only ≥ 5 (short words matched unrelated notes); one retry with the 3 longest words if nothing matches | agent |
| 65 | 3 | Answer prompt | Use every relevant excerpt even if it only states a fact; partial answers say what's missing; "not covered" reply adds no facts or citations (fixed over-strict refusals and outside-knowledge leaks seen with qwen3.5-9b) | agent |
| 66 | 3 | Empty answer | An empty model reply ends with an error ("The model sent an empty answer…") instead of saving nothing | agent (from review) |
| 67 | 4 | Quiz size and types | Up to 20 questions per quiz, multiple choice and/or short answer. Setup has two counts: "Multiple choice" and "Short answer" (each 0–20, total 1–20, default 5 MC + 0 short) | Eyad |
| 68 | 4 | Notes for a quiz | Pick which notes to be quizzed on (all ticked by default) | Eyad |
| 69 | 4 | Answers revealed | At the end, after Submit: score plus every question's answer (not after each question) | Eyad |
| 70 | 4 | Saved quizzes | Listed in the Quiz tab (name, date, score) with "New quiz"; default names "Quiz 1", "Quiz 2"…; rename, delete (confirm) and retake (clears answers) | Eyad |
| 71 | 4 | Short-answer grading | The model compares the student's answer with the answer from the notes: correct / partly correct (½ point) / wrong, plus one line of feedback | Eyad (pick) |
| 72 | 4 | Long quizzes | Written in batches of 5 with a progress bar ("Writing questions 6–10 of 20…"); the quiz starts when all are ready | Eyad (pick) |
| 73 | 4 | Taking a quiz | One question at a time, Back/Next, Submit at the end; answers saved as you go so an unfinished quiz can be resumed | Eyad (pick) |
| 74 | 4 | Choices | Multiple-choice options shuffled on the server | Eyad (pick) |
| 75 | 4 | Results screen | Points and percent (e.g. 7.5/10, 75%), then each question with your answer, the correct answer, feedback for short answers and the citation | Eyad (pick) |
| 76 | 5 | Explain simpler button | Under every chat answer and every quiz explanation on the results screen | Eyad (pick) |
| 77 | 5 | Explain simpler result | Inline, in a box under the original | Eyad (pick) |
| 78 | 4 | Test changed (with reviewer agreement) | "model dies on batch 2" now expects batch 1 kept (ready + note "model stopped responding"), answers still hidden — replaces "whole quiz fails", following the reviewer's own risk note | Eyad rule / reviewer agreed |
| 79 | 5 | Simpler explanation persistence | Saved in chat/quiz JSON (`simpler` field) so it persists across reload; cleared on quiz retake | Eyad |
| 80 | 5 | Explain simpler on "not covered" | Hidden on "not covered" / empty chat answers | Eyad |
| 79 | 6 | Demo course files | Eyad's real AI Lab files (PDF + slides) in `server/data/sample/` | Eyad (pick) |
| 80 | 6 | Sample files in git | Kept only on the PC (gitignored); `npm run seed` loads them from the folder | Eyad (pick) |
| 81 | 6 | Demo course name | "AI Lab" | Eyad (pick) |
| 82 | 6 | Demo safety net | Seed also makes one example chat (one answered question) and one ready-to-take quiz, so the demo has content even if the model is slow | Eyad (pick); "ready, not submitted" = agent, so it can be answered live |
| 83 | 6 | README screenshots | Captured by the agent from the app | Eyad (pick) |
| 84 | 6 | Demo notes (replaces #79–80 for the demo) | Eyad has no course files to use, so the agent wrote 3 original demo lectures (How LLMs work = PDF, RAG = PPTX, Running models locally = MD), generated by `server/scripts/make-demo-notes.ts` into `server/data/sample/demo-*` and committed (original text, no copyright issue). Other files dropped in the sample folder stay local | Eyad |
| 85 | UI | New look | Eyad's owl logo (recreated as SVG: sidebar wordmark, favicon, home, chat avatar); owl amber #F2B84B on near-black replaces green (#32); "Study Buddy" and headings in Fraunces (self-hosted via Fontsource, works offline); lucide icons; citation tags in answers drawn as small amber tags | Eyad |
| 86 | UI | UI libraries | Added lucide-react (ISC) and @fontsource-variable/fraunces (OFL) only; shadcn/ui's look borrowed, not installed (too much change the day before the demo); Radix/Headless UI not needed | Eyad |
