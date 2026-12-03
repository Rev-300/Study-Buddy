# Study Buddy

Study from your own course notes with an AI model that runs **on your own computer**: no cloud, no account, no internet needed once it's set up.
Upload notes to a course, ask questions (every answer cites the page or slide it came from), quiz yourself, and get hard ideas explained simply.

![Chat with cited answers](docs/screenshots/chat.jpg)

Made by [Eyad Elkhazmi (@Rev-300)](https://github.com/Rev-300) for DH399: AI Agents at Work and in Society, Fall 2026.

## What it does

- **Courses**: separate spaces (AI Lab, Calculus…), each with its own notes, chats and quizzes.
- **Notes**: upload PDF, Word (.docx), PowerPoint (.pptx), TXT or Markdown. Text is split by page, slide or section so citations are exact.
- **Ask your notes**: answers stream in, use only that course's notes, and cite sources like `[lecture3.pdf p.12]`. Click a citation to see the exact excerpt. If the notes don't cover a question, it says so instead of guessing.
- **Quiz me**: choose up to 20 multiple-choice and short-answer questions from the notes you pick. Answers are revealed after Submit; short answers are graded by the model (correct / partly / wrong, with feedback). Quizzes are saved, renamable and retakeable.
- **Explain simpler**: re-explains any answer or quiz explanation with an analogy and an example, still citing the notes.

| Notes | Taking a quiz | Results |
|---|---|---|
| ![Notes](docs/screenshots/notes.jpg) | ![Quiz](docs/screenshots/quiz.jpg) | ![Results](docs/screenshots/results.jpg) |

## Try it yourself

Plan on about 20–30 minutes the first time, mostly for downloading the model.

### 1. What you need

| | |
|---|---|
| **Node.js 20 or newer** | Download the LTS version from [nodejs.org](https://nodejs.org) and install it. Check with `node -v`. |
| **Git** | From [git-scm.com](https://git-scm.com) (or download this repo as a ZIP from the green **Code** button instead). |
| **A local model server** | Any app that serves a model through an **OpenAI-compatible API** on your computer. I used **Bionic**; **LM Studio** or **Ollama** work the same way. |
| **A computer that can run the model** | A graphics card with **8 GB of video memory** or more is recommended. It works on a CPU too, just slowly. You need about 7 GB of free disk space for the model. |

### 2. Download and start a model

1. Open your model app and download **Qwen 3.5 9B**, 4-bit version (**Q4_K_M**, about 6.5 GB). Any similar instruction-tuned model works, but this is the one Study Buddy was tested with.
2. Load the model and turn on the app's **local server / Local Model API**.
3. Note two things: the server's **address** and the model's **id**. Typical addresses:
   - LM Studio: `http://127.0.0.1:1234/v1`
   - Ollama: `http://127.0.0.1:11434/v1`
   - Bionic: shown in the app (it was `http://127.0.0.1:1235/v1` on my PC)
4. Check it works. This lists the loaded models and their ids:
   ```
   curl.exe -s http://127.0.0.1:1234/v1/models
   ```
   (Use your own address. On Mac or Linux type `curl` instead of `curl.exe`.)

**Tip for speed:** in the model's load settings, set **parallel requests to 1** and **context length to 8192**. On an 8 GB card this made the difference between about 3 and 9 words per second.

### 3. Get the code and install it

Open a terminal (on Windows: PowerShell) and run:

```
git clone https://github.com/Rev-300/Study-Buddy.git
cd Study-Buddy
npm run install:all
```

> **Windows: "running scripts is disabled on this system"?** Type `npm.cmd` instead of `npm` in every command (for example `npm.cmd run install:all`), or use Command Prompt instead of PowerShell.

### 4. Tell Study Buddy where the model is

Copy the example settings file to `.env`:

```
copy .env.example .env
```
(Mac/Linux: `cp .env.example .env`)

Open `.env` in any text editor and set:

```
QWEN_BASE_URL=http://127.0.0.1:1234/v1   # your model server's address from step 2
QWEN_MODEL=qwen/qwen3.5-9b               # the model id from step 2
PORT=4000                                # leave as is
```

### 5. Start it

```
npm run dev
```

Wait for a line like `Local: http://localhost:5173/`, then open **http://localhost:5173** in your browser.
Keep the terminal open while you use the app; press **Ctrl+C** in it to stop.

(Port 4000 is the server behind the app; opening it in a browser just says "Cannot GET /". Use 5173.)

### 6. Load the demo course (optional, recommended)

The repo includes three short demo lectures in `server/data/sample/` (how LLMs work, RAG, running models locally). With the app running and your model loaded, open a **second** terminal in the same folder and run:

```
npm run seed
```

This creates an **AI Lab** course with those notes, one example chat and one ready-to-take quiz. It takes a few minutes because the model writes the quiz. Running it again is safe.

### 7. Things to try

1. Open **AI Lab** → **Chats**, and ask *"What is a hallucination and how can it be reduced?"* Watch the answer stream in, then click a citation chip under it to see the exact excerpt.
2. Press **Explain simpler** under the answer.
3. Ask something the notes don't cover, like *"Who won the 2010 World Cup?"*. It should say your notes don't cover that.
4. Open **Quiz** → **New quiz**, pick 3 multiple-choice and 2 short-answer questions, answer them, and press **Submit** for your score and feedback.
5. Make your own course with **+ New course**, drag in your own notes in the **Notes** tab, and ask about them.

Your courses, notes, chats and quizzes are saved in `server/data/` on your computer and never leave it.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Can't reach the model… is Bionic running?" | Start your model app, load the model, turn on its local server, and check the address in `.env`. |
| Answers or quizzes are very slow | Normal on a CPU or a small GPU. Close other GPU-heavy programs, and see the speed tip in step 2. A 5-question quiz takes 1–3 minutes on an 8 GB card. |
| "The model took too long to write this quiz" | Try fewer questions, or apply the speed tip in step 2. |
| White page saying "Cannot GET /" | You opened port 4000. Open http://localhost:5173 instead. |
| "Port 5173 is already in use" | Study Buddy is already running in another terminal. Use that one, or stop it with Ctrl+C. |
| `npm run seed` says "Can't reach the app" | Start the app with `npm run dev` first, then run the seed in a second terminal. |
| "Your notes don't cover that" for something they do cover | Search is keyword-based: try using words that appear in the notes. |
| A scanned PDF gives "No text found" | Only PDFs with real text work (not photos of pages). |

Run the automated tests with `npm test` (no model needed: they use a fake one).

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
- **During the build**: the code was written by an AI coding assistant (Claude Code) working slice by slice, with me as product owner making every user-facing decision (`DECISIONS.md`).
- **Testing**: every slice was reviewed by a separate AI agent that wrote "break-it" tests (bad input, races, broken files, a hanging or misbehaving model). The suite (`npm test`, about 600 tests) must pass before every push.

Hardware used: AMD Ryzen 5 7600, Radeon RX 6600 (8 GB), 32 GB RAM. The first model tried (Qwen 27B) ran at 2–3 tokens/s on this GPU, too slow for a live demo, so I switched to the 9B (~9 tokens/s with good settings).

## Project files

`AGENTS.md` (rules for the AI developer) · `PLAN.md` + `plan/` (blueprint) · `DECISIONS.md` (every decision) · `PROGRESS.md` (slices and test results) · `docs/presentation/` (class presentation slides).

## Questions or feedback

Open an issue on this repo, or find me on GitHub: [@Rev-300](https://github.com/Rev-300).
