type RequestMethod = "GET" | "POST" | "PATCH" | "DELETE";

interface RequestOptions {
  method?: RequestMethod;
  query?: Record<string, string>;
  jsonBody?: unknown;
}

export type SureCurrency = "ARS" | "USD";
export type SureTransactionNature = "expense" | "income";

export interface SureTransactionInput {
  account_id?: string;
  date: string;
  amount: number;
  name: string;
  description?: string;
  notes?: string;
  currency: SureCurrency;
  category_id?: string;
  merchant_id?: string;
  nature: SureTransactionNature;
  tag_ids?: string[];
}

function getBaseUrl(): string {
  const raw = process.env.SURE_BASE_URL?.trim();
  if (!raw) {
    throw new Error("SURE_BASE_URL no configurado");
  }

  if (/^https?:\/\//i.test(raw)) {
    return raw;
  }

  return `http://${raw}`;
}

function requireApiKey(): string {
  const apiKey = process.env.SURE_API_KEY;
  if (!apiKey) {
    throw new Error("SURE_API_KEY no configurado");
  }
  return apiKey;
}

function buildUrl(path: string, query?: Record<string, string>): string {
  const url = new URL(path, getBaseUrl());
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      url.searchParams.set(key, value);
    }
  }
  return url.toString();
}

function omitUndefined<T extends Record<string, unknown>>(input: T): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
}

async function requestJson(path: string, options: RequestOptions = {}): Promise<unknown> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {
    "X-Api-Key": requireApiKey(),
  };

  let body: string | undefined;
  if (options.jsonBody !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.jsonBody);
  }

  const response = await fetch(buildUrl(path, options.query), {
    method,
    headers,
    body,
  });

  const rawText = await response.text();
  const contentType = response.headers.get("content-type") ?? "";
  let payload: unknown = rawText;

  if (contentType.includes("application/json") && rawText.trim().length > 0) {
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = rawText;
    }
  }

  if (!response.ok) {
    throw new Error(`Sure ${response.status} ${path}: ${typeof payload === "string" ? payload : JSON.stringify(payload)}`);
  }

  return payload;
}

export async function listAccounts(page = 1, perPage = 25): Promise<unknown> {
  return requestJson("/api/v1/accounts", {
    query: {
      page: String(page),
      per_page: String(perPage),
    },
  });
}

export async function listCategories(): Promise<unknown> {
  return requestJson("/api/v1/categories");
}

export async function listTransactions(page = 1, perPage = 25): Promise<unknown> {
  return requestJson("/api/v1/transactions", {
    query: {
      page: String(page),
      per_page: String(perPage),
    },
  });
}

export async function createTransaction(input: SureTransactionInput): Promise<unknown> {
  return requestJson("/api/v1/transactions", {
    method: "POST",
    jsonBody: {
      transaction: omitUndefined({
        account_id: input.account_id,
        date: input.date,
        amount: input.amount,
        name: input.name,
        description: input.description,
        notes: input.notes,
        currency: input.currency,
        category_id: input.category_id,
        merchant_id: input.merchant_id,
        nature: input.nature,
        tag_ids: input.tag_ids,
      }),
    },
  });
}
