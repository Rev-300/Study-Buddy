# Study Buddy

Study from your own course notes with an AI model that runs **locally on this PC**: no cloud, no account, no internet needed.
Upload notes to a course, chat with them (every answer cites the page or slide), quiz yourself, and get hard ideas explained simply.

![Chat with cited answers](docs/screenshots/chat.jpg)

## What it does

- **Courses**: separate spaces (AI Lab, Calculus…), each with its own notes, chats and quizzes.
- **Notes**: upload PDF, Word (.docx), PowerPoint (.pptx), TXT or Markdown. Text is split by page, slide or section so citations are exact.
- **Ask your notes**: answers stream in, use only that course's notes, and cite sources like `[lecture3.pdf p.12]`. Click a citation to see the exact excerpt. If the notes don't cover a question, it says so.
- **Quiz me**: choose up to 20 multiple-choice and short-answer questions from the notes you pick. Answers are revealed after Submit; short answers are graded by the model (correct / partly / wrong, with feedback). Quizzes are saved, renamable and retakeable.
- **Explain simpler**: re-explains any answer or quiz explanation with an analogy and an example, still citing the notes.

| Notes | Taking a quiz | Results |
|---|---|---|
| ![Notes](docs/screenshots/notes.jpg) | ![Quiz](docs/screenshots/quiz.jpg) | ![Results](docs/screenshots/results.jpg) |

## How to run

You need Node 20+ and Bionic (or any OpenAI-compatible local model server) running a Qwen model with its Local Model API on.

1. Install everything (first time only):
   ```
   npm run install:all
   ```
2. Copy `.env.example` to `.env` and check the values:
   - `QWEN_BASE_URL`: the local API, e.g. `http://127.0.0.1:1235/v1`
   - `QWEN_MODEL`: the model id from `curl.exe -s http://127.0.0.1:1235/v1/models` (we use `qwen/qwen3.5-9b`)
3. Start the server and the app with one command:
   ```
   npm run dev
   ```
4. Open http://localhost:5173.
5. Optional, the demo course: put your lecture files in `server/data/sample/` (they stay on your PC, not in git), then with the app running:
   ```
   npm run seed
   ```
   This creates the "AI Lab" course with those notes, one example chat and one ready-to-take quiz (those two need Bionic running; otherwise the seed skips them and says so). Running it again is safe.

Run the test suite with `npm test` (no model needed: the tests use a fake one).

## How it works

```mermaid
flowchart LR
  UI["Browser<br/>React + Tailwind<br/>:5173"] -- "/api (JSON + streaming SSE)" --> API["Express server<br/>:4000"]
  API --> P["Parsers<br/>PDF · DOCX · PPTX · TXT/MD"]
  P --> C["Chunks with locations<br/>(page / slide / section)"]
  C --> S["Keyword search<br/>MiniSearch, per course"]
  API --> D[("JSON files<br/>server/data")]
  S -- "top excerpts + citation tags" --> PR["Prompts<br/>prompts.ts"]
  PR --> L["llm.ts<br/>the only file that calls the model"]
  L -- "OpenAI-compatible API" --> Q["Qwen 3.5 9B<br/>local, via Bionic"]
```

1. **Upload**: each file is parsed into text with its location, split into ~1,000-character chunks that never cross a page or slide, and saved per course.
2. **Ask**: the question is matched against that course's chunks (keyword search, no embeddings). The best excerpts, each labelled with its citation tag, go to the model with strict rules: answer only from these, cite every claim, say so if they don't cover it.
3. **Stream**: the answer streams back token by token over Server-Sent Events; the excerpts the model saw become the clickable sources.
4. **Quiz**: excerpts sampled across the chosen notes go to the model in batches of 5 questions. Every question is validated (4 distinct choices, a real citation, valid JSON); bad output is retried once. Short answers are graded by the model against the answer from the notes.

No training or fine-tuning: the model gets the right notes (retrieval) and clear rules (prompts) for every request.

## The AI's role

- **At runtime**: a local open model (Qwen 3.5 9B, 4-bit) answers, writes quizzes, grades short answers and explains simpler. Its "thinking" is switched off and never shown.
- **During the build**: the code was written by an AI coding assistant (Claude Code) working slice by slice, with the product owner making every user-facing decision (`DECISIONS.md`).
- **Testing**: every slice was reviewed by a separate AI agent that wrote "break-it" tests (bad input, races, broken files, a hanging or misbehaving model). The suite (`npm test`, 550+ tests) must pass before every push.

Hardware used: AMD Ryzen 5 7600, Radeon RX 6600 (8 GB), 32 GB RAM. The first model tried (Qwen 27B) ran at 2–3 tokens/s on this GPU, too slow for a live demo, so we switched to the 9B (~9 tokens/s).

## Troubleshooting

- **"Can't reach the model… is Bionic running?"**: start Bionic, load the model, turn on the Local Model API, and check the port in `.env`.
- **`npm run seed` says "Can't reach the app"**: start the app with `npm run dev` first, then run the seed in a second terminal.
- **First reply is slow**: the model loads into memory on the first request after it's been idle.
- **Quiz takes a while**: about 15–35 seconds per question on the 9B; you can leave the page while it writes.
- **PowerShell**: use `curl.exe`, not `curl`.

## Project files

`AGENTS.md` (rules for the AI developer) · `PLAN.md` + `plan/` (blueprint) · `DECISIONS.md` (every decision) · `PROGRESS.md` (slices and test results).
