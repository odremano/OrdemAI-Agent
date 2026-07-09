import {
  getConversationById,
  getOrCreateConversation,
  getRecentHistory,
  insertMessage,
  markMessageProcessed,
  updateMessageWaId,
  wasMessageProcessed,
} from "@/lib/db";
import { tryHandleFinanceFlow } from "@/lib/finance/orchestrator";
import { sendTextMessage } from "@/lib/meta/client";
import { generateAssistantReply } from "@/lib/openrouter";

type AnyRecord = Record<string, unknown>;

function asArray(value: unknown): AnyRecord[] {
  return Array.isArray(value) ? (value as AnyRecord[]) : [];
}

function getTextBody(message: AnyRecord): string | null {
  const text = message.text;
  if (!text || typeof text !== "object") return null;
  const body = (text as AnyRecord).body;
  return typeof body === "string" ? body : null;
}

async function handleIncomingMessage(msg: AnyRecord, pushName: string | null): Promise<void> {
  const type = typeof msg.type === "string" ? msg.type : "";
  if (type !== "text") {
    console.log(`[wh] mensaje no-text (${type || "unknown"}), ignorado`);
    return;
  }

  const waMsgId = typeof msg.id === "string" ? msg.id : "";
  const phone = typeof msg.from === "string" ? msg.from : "";
  const text = getTextBody(msg);

  if (!waMsgId || !phone || !text) {
    console.log("[wh] mensaje inválido, faltan id/from/text");
    return;
  }

  if (wasMessageProcessed(waMsgId)) {
    console.log(`[wh] mensaje ${waMsgId} ya procesado, ignorando`);
    return;
  }

  markMessageProcessed(waMsgId);
  console.log(`[wh] <- mensaje de ${phone}: ${JSON.stringify(text)}`);

  const conversation = getOrCreateConversation(phone, pushName);
  insertMessage(conversation.id, "user", text, waMsgId);

  const freshConversation = getConversationById(conversation.id);
  if (!freshConversation || freshConversation.mode !== "AI") {
    return;
  }

  try {
    const finance = await tryHandleFinanceFlow({
      phone,
      text,
    });

    if (finance.handled) {
      const reply = finance.reply?.trim();
      if (!reply) return;

      const replyMessageId = insertMessage(conversation.id, "assistant", reply, null);
      const sent = await sendTextMessage(phone, reply);
      updateMessageWaId(replyMessageId, sent.wa_message_id);
      console.log(`[wh] -> enviado (finance) a ${phone} (wamid: ${sent.wa_message_id})`);
      return;
    }
  } catch (error) {
    console.error("[finance] error en orquestación:", error);
    const reply = "No pude completar la operación financiera ahora. Revisa la configuración de Sure o intenta nuevamente en unos minutos.";
    const replyMessageId = insertMessage(conversation.id, "assistant", reply, null);
    const sent = await sendTextMessage(phone, reply);
    updateMessageWaId(replyMessageId, sent.wa_message_id);
    return;
  }

  const history = getRecentHistory(conversation.id, 20);
  const startedAt = Date.now();

  try {
    const reply = await generateAssistantReply(history);
    console.log(`[wh] LLM en ${Date.now() - startedAt}ms`);

    const replyMessageId = insertMessage(conversation.id, "assistant", reply, null);
    const sent = await sendTextMessage(phone, reply);
    updateMessageWaId(replyMessageId, sent.wa_message_id);

    console.log(`[wh] -> enviado a ${phone} (wamid: ${sent.wa_message_id})`);
  } catch (error) {
    console.error("[wh] error en respuesta AI:", error);
  }
}

export async function processWebhookPayload(payload: unknown): Promise<void> {
  if (!payload || typeof payload !== "object") return;
  const obj = payload as AnyRecord;

  if (obj.object !== "whatsapp_business_account") {
    return;
  }

  for (const entry of asArray(obj.entry)) {
    for (const change of asArray(entry.changes)) {
      if (change.field !== "messages") continue;
      const value = (change.value ?? {}) as AnyRecord;

      for (const status of asArray(value.statuses)) {
        const statusId = typeof status.id === "string" ? status.id : "unknown";
        const statusValue = typeof status.status === "string" ? status.status : "unknown";
        console.log(`[webhook] status ${statusValue} para ${statusId}`);
      }

      const nameByPhone = new Map<string, string | null>();
      for (const contact of asArray(value.contacts)) {
        const waId = typeof contact.wa_id === "string" ? contact.wa_id : null;
        const profile = (contact.profile ?? {}) as AnyRecord;
        const name = typeof profile.name === "string" ? profile.name : null;
        if (waId) {
          nameByPhone.set(waId, name);
        }
      }

      for (const message of asArray(value.messages)) {
        const from = typeof message.from === "string" ? message.from : "";
        await handleIncomingMessage(message, nameByPhone.get(from) ?? null);
      }
    }
  }
}
