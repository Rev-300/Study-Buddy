// The ONLY file that talks to the model (Bionic's OpenAI-compatible API).
import { env } from "./env.js";
import { ThinkFilter } from "./think-filter.js";

export type LlmMessage = { role: "system" | "user" | "assistant"; content: string };
export type LlmOptions = {
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  /** Override the no-reply limit. For chat() (no streaming) this is the limit for the WHOLE reply. */
  timeoutMs?: number;
};

// No reply bytes for this long = give up. Long answers may stream for longer than this in total.
// LLM_IDLE_TIMEOUT_MS exists only so tests can use a short timeout.
const IDLE_TIMEOUT_MS = Number(process.env.LLM_IDLE_TIMEOUT_MS) || 120_000;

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
function idleController(outer?: AbortSignal, timeoutMs = IDLE_TIMEOUT_MS) {
  const ctrl = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const kick = () => {
    clearTimeout(timer);
    timer = setTimeout(() => ctrl.abort(new Error(`Model timed out (no reply for ${Math.round(timeoutMs / 1000)} s)`)), timeoutMs);
  };
  const onOuterAbort = () => ctrl.abort(outer!.reason);
  // An already-aborted signal never fires "abort", so check it now: don't call the model at all.
  if (outer?.aborted) ctrl.abort(outer.reason);
  else outer?.addEventListener("abort", onOuterAbort, { once: true });
  kick();
  /** Stops the timer and closes the model connection (harmless if the reply already finished). */
  const close = () => {
    clearTimeout(timer);
    outer?.removeEventListener("abort", onOuterAbort);
    if (!ctrl.signal.aborted) ctrl.abort(new Error("Model request closed"));
  };
  return { signal: ctrl.signal, kick, close };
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


export { ThinkFilter };

type StreamLine = { error?: { message?: string } | string; choices?: { delta?: { content?: string } }[] };

function parseLine(data: string): StreamLine {
  try {
    return JSON.parse(data) as StreamLine;
  } catch {
    throw new Error("Model request failed: the model sent a reply that couldn't be read");
  }
}

/** Non-streaming call (used for quiz JSON). Returns the reply text. */
export async function chat(messages: LlmMessage[], opts: LlmOptions = {}): Promise<string> {
  const idle = idleController(opts.signal, opts.timeoutMs);
  try {
    const res = await post(body(messages, opts, false), idle.signal);
    let data: { choices?: { message?: { content?: string } }[] };
    try {
      data = (await res.json()) as typeof data;
    } catch {
      if (idle.signal.aborted && idle.signal.reason instanceof Error) throw idle.signal.reason;
      throw new Error("Model request failed: the model sent a reply that couldn't be read");
    }
    const text = data.choices?.[0]?.message?.content ?? "";
    const filter = new ThinkFilter();
    return (filter.push(text) + filter.flush()).trim();
  } finally {
    idle.close();
  }
}

/** Streaming call. Calls onToken for each visible piece of text; returns the full text. */
export async function chatStream(
  messages: LlmMessage[],
  onToken: (text: string) => void,
  opts: LlmOptions = {},
): Promise<string> {
  const idle = idleController(opts.signal, opts.timeoutMs);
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
        const json = parseLine(data);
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
    // Show any text the filter was still holding back, so a reply cut short keeps what arrived
    // (not when the browser left: nobody is listening).
    if (!opts.signal?.aborted) emit(filter.flush());
    if (idle.signal.aborted && idle.signal.reason instanceof Error) throw idle.signal.reason;
    throw err;
  } finally {
    // Always close the model connection, so an error can't leave the model generating.
    idle.close();
  }
}
