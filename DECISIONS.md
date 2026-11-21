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
