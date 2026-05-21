import OpenAI from "openai";
import type { Message } from "@/lib/db";
import { SYSTEM_PROMPT } from "@/lib/system-prompt";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

function toLLMRole(role: Message["role"]): "user" | "assistant" {
  if (role === "user") return "user";
  return "assistant";
}

function getClient(): OpenAI {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error("OPENROUTER_API_KEY no configurado");
  }

  return new OpenAI({
    apiKey,
    baseURL: OPENROUTER_BASE_URL,
  });
}

export async function generateAssistantReply(history: Message[]): Promise<string> {
  const model = process.env.OPENROUTER_MODEL ?? "openai/gpt-4o-mini";

  const response = await getClient().chat.completions.create({
    model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      ...history.map((item) => ({
        role: toLLMRole(item.role),
        content: item.content,
      })),
    ],
    temperature: 0.6,
  });

  const content = response.choices[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("OpenRouter devolvió una respuesta vacía");
  }

  return content;
}
