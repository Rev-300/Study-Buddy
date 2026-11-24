// The open course's chats, shown under it in the sidebar (DECISIONS #51).
import type { ChatMeta } from "../types";
import SidebarItem from "./SidebarItem";

type Props = {
  courseId: string;
  chats: ChatMeta[];
  loading: boolean;
  activeChatId?: string;
  onNew: () => void;
  onRename: (chatId: string, title: string) => Promise<void>;
  onDelete: (chat: ChatMeta) => void;
};

export default function ChatList({ courseId, chats, loading, activeChatId, onNew, onRename, onDelete }: Props) {
  return (
    <div className="mb-2 ml-3 border-l border-line pl-2">
      <button
        onClick={onNew}
        className="flex w-full items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] text-neutral-300 hover:bg-raised/60"
      >
        <span className="text-accent">+</span> New chat
      </button>
      {loading && chats.length === 0 && <p className="px-3 py-1 text-xs text-neutral-500">Loading chats…</p>}
      {chats.map((c) => (
        <SidebarItem
          key={c.id}
          label={c.title}
          to={`/course/${courseId}/chat/${c.id}`}
          active={c.id === activeChatId}
          maxLength={80}
          small
          onRename={(t) => onRename(c.id, t)}
          onDelete={() => onDelete(c)}
        />
      ))}
    </div>
  );
}
