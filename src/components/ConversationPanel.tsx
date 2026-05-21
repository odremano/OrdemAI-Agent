"use client";

import { useMemo, useState } from "react";
import type { ConversationListItem, ConversationMode, Message } from "@/lib/db";
import MessageBubble from "@/components/MessageBubble";
import ModeToggle from "@/components/ModeToggle";

interface ConversationPanelProps {
  conversation: ConversationListItem | null;
  messages: Message[];
  busy: boolean;
  onModeChanged: (mode: ConversationMode) => Promise<void>;
  onConversationDeleted: () => Promise<void>;
  onHumanMessageSent: (content: string) => Promise<{ ok: boolean; error?: string }>;
}

export default function ConversationPanel({
  conversation,
  messages,
  busy,
  onModeChanged,
  onConversationDeleted,
  onHumanMessageSent,
}: ConversationPanelProps) {
  const [input, setInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const canSend = useMemo(() => {
    return Boolean(conversation && conversation.mode === "HUMAN" && input.trim().length > 0 && !submitting);
  }, [conversation, input, submitting]);

  async function handleSend() {
    if (!conversation || conversation.mode !== "HUMAN" || !input.trim()) return;

    const content = input.trim();
    setInput("");
    setSubmitting(true);
    setErrorBanner(null);

    const result = await onHumanMessageSent(content);
    if (!result.ok) {
      const err = result.error || "No se pudo enviar el mensaje";
      if (err.includes("131047")) {
        setErrorBanner("Fuera de la ventana de 24h, no se puede enviar texto libre.");
      } else {
        setErrorBanner(err);
      }
    }

    setSubmitting(false);
  }

  async function handleDelete() {
    if (!conversation) return;
    const ok = window.confirm("¿Seguro que quieres borrar esta conversación? Esta acción no se puede deshacer.");
    if (!ok) return;
    await onConversationDeleted();
  }

  if (!conversation) {
    return (
      <section className="flex h-full items-center justify-center rounded-2xl border border-slate-200 bg-white p-6">
        <p className="text-sm text-slate-500">Selecciona una conversación para ver los mensajes.</p>
      </section>
    );
  }

  return (
    <section className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            {conversation.name?.trim() || conversation.phone}
          </p>
          <p className="text-xs text-slate-500">{conversation.phone}</p>
        </div>

        <div className="flex items-center gap-2">
          <ModeToggle
            mode={conversation.mode}
            disabled={busy}
            onChange={(mode) => {
              void onModeChanged(mode);
            }}
          />
          <button
            type="button"
            onClick={() => {
              void handleDelete();
            }}
            className="rounded-lg border border-red-200 px-3 py-1.5 text-sm font-semibold text-red-700 hover:bg-red-50"
          >
            Borrar
          </button>
        </div>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 px-4 py-4">
        {messages.length === 0 ? (
          <p className="text-sm text-slate-500">No hay mensajes todavía.</p>
        ) : (
          messages.map((message) => <MessageBubble key={message.id} message={message} />)
        )}
      </div>

      <footer className="border-t border-slate-200 px-4 py-3">
        {errorBanner ? (
          <p className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {errorBanner}
          </p>
        ) : null}

        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={
              conversation.mode === "HUMAN"
                ? "Escribe un mensaje..."
                : "Cambia a modo HUMAN para responder manualmente"
            }
            rows={2}
            disabled={conversation.mode !== "HUMAN" || submitting}
            className="min-h-12 flex-1 resize-y rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-400 disabled:cursor-not-allowed disabled:bg-slate-100"
          />
          <button
            type="button"
            disabled={!canSend}
            onClick={() => {
              void handleSend();
            }}
            className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            Enviar
          </button>
        </div>
      </footer>
    </section>
  );
}
