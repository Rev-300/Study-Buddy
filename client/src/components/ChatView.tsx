// A chat with your notes: history, streaming answer, Stop, and the question box.
import { useEffect, useRef, useState } from "react";
import { getChat, listNotes, streamPost } from "../api";
import { Link, navigate } from "../router";
import type { Chat, Message, Source } from "../types";
import Composer from "./Composer";
import MessageBubble from "./MessageBubble";
import { OwlMark } from "./Logo";

type Props = {
  courseId: string;
  chatId?: string;
  createChat: () => Promise<Chat>;
  onChanged: () => void; // chat list needs a refresh (new title / order)
};

export default function ChatView({ courseId, chatId, createChat, onChanged }: Props) {
  const [chat, setChat] = useState<Chat | null>(null);
  const [loadError, setLoadError] = useState("");
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [explaining, setExplaining] = useState<Record<string, boolean>>({});
  const [explainErrors, setExplainErrors] = useState<Record<string, string>>({});
  const [noteCount, setNoteCount] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const explainCtrls = useRef<Record<string, AbortController>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  const abortExplains = () => {
    Object.values(explainCtrls.current).forEach((c) => c.abort());
    explainCtrls.current = {};
    setExplaining({});
  };

  useEffect(() => {
    listNotes(courseId).then((n) => setNoteCount(n.length)).catch(() => setNoteCount(null));
  }, [courseId]);

  useEffect(() => {
    setLoadError("");
    if (chat?.id === chatId) return; // we just created it ourselves
    abortRef.current?.abort(); // leaving a chat (or starting a new one) stops its answer
    abortExplains();
    setExplainErrors({});
    if (!chatId) return setChat(null);
    setChat(null);
    getChat(courseId, chatId).then(setChat).catch((e) => setLoadError((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, chatId]);

  useEffect(() => () => {
    abortRef.current?.abort();
    abortExplains();
  }, []);

  // Keep the newest text in view, unless the user scrolled up to read.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [chat]);

  const patchMessage = (id: string, patch: (m: Message) => Message) =>
    setChat((c) => (c ? { ...c, messages: c.messages.map((m) => (m.id === id ? patch(m) : m)) } : c));

  async function ask(question: string) {
    let current = chat;
    if (!current) {
      current = await createChat();
      setChat(current);
      navigate(`/course/${courseId}/chat/${current.id}`, true);
    }
    const now = new Date().toISOString();
    const tempId = `pending-${Date.now()}`;
    const userMsg: Message = { id: `${tempId}-q`, role: "user", content: question, createdAt: now };
    const answer: Message = { id: tempId, role: "assistant", content: "", sources: [], createdAt: now };
    setChat({ ...current, messages: [...current.messages, userMsg, answer] });
    setStreamingId(tempId);
    stickRef.current = true;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await streamPost(
        `/courses/${courseId}/chats/${current.id}/messages`,
        { content: question },
        (ev) => {
          if (ev.type === "sources") patchMessage(tempId, (m) => ({ ...m, sources: ev.sources as Source[] }));
          if (ev.type === "token") patchMessage(tempId, (m) => ({ ...m, content: m.content + ev.text }));
          if (ev.type === "done" && ev.messageId) patchMessage(tempId, (m) => ({ ...m, id: ev.messageId }));
          if (ev.type === "error") {
            if (ev.messageId) patchMessage(tempId, (m) => ({ ...m, id: ev.messageId! }));
            setErrors((e) => ({ ...e, [tempId]: ev.error }));
          }
        },
        ctrl.signal,
      );
    } catch (err) {
      setErrors((e) => ({ ...e, [tempId]: (err as Error).message }));
    } finally {
      setStreamingId(null);
      abortRef.current = null;
      onChanged();
    }
  }

  async function explain(msg: Message) {
    if (!chat || explaining[msg.id]) return;
    const prev = msg.simpler;
    let targetId = msg.id;
    let full = "";
    let received = false;
    setExplainErrors((e) => ({ ...e, [msg.id]: "" }));
    setExplaining((e) => ({ ...e, [msg.id]: true }));
    const ctrl = new AbortController();
    explainCtrls.current[msg.id] = ctrl;

    if (targetId.startsWith("pending-")) {
      try {
        const fresh = await getChat(courseId, chat.id);
        const match = [...fresh.messages].reverse().find((m) => m.role === "assistant" && m.content === msg.content);
        if (match) {
          targetId = match.id;
          patchMessage(msg.id, (m) => ({ ...m, id: match.id }));
          explainCtrls.current[targetId] = ctrl;
          delete explainCtrls.current[msg.id];
          setExplaining((e) => ({ ...e, [msg.id]: false, [targetId]: true }));
        }
      } catch {
        /* fall back to standalone text/sources below */
      }
    }

    const body = targetId.startsWith("pending-")
      ? { text: msg.content, sources: msg.sources }
      : { chatId: chat.id, messageId: targetId };
    try {
      await streamPost(
        `/courses/${courseId}/explain`,
        body,
        (ev) => {
          if (ev.type === "token") {
            full += ev.text;
            if (full.trim()) {
              received = true;
              patchMessage(targetId, (m) => ({ ...m, simpler: full }));
            }
          }
          if (ev.type === "error") setExplainErrors((e) => ({ ...e, [targetId]: ev.error }));
        },
        ctrl.signal,
      );
    } catch (err) {
      setExplainErrors((e) => ({ ...e, [targetId]: (err as Error).message }));
    } finally {
      if (!received) patchMessage(targetId, (m) => ({ ...m, simpler: prev }));
      delete explainCtrls.current[targetId];
      setExplaining((e) => ({ ...e, [targetId]: false }));
    }
  }

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  if (loadError) {
    return (
      <div className="p-8 text-center text-neutral-400">
        <p>{loadError}</p>
        <Link to={`/course/${courseId}`} className="mt-3 inline-block text-accent underline">Start a new chat</Link>
      </div>
    );
  }
  const messages = chat?.messages ?? [];

  return (
    <div className="flex h-full flex-col">
      <div ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-6 px-6 py-6">
          {noteCount === 0 && (
            <p className="rounded-xl border border-amber-900/60 bg-amber-950/30 px-4 py-3 text-sm text-amber-200">
              This course has no notes yet, so there's nothing to answer from.{" "}
              <Link to={`/course/${courseId}/notes`} className="underline">Upload notes</Link> first.
            </p>
          )}
          {chatId && !chat && <p className="text-center text-sm text-neutral-500">Loading chat…</p>}
          {!chatId && messages.length === 0 && (
            <div className="flex flex-col items-center py-14 text-center">
              <OwlMark size={88} />
              <h2 className="mt-5 font-display text-3xl font-semibold">Ask your notes</h2>
              <p className="mt-2 text-neutral-400">Answers come only from this course's notes, with the page or slide they came from.</p>
            </div>
          )}
          {messages.map((m) => (
            <MessageBubble
              key={m.id}
              courseId={courseId}
              message={m}
              streaming={m.id === streamingId}
              error={errors[m.id]}
              explaining={!!explaining[m.id]}
              explainError={explainErrors[m.id]}
              onExplain={() => explain(m)}
              onStopExplain={() => explainCtrls.current[m.id]?.abort()}
            />
          ))}
        </div>
      </div>
      <Composer busy={!!streamingId} onSend={ask} onStop={() => abortRef.current?.abort()} />
    </div>
  );
}
