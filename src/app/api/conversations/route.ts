import { listConversations } from "@/lib/db";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ conversations: listConversations() }, { headers: { "Cache-Control": "no-store" } });
}
