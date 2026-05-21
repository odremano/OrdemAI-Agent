"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import ConfigScreen from "@/components/ConfigScreen";
import ConversationList from "@/components/ConversationList";
import ConversationPanel from "@/components/ConversationPanel";
import DashboardHeader from "@/components/DashboardHeader";
import type { ConversationListItem, ConversationMode, Message } from "@/lib/db";

type ConnectionStatus = {
  status: "missing_config" | "error" | "connected";
  missing?: string[];
  message?: string;
  phone?: string;
  verified_name?: string;
  quality?: string;
  verify_token?: string | null;
};

type ConversationsResponse = { conversations: ConversationListItem[] };
type MessagesResponse = { messages: Message[] };

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const msg =
      data && typeof data === "object" && "error" in data
        ? String((data as { error?: string }).error)
        : `HTTP ${res.status}`;
    throw new Error(msg);
  }

  return data as T;
}

export default function ConnectionGate() {
  const [status, setStatus] = useState<ConnectionStatus | null>(null);
  const [testingConnection, setTestingConnection] = useState(false);

  const [conversations, setConversations] = useState<ConversationListItem[]>([]);
  const [selectedConversationId, setSelectedConversationId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [busyPanel, setBusyPanel] = useState(false);

  const selectedConversation = useMemo(() => {
    if (!selectedConversationId) return null;
    return conversations.find((conversation) => conversation.id === selectedConversationId) ?? null;
  }, [conversations, selectedConversationId]);

  const refreshConnectionStatus = useCallback(async () => {
    setTestingConnection(true);
    try {
      const nextStatus = await fetchJson<ConnectionStatus>("/api/connection/status");
      setStatus(nextStatus);
    } catch (error) {
      setStatus({
        status: "error",
        message: String(error instanceof Error ? error.message : error),
      });
    } finally {
      setTestingConnection(false);
    }
  }, []);

  const refreshConversations = useCallback(async () => {
    try {
      const data = await fetchJson<ConversationsResponse>("/api/conversations");
      setConversations(data.conversations);

      if (!selectedConversationId && data.conversations.length > 0) {
        setSelectedConversationId(data.conversations[0].id);
        return;
      }

      if (selectedConversationId) {
        const stillExists = data.conversations.some((item) => item.id === selectedConversationId);
        if (!stillExists) {
          setSelectedConversationId(data.conversations[0]?.id ?? null);
          setMessages([]);
        }
      }
    } catch (error) {
      console.error("[ui] error refrescando conversaciones:", error);
    }
  }, [selectedConversationId]);

  const refreshMessages = useCallback(async () => {
    if (!selectedConversationId) {
      setMessages([]);
      return;
    }

    try {
      const data = await fetchJson<MessagesResponse>(`/api/messages/${selectedConversationId}`);
      setMessages(data.messages);
    } catch (error) {
      console.error("[ui] error refrescando mensajes:", error);
    }
  }, [selectedConversationId]);

  useEffect(() => {
    void refreshConnectionStatus();
  }, [refreshConnectionStatus]);

  useEffect(() => {
    if (status?.status === "connected") {
      void refreshConversations();
      void refreshMessages();
      const id = window.setInterval(() => {
        void refreshConversations();
        void refreshMessages();
      }, 2000);
      return () => window.clearInterval(id);
    }

    const id = window.setInterval(() => {
      void refreshConnectionStatus();
    }, 2500);

    return () => window.clearInterval(id);
  }, [status?.status, refreshConnectionStatus, refreshConversations, refreshMessages]);

  if (!status) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <p className="text-sm text-slate-500">Verificando configuración...</p>
      </main>
    );
  }

  if (status.status !== "connected") {
    return <ConfigScreen status={status} />;
  }

  async function handleModeChanged(mode: ConversationMode) {
    if (!selectedConversation) return;
    setBusyPanel(true);
    try {
      await fetchJson(`/api/mode/${selectedConversation.id}`, {
        method: "POST",
        body: JSON.stringify({ mode }),
      });
      await refreshConversations();
    } finally {
      setBusyPanel(false);
    }
  }

  async function handleConversationDeleted() {
    if (!selectedConversation) return;
    setBusyPanel(true);
    try {
      await fetchJson(`/api/conversations/${selectedConversation.id}`, { method: "DELETE" });
      await refreshConversations();
      await refreshMessages();
    } finally {
      setBusyPanel(false);
    }
  }

  async function handleHumanMessageSent(content: string): Promise<{ ok: boolean; error?: string }> {
    if (!selectedConversation) return { ok: false, error: "No hay conversación seleccionada" };

    try {
      const res = await fetch(`/api/messages/${selectedConversation.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "human", content }),
      });

      const data = (await res.json()) as { ok?: boolean; error?: string };
      await refreshConversations();
      await refreshMessages();

      if (!res.ok) {
        return { ok: false, error: data.error ?? `HTTP ${res.status}` };
      }

      if (!data.ok) {
        return { ok: false, error: data.error ?? "No se pudo enviar" };
      }

      return { ok: true };
    } catch (error) {
      return { ok: false, error: String(error instanceof Error ? error.message : error) };
    }
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-[1400px] flex-col gap-4 px-4 py-4 sm:px-6 sm:py-6">
      <DashboardHeader
        phoneLabel={status.phone ?? "-"}
        verifiedName={status.verified_name}
        quality={status.quality}
        testing={testingConnection}
        onTestConnection={refreshConnectionStatus}
      />

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[320px_1fr]">
        <ConversationList
          conversations={conversations}
          selectedConversationId={selectedConversationId}
          onSelect={setSelectedConversationId}
        />

        <ConversationPanel
          conversation={selectedConversation}
          messages={messages}
          busy={busyPanel}
          onModeChanged={handleModeChanged}
          onConversationDeleted={handleConversationDeleted}
          onHumanMessageSent={handleHumanMessageSent}
        />
      </div>
    </main>
  );
}
