import express, { type NextFunction, type Request, type Response } from "express";
import { env } from "./env.js";
import { healthRouter } from "./routes/health.js";
import { chatTestRouter } from "./routes/chat-test.js";
import { coursesRouter } from "./routes/courses.js";
import { notesRouter } from "./routes/notes.js";
import { chatsRouter } from "./routes/chats.js";
import { messagesRouter } from "./routes/messages.js";
import { quizzesRouter } from "./routes/quizzes.js";
import { explainRouter } from "./routes/explain.js";

const app = express();
app.use(express.json({ limit: "1mb" }));

app.use("/api", healthRouter);
app.use("/api", chatTestRouter);
app.use("/api", coursesRouter);
app.use("/api", notesRouter);
app.use("/api", chatsRouter);
app.use("/api", messagesRouter);
app.use("/api", quizzesRouter);
app.use("/api", explainRouter);

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

// Express 5 sends thrown/rejected errors here. Always answer JSON.
app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
  if (err.type === "entity.parse.failed") return void res.status(400).json({ error: "Invalid JSON body" });
  console.error(err);
  if (res.headersSent) return void res.end();
  res.status(err.status ?? 500).json({ error: err.message || "Server error" });
});

app.listen(env.PORT, () => {
  console.log(`Study Buddy server on http://localhost:${env.PORT} (model: ${env.QWEN_MODEL})`);
});
