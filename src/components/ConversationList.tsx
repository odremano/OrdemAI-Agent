"use client";

import type { ConversationListItem } from "@/lib/db";

interface ConversationListProps {
  conversations: ConversationListItem[];
  selectedConversationId: number | null;
  onSelect: (conversationId: number) => void;
}

function formatRelative(unixSeconds: number | null): string {
  if (!unixSeconds) return "sin actividad";
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (diff < 60) return "hace segundos";
  if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`;
  return `hace ${Math.floor(diff / 86400)} d`;
}

export default function ConversationList({
  conversations,
  selectedConversationId,
  onSelect,
}: ConversationListProps) {
  return (
    <aside className="h-full overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-4 py-3">
        <p className="text-sm font-semibold text-slate-900">Conversaciones</p>
      </div>

      <div className="h-[calc(100%-53px)] overflow-y-auto">
        {conversations.length === 0 ? (
          <p className="px-4 py-6 text-sm text-slate-500">Todavía no hay conversaciones.</p>
        ) : (
          conversations.map((conversation) => {
            const active = selectedConversationId === conversation.id;
            return (
              <button
                key={conversation.id}
                type="button"
                onClick={() => onSelect(conversation.id)}
                className={`w-full border-b border-slate-100 px-4 py-3 text-left transition hover:bg-slate-50 ${
                  active ? "bg-emerald-50/60" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {conversation.name?.trim() || conversation.phone}
                  </p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      conversation.mode === "AI"
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-amber-100 text-amber-700"
                    }`}
                  >
                    {conversation.mode === "AI" ? "IA" : "HUMANO"}
                  </span>
                </div>
                <p className="mt-1 truncate text-xs text-slate-500">
                  {conversation.last_message_preview || "Sin mensajes"}
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  {formatRelative(conversation.last_message_at)}
                </p>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
