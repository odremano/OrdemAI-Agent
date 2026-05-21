"use client";

import type { Message } from "@/lib/db";

interface MessageBubbleProps {
  message: Message;
}

function formatTime(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleTimeString("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function MessageBubble({ message }: MessageBubbleProps) {
  const isUser = message.role === "user";
  const isHuman = message.role === "human";
  const isAssistant = message.role === "assistant";
  const isOutgoing = isHuman || isAssistant;
  const hasSendError = isOutgoing && !message.wa_message_id;

  const tone = isUser
    ? "bg-white text-slate-900 border border-slate-200"
    : isHuman
      ? "bg-amber-100 text-amber-950 border border-amber-200"
      : "bg-emerald-100 text-emerald-950 border border-emerald-200";

  return (
    <div className={`flex ${isUser ? "justify-start" : "justify-end"}`}>
      <div className={`max-w-[78%] rounded-2xl px-4 py-2.5 shadow-sm ${tone}`}>
        <p className="whitespace-pre-wrap text-sm leading-relaxed">{message.content}</p>
        <div className="mt-1 flex items-center justify-end gap-2 text-[11px] text-slate-500">
          {hasSendError ? (
            <span className="rounded-md bg-red-100 px-1.5 py-0.5 font-semibold text-red-700" title="No se pudo enviar a Graph API">
              !
            </span>
          ) : null}
          <span>{formatTime(message.created_at)}</span>
        </div>
      </div>
    </div>
  );
}
