// Slice 0 test endpoint: send one message, stream Qwen's reply back.
import { randomUUID } from "node:crypto";
import { Router } from "express";
import { chatStream } from "../llm.js";
import { clientGone, sendEvent, startSse } from "../sse.js";

export const chatTestRouter = Router();

chatTestRouter.post("/test-chat", async (req, res) => {
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  if (!message) {
    res.status(400).json({ error: "message is required" });
    return;
  }
  startSse(res);
  const signal = clientGone(res);
  try {
    await chatStream(
      [
        { role: "system", content: "You are Study Buddy, a friendly study helper. Keep replies short." },
        { role: "user", content: message },
      ],
      (text) => sendEvent(res, { type: "token", text }),
      { signal },
    );
    sendEvent(res, { type: "done", messageId: randomUUID() });
  } catch (err) {
    if (!signal.aborted) sendEvent(res, { type: "error", error: (err as Error).message });
  } finally {
    res.end();
  }
});
