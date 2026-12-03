// Slice 0: send a message, watch Qwen's reply stream in.
import { useRef, useState, type FormEvent } from "react";
import { streamPost } from "../api";

export default function TestPage() {
  const [input, setInput] = useState("");
  const [question, setQuestion] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    const message = input.trim();
    if (!message || busy) return;
    setQuestion(message);
    setReply("");
    setError("");
    setInput("");
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await streamPost(
        "/test-chat",
        { message },
        (ev) => {
          if (ev.type === "token") setReply((r) => r + ev.text);
          if (ev.type === "error") setError(ev.error);
        },
        ctrl.signal,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col px-6 py-8">
      <h1 className="text-xl font-semibold">Model test</h1>
      <p className="mt-1 text-sm text-neutral-400">Send a message and the local Qwen reply streams in below.</p>

      <div className="mt-6 flex-1 space-y-4 overflow-y-auto">
        {question && (
          <div className="ml-auto w-fit max-w-[80%] rounded-2xl bg-raised px-4 py-2">{question}</div>
        )}
        {(reply || busy) && (
          <div className="whitespace-pre-wrap leading-relaxed">
            {reply}
            {busy && <span className="ml-0.5 inline-block h-4 w-2 animate-pulse bg-accent align-middle" />}
          </div>
        )}
        {busy && !reply && <p className="text-sm text-neutral-400">Waiting for the model… (the first reply can take a minute)</p>}
        {error && (
          <p className="rounded-lg border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300">{error}</p>
        )}
      </div>

      <form onSubmit={send} className="mt-4 flex gap-2 rounded-2xl border border-line bg-raised p-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Say hi to Qwen…"
          className="flex-1 bg-transparent px-3 py-2 outline-none placeholder:text-neutral-500"
          autoFocus
        />
        {busy ? (
          <button type="button" onClick={() => abortRef.current?.abort()} className="rounded-xl bg-neutral-600 px-4 py-2 text-sm font-medium hover:bg-neutral-500">
            Stop
          </button>
        ) : (
          <button type="submit" disabled={!input.trim()} className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-surface hover:bg-accent-hover disabled:opacity-40">
            Send
          </button>
        )}
      </form>
    </div>
  );
}
