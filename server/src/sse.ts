// Helpers for Server-Sent Events. Event shapes: plan/02-data-and-api.md.
import type { Response } from "express";

export type SseEvent =
  | { type: "sources"; sources: unknown[] }
  | { type: "token"; text: string }
  | { type: "done"; messageId: string }
  | { type: "error"; error: string };

export function startSse(res: Response) {
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
}

export function sendEvent(res: Response, event: SseEvent) {
  if (res.writableEnded) return;
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

/** Returns an AbortSignal that fires when the browser disconnects before we finish. */
export function clientGone(res: Response): AbortSignal {
  const ctrl = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) ctrl.abort(new Error("Client disconnected"));
  });
  return ctrl.signal;
}
