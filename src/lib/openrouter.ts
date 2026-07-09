import OpenAI from "openai";
import type { Message } from "@/lib/db";
import { SYSTEM_PROMPT } from "@/lib/system-prompt";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

function getMaxTokens(): number {
  const raw = process.env.OPENROUTER_MAX_TOKENS;
  if (!raw) return 600;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return 600;
  return Math.floor(parsed);
}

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

export interface FinanceCategoryCandidate {
  id: string;
  name: string;
}

export async function generateAssistantReply(history: Message[]): Promise<string> {
  const model = process.env.OPENROUTER_MODEL ?? "openai/gpt-4o-mini";
  const maxTokens = getMaxTokens();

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
    max_tokens: maxTokens,
  });

  const content = response.choices[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("OpenRouter devolvió una respuesta vacía");
  }

  return content;
}

export async function chooseFinanceCategory(input: {
  nature: "expense" | "income";
  amount: number;
  currency: string;
  description: string;
  categories: FinanceCategoryCandidate[];
}): Promise<string | null> {
  if (input.categories.length === 0) return null;

  const categoryList = input.categories
    .slice(0, 120)
    .map((category) => `- ${category.id}: ${category.name}`)
    .join("\n");

  const response = await getClient().chat.completions.create({
    model: process.env.OPENROUTER_MODEL ?? "openai/gpt-4o-mini",
    messages: [
      {
        role: "system",
        content:
          "Eres un clasificador de categorias financieras. Debes responder solo con el id exacto de una categoria existente. No expliques nada. Si ninguna aplica, responde null.",
      },
      {
        role: "user",
        content: [
          `Tipo: ${input.nature}`,
          `Monto: ${input.amount} ${input.currency}`,
          `Descripcion: ${input.description}`,
          "Categorias disponibles:",
          categoryList,
        ].join("\n"),
      },
    ],
    temperature: 0.1,
    max_tokens: 30,
  });

  const content = response.choices[0]?.message?.content?.trim();
  if (!content || content.toLowerCase() === "null") return null;

  const cleaned = content.replace(/^['"]|['"]$/g, "").trim();
  return input.categories.some((category) => category.id === cleaned) ? cleaned : null;
}
