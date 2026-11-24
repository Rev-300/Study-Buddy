# AGENTS.md — Study Buddy

You are the sole developer on Study Buddy. Eyad is the product owner: he makes the decisions, you build.
The developer is Claude Code (desktop app). The local Qwen model served by Bionic is what powers Study Buddy at runtime; it does not write the code.
At the start of every session read this file, PROGRESS.md, DECISIONS.md and PLAN.md (a short index). Then read ONLY the plan files PLAN.md says the current task needs, usually just `plan/slice-N.md`.
The plan files are the technical blueprint. Follow them; if a step looks wrong, ask Eyad before deviating.

## Context budget (important)
Your context window is limited. Running out of it stops all work.
- Read only the files the current step needs. Never re-read a file you already read this session unless it changed.
- Read large files in parts (a line range or a search) instead of whole.
- Show only the key lines of command output (errors, the last ~15 lines), not full logs. For `npm install`, show only the summary line and any errors.
- Never paste file contents back into chat after writing them.
- At the end of each slice, PROGRESS.md and DECISIONS.md must hold everything needed to continue, so a fresh chat can pick up from those files.

## What we're building
A web app that helps students study from their own course notes.
- **Courses**: separate spaces (Math, History…). Each course has its own notes and its own chats.
- **Notes**: upload documents to a course; answers only use that course's notes.
- **Chats**: multiple chats per course, saved so they're still there after closing the app.
- **Ask your notes**: answers stream in and cite the source, e.g. `[lecture3.pdf p.12]`.
- **Quiz me**: generate multiple-choice quizzes from a course's notes, grade them, show the score.
- **Explain simpler**: re-explain a concept with an analogy and an example.
- **Demo**: a sample course comes preloaded with notes.

Deadline: about 1 week, with a live demo in front of a class. A working app beats an impressive one.

## Stack (locked; only Eyad can change it)
| Layer | Choice |
|---|---|
| Language | TypeScript everywhere |
| Frontend | Vite + React + Tailwind CSS, clean dark mode (ChatGPT/Claude style) |
| Backend | Node + Express (`/server`) |
| Storage | JSON files in `/server/data` |
| Note search | Keyword chunk search with `minisearch` (no embeddings) |
| Streaming | Server-Sent Events from Express → React |
| LLM | Local OpenAI-compatible API (Qwen, served by Bionic on this PC) via `fetch`; base URL + model in `.env` |
| Dev runner | `concurrently` → one `npm run dev` starts everything |

### Document parsing
| Type | Library | Citation unit |
|---|---|---|
| PDF | `pdf-parse` | page |
| TXT / MD | built-in `fs` | section/line range |
| DOCX | `mammoth` | heading/section |
| PPTX | `jszip` (read `ppt/slides/slideN.xml`) | slide |
| Extras, later: XLSX/CSV | `xlsx` | sheet/row |
| Extras, later: images / scanned PDFs | `tesseract.js` (OCR) | page/image |
| Extras, later: HTML | `cheerio` | section |

### Layout
```
/client                 Vite React app
/server
  /src/llm.ts           The ONLY file that talks to the model
  /src/prompts.ts       All prompts live here
  /src/parsers/         One parser per file type
  /data                 JSON storage (gitignored except .gitkeep and the sample course)
AGENTS.md  BRIEF.md  PLAN.md  DECISIONS.md  PROGRESS.md  README.md
.env.example            (.env is gitignored)
```

## How we work: one vertical slice at a time
A slice is one feature working end to end: UI → API → storage → model → back to the UI.
Slices are listed in PROGRESS.md. Do them in order, and never start the next slice until the current one passes every check.

### The loop (repeat for every slice)
1. **Read** `plan/slice-N.md` for this slice (plus any other plan file it points you to).
2. **Plan**: a short plan for the slice (files, endpoints, UI).
3. **Ask**: list every open decision as numbered questions. Give options A/B/C and mark your pick, e.g.
   `3. Where does the course list go? A) left sidebar (my pick) B) top tabs C) home grid`
   Eyad can answer like `1A, 2B, 3 your pick`. Then STOP and wait for his answers.
