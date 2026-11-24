// The open course's chat list (for the sidebar), kept in one place so the sidebar and chat view agree.
import { useCallback, useEffect, useState } from "react";
import { createChat, deleteChat, listChats, renameChat } from "../api";
import type { ChatMeta } from "../types";

export function useChats(courseId: string | undefined) {
  const [chats, setChats] = useState<ChatMeta[]>([]);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!courseId) return setChats([]);
    setLoading(true);
    try {
      setChats(await listChats(courseId));
    } catch {
      setChats([]);
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => void reload(), [reload]);

  /** Move a chat to the top with a new title/time (after a question is asked in it). */
  const touch = useCallback((meta: ChatMeta) => {
    setChats((list) => [meta, ...list.filter((c) => c.id !== meta.id)]);
  }, []);

  return {
    chats,
    loading,
    reload,
    touch,
    create: async () => {
      const chat = await createChat(courseId!);
      const { messages: _m, ...meta } = chat;
      setChats((list) => [meta, ...list]);
      return chat;
    },
    rename: async (chatId: string, title: string) => {
      const meta = await renameChat(courseId!, chatId, title);
      setChats((list) => [meta, ...list.filter((c) => c.id !== chatId)]);
    },
    remove: async (chatId: string) => {
      await deleteChat(courseId!, chatId);
      setChats((list) => list.filter((c) => c.id !== chatId));
    },
  };
}
