import {
  getConversationById,
  getMessages,
  insertMessage,
  updateMessageWaId,
} from "@/lib/db";
import { sendTextMessage } from "@/lib/meta/client";
import { NextResponse, type NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface Ctx {
  params: Promise<{ conversationId: string }>;
}

function parseConversationId(raw: string): number | null {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) return null;
  return id;
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  const { conversationId } = await params;
  const id = parseConversationId(conversationId);

  if (!id) {
    return NextResponse.json({ error: "conversationId inválido" }, { status: 400 });
  }

  return NextResponse.json(
    { messages: getMessages(id, 200) },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const { conversationId } = await params;
  const id = parseConversationId(conversationId);

  if (!id) {
    return NextResponse.json({ error: "conversationId inválido" }, { status: 400 });
  }

  const convo = getConversationById(id);
  if (!convo) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "json inválido" }, { status: 400 });
  }

  const content =
    body && typeof body === "object" && typeof (body as { content?: unknown }).content === "string"
      ? (body as { content: string }).content.trim()
      : "";

  if (!content) {
    return NextResponse.json({ error: "content requerido" }, { status: 400 });
  }

  if (convo.mode !== "HUMAN") {
    return NextResponse.json(
      { error: "La conversación está en modo AI" },
      { status: 409 }
    );
  }

  const messageId = insertMessage(convo.id, "human", content, null);

  try {
    const { wa_message_id } = await sendTextMessage(convo.phone, content);
    updateMessageWaId(messageId, wa_message_id);
    return NextResponse.json({ ok: true, messageId });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        messageId,
        error: String(error instanceof Error ? error.message : error),
      },
      { status: 502 }
    );
  }
}
