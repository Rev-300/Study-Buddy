## 1. Architecture

```
Browser (Vite React, :5173)
   │  fetch /api/*   (Vite dev proxy → :4000, so no CORS)
   ▼
Express server (:4000)
   ├─ routes/      courses, notes, chats, quiz, explain, health
   ├─ parsers/     pdf, txt/md, docx, pptx → [{ text, location }]
   ├─ search.ts    minisearch index per course (built from chunks)
   ├─ storage.ts   read/write JSON files (atomic writes)
   ├─ prompts.ts   every prompt in one place
   └─ llm.ts       ONLY file that calls the model
          │  fetch, OpenAI-compatible, streaming
          ▼
Bionic Local Model API (127.0.0.1:<port>) → Qwen 27B
```

**Ports:** server **4000**, client **5173**. Don't use 3000; another Node process already listens there on this PC.

---


## 2. Final folder structure

```
Study-buddy/
├─ package.json            root: "dev" script runs both with concurrently
├─ .gitignore
├─ .env.example
├─ README.md
├─ AGENTS.md  BRIEF.md  DECISIONS.md  PROGRESS.md  PLAN.md  plan/
├─ client/
│  ├─ package.json
│  ├─ vite.config.ts       proxy /api → http://localhost:4000
│  ├─ index.html
│  └─ src/
│     ├─ main.tsx  App.tsx  index.css
│     ├─ api.ts            all fetch calls + SSE stream reader
│     ├─ types.ts          shared shapes (copy of server/src/types.ts)
│     ├─ components/       Sidebar, ChatView, MessageBubble, NotesPanel, QuizView, …
│     └─ pages/            TestPage (Slice 0), CoursePage, QuizPage
└─ server/
   ├─ package.json
   ├─ tsconfig.json
   ├─ src/
   │  ├─ index.ts          express app, mounts routes, listens on PORT
   │  ├─ env.ts            loads + validates .env
   │  ├─ types.ts
   │  ├─ storage.ts
   │  ├─ llm.ts
   │  ├─ prompts.ts
   │  ├─ search.ts
   │  ├─ chunk.ts
   │  ├─ sse.ts            helpers to send SSE events
   │  ├─ parsers/          index.ts, pdf.ts, text.ts, docx.ts, pptx.ts
   │  └─ routes/           health.ts, chat-test.ts, courses.ts, notes.ts, chats.ts, quiz.ts, explain.ts
   ├─ scripts/seed-sample.ts   loads the demo course
   └─ data/                    runtime storage (see plan/02-data-and-api.md)
      ├─ .gitkeep
      └─ sample/               demo notes source files (committed)
```

---


## 6. Approved dependencies

Approving this plan approves these. Anything else → ask Eyad.

| Where | Runtime | Dev |
|---|---|---|
| root | — | `concurrently` |
| server | `express`, `dotenv`, `multer`, `minisearch`, `pdf-parse`, `mammoth`, `jszip` | `typescript`, `tsx`, `@types/express`, `@types/multer`, `@types/node` |
| client | `react`, `react-dom`, `react-markdown` | `vite`, `@vitejs/plugin-react`, `typescript`, `tailwindcss` (+ its Vite plugin or PostCSS setup), `@types/react`, `@types/react-dom` |

Notes:
- `multer` handles file uploads (memory storage, 25 MB limit).
- `tsx watch src/index.ts` runs the server in dev without a build step.
- `react-markdown` renders model answers (lists, bold, code).

---
