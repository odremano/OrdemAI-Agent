import { getConversationById, setMode } from "@/lib/db";
import { NextResponse, type NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface Ctx {
  params: Promise<{ conversationId: string }>;
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const { conversationId } = await params;
  const id = Number(conversationId);

  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "conversationId inválido" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "json inválido" }, { status: 400 });
  }

  const mode =
    body && typeof body === "object" && (body as { mode?: unknown }).mode
      ? String((body as { mode: unknown }).mode)
      : "";

  if (mode !== "AI" && mode !== "HUMAN") {
    return NextResponse.json({ error: "mode inválido" }, { status: 400 });
  }

  const convo = getConversationById(id);
  if (!convo) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  setMode(id, mode);
  return NextResponse.json({ ok: true, mode });
}
