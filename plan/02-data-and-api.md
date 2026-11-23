## 3. Data model (JSON files)

All writes go through `storage.ts`: write to `file.tmp`, then rename over the target, so a crash never leaves half-written JSON.
IDs: `crypto.randomUUID()` (built-in, no library).

```
server/data/
├─ courses.json                         Course[]
└─ courses/<courseId>/
   ├─ notes/<noteId>.json               Note (meta + chunks)
   ├─ uploads/<noteId>.<ext>            original file
   ├─ chats/<chatId>.json               Chat (meta + messages)
   └─ quizzes/<quizId>.json             Quiz (questions + answers + score)
```

```ts
type Course  = { id: string; name: string; createdAt: string };

type Location = { kind: "page" | "slide" | "section" | "lines"; value: string }; // "12", "3", "Intro", "40-80"

type Chunk   = { id: string; noteId: string; fileName: string; location: Location; text: string };

type Note    = { id: string; courseId: string; fileName: string; fileType: "pdf"|"txt"|"md"|"docx"|"pptx";
                 sizeBytes: number; charCount: number; uploadedAt: string; chunks: Chunk[] };

type Source  = { fileName: string; location: Location; chunkId: string };

type Message = { id: string; role: "user" | "assistant"; content: string; sources?: Source[]; createdAt: string };

type Chat    = { id: string; courseId: string; title: string; createdAt: string; updatedAt: string; messages: Message[] };

type QuizQuestion = { id: string; question: string; choices: string[]; answerIndex: number;
                      explanation: string; source: Source };

type Quiz    = { id: string; courseId: string; createdAt: string; questions: QuizQuestion[];
                 responses: { questionId: string; choiceIndex: number; correct: boolean }[]; score?: number };
```

Citation format, everywhere: `[fileName p.12]`, `[fileName slide 3]`, `[fileName §Intro]`, `[fileName lines 40-80]`.

---


## 4. API contract

All JSON unless marked SSE. Errors: `{ error: string }` with a proper status code (400 bad input, 404 not found, 500 server, 502 model failed).

| Method | Path | Body / query | Returns | Slice |
|---|---|---|---|---|
| GET | /api/health | — | `{ ok: true, model: string }` | 0 |
| POST | /api/test-chat | `{ message }` | SSE stream | 0 |
| GET | /api/courses | — | `Course[]` | 1 |
| POST | /api/courses | `{ name }` | `Course` | 1 |
| PATCH | /api/courses/:id | `{ name }` | `Course` | 1 |
| DELETE | /api/courses/:id | — | `{ ok: true }` | 1 |
| GET | /api/courses/:id/notes | — | `NoteMeta[]` (no chunks) | 2 |
| POST | /api/courses/:id/notes | multipart `file` | `NoteMeta` | 2 |
| DELETE | /api/courses/:id/notes/:noteId | — | `{ ok: true }` | 2 |
| GET | /api/courses/:id/chats | — | `ChatMeta[]` | 3 |
| POST | /api/courses/:id/chats | `{ title? }` | `Chat` | 3 |
| GET | /api/courses/:id/chats/:chatId | — | `Chat` | 3 |
| PATCH | /api/courses/:id/chats/:chatId | `{ title }` | `ChatMeta` | 3 |
| DELETE | /api/courses/:id/chats/:chatId | — | `{ ok: true }` | 3 |
| POST | /api/courses/:id/chats/:chatId/messages | `{ content }` | SSE stream | 3 |
| POST | /api/courses/:id/quizzes | `{ count, noteIds? }` | `Quiz` (without answers) | 4 |
| POST | /api/courses/:id/quizzes/:quizId/answer | `{ questionId, choiceIndex }` | `{ correct, answerIndex, explanation, source }` | 4 |
| GET | /api/courses/:id/quizzes/:quizId | — | `Quiz` with score | 4 |
| POST | /api/courses/:id/explain | `{ text, sources? }` | SSE stream | 5 |

### SSE event format (one JSON object per `data:` line)
```
data: {"type":"sources","sources":[...]}     ← sent first (chat only)
data: {"type":"token","text":"..."}           ← repeated
data: {"type":"done","messageId":"..."}       ← last
data: {"type":"error","error":"..."}          ← instead of done, if it fails
```
Server must set `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive`, and call `res.flushHeaders()`.
The client reads it with `fetch` + `response.body.getReader()` + a line parser. **Don't use `EventSource`**: it only supports GET.

---