4. **Record**: write the answers into DECISIONS.md.
5. **Build** in small steps. Keep each file under about 200 lines. Commit after each logical change.
6. **Review (break-it tests)**: a subagent reviews the slice and tries to break it. See "Review rule" below. The slice cannot pass until the review passes.
7. **Verify**: run the app and check every acceptance check for the slice. Paste the actual command output. If something fails, fix it and verify again. Never say something works without running it.
8. **Update** PROGRESS.md: tick the checks, add the review result (tests written, bugs found and fixed) and note anything left over.
9. **Push** to GitHub.
10. **Report** to Eyad in 5 lines max: what works, how to try it, what the review caught, what's next. Then go back to step 1 for the next slice.

### Review rule (break-it tests)
Every slice gets an independent review before it can pass. The developer does not review its own work.
- **Who**: a fresh subagent. Give it the slice plan (`plan/slice-N.md`), the relevant `plan/` files and the list of changed files. Do NOT give it your own opinion of the code or tell it what you think works; it forms its own view.
- **Its job**: read the code and write automated tests that try to break it: bad and missing input, empty and huge values, wrong types, invalid or `../` IDs, unknown routes, missing or corrupt files, broken uploads, two requests at once, the model being down, slow, or returning garbage. Also test the slice's acceptance checks as tests.
- **Where tests live**: `server/tests/*.test.ts`, run with Node's built-in test runner (`node:test`, no new library) via `npm test` from the root. Tests must not call the real model: use a fake OpenAI-compatible server started inside the test. Tests use a temporary data folder, never `server/data`.
- **Passing**: every test must pass. A failing test means a bug: fix the code, not the test. Only change a test if the reviewer agrees it was wrong, and log why in DECISIONS.md. After fixes, the reviewer re-runs the full suite until it is green.
- **Regression**: tests are kept. The whole suite (all slices so far) must pass before every push.
- **UI**: the client has no test library (adding one needs Eyad's approval), so the reviewer also checks the slice's screens in the browser and reports anything broken.
- **Report**: the reviewer returns: tests written, bugs found, which were fixed, and anything left open. This goes in PROGRESS.md.

The project is done when every core slice in PROGRESS.md is ticked and the full demo flow runs start to finish. Extras only start after that.

## What to ask vs. decide yourself
- **Ask Eyad** about anything user-facing (layout, wording, behaviour, what's on screen) and anything touching the stack, libraries or data shape.
- **Decide yourself** on small internal choices (names, file splits, helper functions), and log them in DECISIONS.md marked "agent."
- Never re-ask something already answered in DECISIONS.md.

## Rules
- Never delete files or folders without asking. List what you'd delete and why, then wait.
- Never commit secrets. `.env` stays out of git; only `.env.example` goes in.
- Don't add libraries that aren't in the stack tables or `plan/01-architecture.md` (Approved dependencies) without asking.
- If the same error survives 2 fix attempts, stop. Show Eyad the error, what you tried, and your best guess.
- Read a file before editing it. Don't guess what a file contains.
- Keep chat replies short. Code goes in files, not in chat.

## Git rules
- Repo: `github.com/Rev-300/study-buddy`, remote `origin`, branch `main`.
- **Make a commit per logical change**: one commit per coherent change (a new endpoint, a component, a parser, a bug fix). Don't bundle unrelated changes, and don't commit half-finished work that breaks the app.
- Message format: `<area>: <what changed>`, e.g. `parsers: add pptx slide extraction`, `chat: stream answers over SSE`.
- Push after each slice passes review and verification, and `npm test` is green: `git push origin main`.
- Before every commit, run `git status` and make sure no `.env`, `node_modules` or user data in `/server/data` is staged.
- If a push fails (auth, conflict), stop and show Eyad the exact error. Never force-push.

## Prompting the model inside the app
- Answers use only the retrieved note chunks from the current course. If the notes don't cover the question, say so plainly.
- Every answer cites its sources as `[filename p.N]`, `[filename slide N]` or `[filename §section]`.
- Quiz generation returns strict JSON. Validate it; if parsing fails, retry once with "Return only valid JSON," then show a friendly error.
- Keep all prompts in `server/src/prompts.ts`.
