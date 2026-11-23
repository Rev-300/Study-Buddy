// The ONLY file that talks to the model (Bionic's OpenAI-compatible API).
import { env } from "./env.js";

export type LlmMessage = { role: "system" | "user" | "assistant"; content: string };
export type LlmOptions = { temperature?: number; maxTokens?: number; signal?: AbortSignal };

// No reply bytes for this long = give up. Long answers may stream for longer than this in total.
const IDLE_TIMEOUT_MS = 120_000;

function body(messages: LlmMessage[], opts: LlmOptions, stream: boolean) {
  return JSON.stringify({
    model: env.QWEN_MODEL,
    messages,
    stream,
    temperature: opts.temperature ?? 0.3,
    ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}),
    // Turn Qwen's thinking off: faster, and nothing to hide (DECISIONS #26).
    reasoning_effort: "none",
    chat_template_kwargs: { enable_thinking: false },
  });
}

/** Aborts when the caller aborts OR when no data arrives for IDLE_TIMEOUT_MS. */
function idleController(outer?: AbortSignal) {
  const ctrl = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const kick = () => {
    clearTimeout(timer);
    timer = setTimeout(() => ctrl.abort(new Error("Model timed out (no reply for 120 s)")), IDLE_TIMEOUT_MS);
  };
  outer?.addEventListener("abort", () => ctrl.abort(outer.reason), { once: true });
  kick();
  return { signal: ctrl.signal, kick, stop: () => clearTimeout(timer) };
}

async function post(payload: string, signal: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${env.QWEN_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      signal,
    });
  } catch (err) {
    if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error("Model request aborted");
    throw new Error(`Model request failed: can't reach ${env.QWEN_BASE_URL} (is Bionic running?)`);
  }
  if (!res.ok) {
    const text = (await res.text()).slice(0, 300);
    throw new Error(`Model request failed: ${res.status} ${text}`);
  }
  return res;
}

/** Removes <think>…</think> blocks from streamed text, in case the model emits them anyway. */
export class ThinkFilter {
  private buf = "";
  private inThink = false;
  push(text: string): string {
    this.buf += text;
    let out = "";
    for (;;) {
      if (this.inThink) {
        const end = this.buf.indexOf("</think>");
        if (end === -1) return out; // keep buffering
        this.buf = this.buf.slice(end + 8).replace(/^\s+/, "");
        this.inThink = false;
      } else {
        const start = this.buf.indexOf("<think>");
        if (start !== -1) {
          out += this.buf.slice(0, start);
          this.buf = this.buf.slice(start + 7);
          this.inThink = true;
          continue;
        }
        // Hold back a possible partial "<think" at the end.
        const keep = partialTagLength(this.buf, "<think>");
        out += this.buf.slice(0, this.buf.length - keep);
        this.buf = this.buf.slice(this.buf.length - keep);
        return out;
      }
    }
  }
  flush(): string {
    const rest = this.inThink ? "" : this.buf;
    this.buf = "";
    return rest;
  }
}

function partialTagLength(s: string, tag: string): number {
  for (let n = Math.min(tag.length - 1, s.length); n > 0; n--) {
    if (tag.startsWith(s.slice(-n))) return n;
  }
  return 0;
}

/** Non-streaming call (used for quiz JSON). Returns the reply text. */
export async function chat(messages: LlmMessage[], opts: LlmOptions = {}): Promise<string> {
  const idle = idleController(opts.signal);
  try {
    const res = await post(body(messages, opts, false), idle.signal);
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content ?? "";
    const filter = new ThinkFilter();
    return (filter.push(text) + filter.flush()).trim();
  } finally {
    idle.stop();
  }
}

/** Streaming call. Calls onToken for each visible piece of text; returns the full text. */
export async function chatStream(
  messages: LlmMessage[],
  onToken: (text: string) => void,
  opts: LlmOptions = {},
): Promise<string> {
  const idle = idleController(opts.signal);
  const filter = new ThinkFilter();
  let full = "";
  const emit = (t: string) => {
    if (t) {
      full += t;
      onToken(t);
    }
  };
  try {
    const res = await post(body(messages, opts, true), idle.signal);
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let pending = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      idle.kick();
      pending += value;
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        const json = JSON.parse(data) as {
          error?: { message?: string } | string;
          choices?: { delta?: { content?: string } }[];
        };
        if (json.error) {
          const msg = typeof json.error === "string" ? json.error : json.error.message;
          throw new Error(`Model request failed: ${msg ?? "unknown error"}`);
        }
        // reasoning_content deltas are ignored on purpose: never shown to the user.
        emit(filter.push(json.choices?.[0]?.delta?.content ?? ""));
      }
    }
    emit(filter.flush());
    return full;
  } catch (err) {
    if (idle.signal.aborted && idle.signal.reason instanceof Error) throw idle.signal.reason;
    throw err;
  } finally {
    idle.stop();
  }
}
