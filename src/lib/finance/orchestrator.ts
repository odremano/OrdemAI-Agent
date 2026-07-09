import {
  createTransaction,
  listAccounts,
  listCategories,
  listTransactions,
  type SureCurrency,
  type SureTransactionInput,
  type SureTransactionNature,
} from "@/lib/finance/client";
import { chooseFinanceCategory, type FinanceCategoryCandidate } from "@/lib/openrouter";
import {
  clearSessionContext,
  getSessionContext,
  normalizePhone,
  setSessionContext,
  type SessionContext,
  withSessionLock,
} from "@/lib/session-context";

type AnyRecord = Record<string, unknown>;

interface OrchestratorInput {
  phone: string;
  text: string;
}

interface OrchestratorResult {
  handled: boolean;
  reply?: string;
}

interface ParsedTransactionCommand {
  nature: SureTransactionNature;
  amount: number;
  currency: SureCurrency;
  description: string;
}

interface PendingFinanceTransaction {
  transaction: SureTransactionInput;
  category_name: string | null;
  account_name: string | null;
}

interface FinanceAccountOption {
  id: string;
  label: string;
  description?: string;
}

function enabled(): boolean {
  const raw = process.env.SURE_FINANCE_ENABLED;
  if (!raw) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

function allowedPhones(): Set<string> {
  const raw = process.env.FINANCE_ALLOWED_PHONES ?? "";
  return new Set(
    raw
      .split(",")
      .map((phone) => normalizePhone(phone))
      .filter(Boolean)
  );
}

function isAllowedPhone(phone: string): boolean {
  const allowed = allowedPhones();
  return allowed.size > 0 && allowed.has(normalizePhone(phone));
}

function normalizeSpaces(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s.,-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function asRecord(value: unknown): AnyRecord {
  if (!value || typeof value !== "object") return {};
  return value as AnyRecord;
}

function pickString(obj: AnyRecord, keys: string[]): string | null {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

function extractFirstArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  const obj = asRecord(payload);
  for (const key of ["data", "results", "items", "accounts", "categories", "transactions", "tags"]) {
    if (Array.isArray(obj[key])) return obj[key] as unknown[];
  }
  return [];
}

function parseCategories(payload: unknown): FinanceCategoryCandidate[] {
  return extractFirstArray(payload)
    .map((item) => {
      const rec = asRecord(item);
      const nested = asRecord(rec.category);
      const source = Object.keys(nested).length > 0 ? nested : rec;
      const id = pickString(source, ["id", "uuid", "category_id"]);
      const name = pickString(source, ["name", "nombre", "label", "title"]);
      if (!id || !name) return null;
      return { id, name } satisfies FinanceCategoryCandidate;
    })
    .filter((item): item is FinanceCategoryCandidate => Boolean(item));
}

function parseAccounts(payload: unknown): FinanceAccountOption[] {
  return extractFirstArray(payload)
    .map((item) => {
      const rec = asRecord(item);
      const nested = asRecord(rec.account);
      const source = Object.keys(nested).length > 0 ? nested : rec;
      const id = pickString(source, ["id", "uuid", "account_id"]);
      const label = pickString(source, ["name", "nombre", "label", "display_name", "title"]);
      if (!id || !label) return null;

      const balance = pickString(source, ["balance", "current_balance"]);
      const currency = pickString(source, ["currency", "currency_code"]);
      const description = balance ? `${balance}${currency ? ` ${currency}` : ""}` : currency;
      const option: FinanceAccountOption = { id, label };
      if (description) option.description = description;
      return option;
    })
    .filter((item): item is FinanceAccountOption => Boolean(item));
}

function formatSimpleList(title: string, payload: unknown, limit: number, keys: string[]): string {
  const items = extractFirstArray(payload).slice(0, limit);
  if (items.length === 0) return `${title}\nNo encontré resultados.`;

  const lines = [title];
  for (const item of items) {
    const rec = asRecord(item);
    const nested = asRecord(rec.account ?? rec.category ?? rec.transaction);
    const source = Object.keys(nested).length > 0 ? nested : rec;
    const label = pickString(source, keys) ?? pickString(source, ["id", "uuid"]) ?? "Sin nombre";
    const amount = pickString(source, ["balance", "amount", "current_balance"]);
    const currency = pickString(source, ["currency", "currency_code"]);
    const suffix = amount ? ` - ${amount}${currency ? ` ${currency}` : ""}` : "";
    lines.push(`- ${label}${suffix}`);
  }

  return lines.join("\n");
}

function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/[^\d.,]/g, "");
  if (!cleaned) return null;

  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");
  const hasComma = lastComma >= 0;
  const hasDot = lastDot >= 0;

  if (hasComma !== hasDot) {
    const separator = hasComma ? "," : ".";
    const separatorIndex = hasComma ? lastComma : lastDot;
    const digitsAfter = cleaned.length - separatorIndex - 1;
    if (digitsAfter === 3) {
      const amount = Number(cleaned.replaceAll(separator, ""));
      return Number.isFinite(amount) && amount > 0 ? amount : null;
    }
  }

  const decimalSeparator = lastComma > lastDot ? "," : lastDot >= 0 ? "." : null;

  let normalized = cleaned;
  if (decimalSeparator) {
    const thousandsSeparator = decimalSeparator === "," ? "." : ",";
    normalized = normalized.replaceAll(thousandsSeparator, "");
    if (decimalSeparator === ",") normalized = normalized.replace(",", ".");
  }

  const amount = Number(normalized);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function formatAccountOptions(accounts: FinanceAccountOption[]): string {
  const lines = ["Elige la cuenta para registrar este movimiento:"];
  accounts.slice(0, 10).forEach((account, index) => {
    const suffix = account.description ? ` - ${account.description}` : "";
    lines.push(`${index + 1}) ${account.label}${suffix}`);
  });
  lines.push("Responde con el número o nombre de la cuenta, o CANCELAR.");
  return lines.join("\n");
}

function resolveAccount(input: string, accounts: FinanceAccountOption[]): FinanceAccountOption | null {
  const cleaned = input.trim();
  if (!cleaned) return null;

  if (/^\d+$/.test(cleaned)) {
    const index = Number(cleaned) - 1;
    if (index >= 0 && index < accounts.length) return accounts[index];
  }

  const normalized = normalizeSpaces(cleaned);
  const byId = accounts.find((account) => account.id === cleaned);
  if (byId) return byId;

  const exact = accounts.find((account) => normalizeSpaces(account.label) === normalized);
  if (exact) return exact;

  const partialMatches = accounts.filter((account) => normalizeSpaces(account.label).includes(normalized));
  return partialMatches.length === 1 ? partialMatches[0] : null;
}

async function getAccountOptions(): Promise<FinanceAccountOption[]> {
  return parseAccounts(await listAccounts(1, 25));
}

function getConfiguredAccount(): FinanceAccountOption | null {
  const id = process.env.SURE_DEFAULT_ACCOUNT_ID?.trim();
  if (!id) return null;
  return { id, label: "Cuenta configurada" };
}

async function resolveAccountForPending(): Promise<FinanceAccountOption | FinanceAccountOption[] | null> {
  const configured = getConfiguredAccount();
  if (configured) return configured;

  const accounts = await getAccountOptions();
  if (accounts.length <= 1) return accounts[0] ?? null;
  return accounts;
}

function detectCurrency(text: string): SureCurrency {
  const normalized = normalizeSpaces(text);
  if (/\b(usd|us\$|dolar|dolares)\b/.test(normalized)) return "USD";
  return "ARS";
}

function removeCurrencyWords(text: string): string {
  return text
    .replace(/\b(usd|us\$|d[oó]lar(?:es)?|ars|peso(?:s)?)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseTransactionCommand(text: string): ParsedTransactionCommand | null {
  const trimmed = text.trim();
  const normalized = normalizeSpaces(trimmed);
  const nature: SureTransactionNature | null = /^\b(gasto|gaste|egreso)\b/.test(normalized)
    ? "expense"
    : /^\b(ingreso|ingrese|cobre|cobro)\b/.test(normalized)
      ? "income"
      : null;

  if (!nature) return null;

  const amountMatch = trimmed.match(/\d[\d.,]*/);
  if (!amountMatch) return null;

  const amount = parseAmount(amountMatch[0]);
  if (!amount) return null;

  const afterAmount = trimmed.slice((amountMatch.index ?? 0) + amountMatch[0].length);
  const description = removeCurrencyWords(afterAmount);
  if (!description) return null;

  return {
    nature,
    amount,
    currency: detectCurrency(trimmed),
    description,
  };
}

function findMentionedCategory(description: string, categories: FinanceCategoryCandidate[]): FinanceCategoryCandidate | null {
  const normalizedDescription = normalizeSpaces(description);
  const sorted = [...categories].sort((a, b) => b.name.length - a.name.length);
  return sorted.find((category) => {
    const normalizedName = normalizeSpaces(category.name);
    return normalizedName.length > 0 && new RegExp(`(^|\\s)${escapeRegExp(normalizedName)}(\\s|$)`).test(normalizedDescription);
  }) ?? null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function removeCategoryFromDescription(description: string, category: FinanceCategoryCandidate | null): string {
  if (!category) return description.trim();
  const categoryWords = new Set(normalizeSpaces(category.name).split(" ").filter(Boolean));
  const remaining = description
    .split(/\s+/)
    .filter((word) => !categoryWords.has(normalizeSpaces(word)))
    .join(" ")
    .trim();
  return remaining || description.trim();
}

function todayDate(): string {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isFinanceIntent(text: string): boolean {
  const normalized = normalizeSpaces(text);
  return /\b(gasto|gaste|egreso|ingreso|ingrese|cobre|cobro|saldo|cuentas|categorias|categoria|movimientos|transacciones)\b/.test(
    normalized
  );
}

function pendingFromContext(context: SessionContext): PendingFinanceTransaction | null {
  const pending = asRecord(context.data?.pending_transaction);
  const transaction = asRecord(pending.transaction);
  const amount = transaction.amount;
  const name = transaction.name;
  const date = transaction.date;
  const currency = transaction.currency;
  const nature = transaction.nature;

  if (
    typeof amount !== "number" ||
    typeof name !== "string" ||
    typeof date !== "string" ||
    (currency !== "ARS" && currency !== "USD") ||
    (nature !== "expense" && nature !== "income")
  ) {
    return null;
  }

  return {
    transaction: {
      account_id: typeof transaction.account_id === "string" ? transaction.account_id : undefined,
      date,
      amount,
      name,
      description: typeof transaction.description === "string" ? transaction.description : undefined,
      notes: typeof transaction.notes === "string" ? transaction.notes : undefined,
      currency,
      category_id: typeof transaction.category_id === "string" ? transaction.category_id : undefined,
      merchant_id: typeof transaction.merchant_id === "string" ? transaction.merchant_id : undefined,
      nature,
      tag_ids: Array.isArray(transaction.tag_ids) ? transaction.tag_ids.filter((item): item is string => typeof item === "string") : undefined,
    },
    category_name: typeof pending.category_name === "string" ? pending.category_name : null,
    account_name: typeof pending.account_name === "string" ? pending.account_name : null,
  };
}

async function buildPendingTransaction(parsed: ParsedTransactionCommand): Promise<PendingFinanceTransaction> {
  const categories = parseCategories(await listCategories());
  const mentioned = findMentionedCategory(parsed.description, categories);
  const categoryId = mentioned?.id ?? (await chooseFinanceCategory({
    nature: parsed.nature,
    amount: parsed.amount,
    currency: parsed.currency,
    description: parsed.description,
    categories,
  }));
  const category = categories.find((item) => item.id === categoryId) ?? mentioned;
  const name = removeCategoryFromDescription(parsed.description, category);

  return {
    transaction: {
      date: todayDate(),
      amount: parsed.amount,
      name,
      description: parsed.description,
      currency: parsed.currency,
      category_id: category?.id,
      nature: parsed.nature,
    },
    category_name: category?.name ?? null,
    account_name: null,
  };
}

function confirmationReply(pending: PendingFinanceTransaction): string {
  const type = pending.transaction.nature === "expense" ? "gasto" : "ingreso";
  const category = pending.category_name ?? "Sin categoria";
  const account = pending.account_name ?? "Sin cuenta";
  return [
    "Voy a registrar:",
    `Tipo: ${type}`,
    `Monto: ${pending.transaction.amount} ${pending.transaction.currency}`,
    `Nombre: ${pending.transaction.name}`,
    `Cuenta: ${account}`,
    `Categoria: ${category}`,
    "Responde CONFIRMAR para guardar o CANCELAR.",
  ].join("\n");
}

async function handleFinanceContext(phone: string, text: string, context: SessionContext): Promise<OrchestratorResult> {
  if (context.step !== "WAITING_CONFIRMATION" && context.step !== "WAITING_ACCOUNT") {
    await clearSessionContext(phone);
    return { handled: true, reply: "Reinicié el flujo financiero. Escribime de nuevo el movimiento." };
  }

  const normalized = normalizeSpaces(text);
  if (normalized.includes("cancel")) {
    await clearSessionContext(phone);
    return { handled: true, reply: "Cancelado. No registré ningún movimiento." };
  }

  if (context.step === "WAITING_ACCOUNT") {
    const pending = pendingFromContext(context);
    const accounts = Array.isArray(context.data?.account_options)
      ? (context.data.account_options as FinanceAccountOption[])
      : [];
    const account = resolveAccount(text, accounts);

    if (!pending || accounts.length === 0) {
      await clearSessionContext(phone);
      return { handled: true, reply: "Se perdió el movimiento pendiente. Escribime el gasto o ingreso nuevamente." };
    }

    if (!account) {
      return { handled: true, reply: formatAccountOptions(accounts) };
    }

    const nextPending: PendingFinanceTransaction = {
      ...pending,
      transaction: {
        ...pending.transaction,
        account_id: account.id,
      },
      account_name: account.label,
    };

    await setSessionContext(phone, {
      module: "FINANCE",
      step: "WAITING_CONFIRMATION",
      data: {
        pending_transaction: nextPending,
      },
    });

    return { handled: true, reply: confirmationReply(nextPending) };
  }

  if (!normalized.includes("confirm")) {
    const pending = pendingFromContext(context);
    return {
      handled: true,
      reply: pending ? `${confirmationReply(pending)}\nSi quieres descartarlo, responde CANCELAR.` : "Responde CONFIRMAR o CANCELAR.",
    };
  }

  const pending = pendingFromContext(context);
  if (!pending) {
    await clearSessionContext(phone);
    return { handled: true, reply: "Se perdió el movimiento pendiente. Escribime el gasto o ingreso nuevamente." };
  }

  if (!pending.transaction.account_id) {
    const accountResult = await resolveAccountForPending();
    if (!accountResult) {
      return { handled: true, reply: "No encontré cuentas en Sure para registrar el movimiento." };
    }

    if (Array.isArray(accountResult)) {
      await setSessionContext(phone, {
        module: "FINANCE",
        step: "WAITING_ACCOUNT",
        data: {
          pending_transaction: pending,
          account_options: accountResult,
        },
      });
      return { handled: true, reply: formatAccountOptions(accountResult) };
    }

    pending.transaction.account_id = accountResult.id;
    pending.account_name = accountResult.label;
  }

  await createTransaction(pending.transaction);
  await clearSessionContext(phone);

  const type = pending.transaction.nature === "expense" ? "gasto" : "ingreso";
  const category = pending.category_name ? ` en ${pending.category_name}` : "";
  return {
    handled: true,
    reply: `Listo, registré el ${type} de ${pending.transaction.amount} ${pending.transaction.currency}${category}.`,
  };
}

async function handleReadCommand(text: string): Promise<OrchestratorResult> {
  const normalized = normalizeSpaces(text);
  if (/\b(saldo|cuentas)\b/.test(normalized)) {
    return { handled: true, reply: formatSimpleList("Cuentas:", await listAccounts(1, 10), 10, ["name", "nombre", "label"]) };
  }

  if (/\b(categorias|categoria)\b/.test(normalized)) {
    return { handled: true, reply: formatSimpleList("Categorias:", await listCategories(), 20, ["name", "nombre", "label"]) };
  }

  if (/\b(movimientos|transacciones)\b/.test(normalized)) {
    return { handled: true, reply: formatSimpleList("Ultimos movimientos:", await listTransactions(1, 10), 10, ["name", "nombre", "description"]) };
  }

  return { handled: false };
}

export async function tryHandleFinanceFlow(input: OrchestratorInput): Promise<OrchestratorResult> {
  if (!enabled()) return { handled: false };

  const phone = normalizePhone(input.phone);
  const text = input.text.trim();
  if (!phone || !text) return { handled: false };

  return withSessionLock(phone, async () => {
    const context = await getSessionContext(phone);
    const hasFinanceContext = context?.module === "FINANCE";
    const financeIntent = isFinanceIntent(text);

    if (!hasFinanceContext && !financeIntent) {
      return { handled: false };
    }

    if (!isAllowedPhone(phone)) {
      if (hasFinanceContext) await clearSessionContext(phone);
      return { handled: true, reply: "La función financiera no está habilitada para este número." };
    }

    if (hasFinanceContext) {
      return handleFinanceContext(phone, text, context);
    }

    const readResult = await handleReadCommand(text);
    if (readResult.handled) return readResult;

    const parsed = parseTransactionCommand(text);
    if (!parsed) {
      return {
        handled: true,
        reply: "Para registrar un movimiento usa: gasto 25 mercado o ingreso 1000 sueldo. Si no indicas moneda, uso ARS.",
      };
    }

    const pending = await buildPendingTransaction(parsed);
    const accountResult = await resolveAccountForPending();

    if (!accountResult) {
      return { handled: true, reply: "No encontré cuentas en Sure para registrar el movimiento." };
    }

    if (Array.isArray(accountResult)) {
      await setSessionContext(phone, {
        module: "FINANCE",
        step: "WAITING_ACCOUNT",
        data: {
          pending_transaction: pending,
          account_options: accountResult,
        },
      });
      return { handled: true, reply: formatAccountOptions(accountResult) };
    }

    pending.transaction.account_id = accountResult.id;
    pending.account_name = accountResult.label;

    await setSessionContext(phone, {
      module: "FINANCE",
      step: "WAITING_CONFIRMATION",
      data: {
        pending_transaction: pending,
      },
    });

    return { handled: true, reply: confirmationReply(pending) };
  });
}
