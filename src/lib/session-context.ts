import { getRedisClient } from "@/lib/redis";
import { randomUUID } from "node:crypto";

export type OrdemaModule = "ONBOARDING" | "BOOKING" | "CANCEL_BOOKING" | "MAIN_MENU" | "FINANCE";

export interface SessionContext {
  module: OrdemaModule;
  step: string;
  business_id?: string;
  data: Record<string, unknown>;
  updated_at: number;
  version: 1;
}

const inMemoryStore = new Map<string, { value: string; expiresAt: number }>();
const inMemoryLocks = new Map<string, { token: string; expiresAt: number }>();

const DEFAULT_TTL_SECONDS = 3600;
const LOCK_SECONDS = 10;

function parseTtl(raw: string | undefined): number {
  if (!raw) return DEFAULT_TTL_SECONDS;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_TTL_SECONDS;
  return Math.floor(n);
}

function getNow(): number {
  return Math.floor(Date.now() / 1000);
}

function getContextPrefix(): string {
  return process.env.REDIS_PREFIX ?? "ordema:v2:ctx";
}

function ctxKey(phone: string): string {
  return `${getContextPrefix()}:${normalizePhone(phone)}`;
}

function lockKey(phone: string): string {
  return `${getContextPrefix()}:lock:${normalizePhone(phone)}`;
}

export function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, "");
}

function getTtlSeconds(): number {
  return parseTtl(process.env.REDIS_TTL_SECONDS);
}

function memoryGet(key: string): string | null {
  const value = inMemoryStore.get(key);
  if (!value) return null;
  if (value.expiresAt <= Date.now()) {
    inMemoryStore.delete(key);
    return null;
  }
  return value.value;
}

function memorySet(key: string, value: string, ttlSeconds: number): void {
  inMemoryStore.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}

function memoryDelete(key: string): void {
  inMemoryStore.delete(key);
}

function memoryTryAcquireLock(key: string, token: string): boolean {
  const current = inMemoryLocks.get(key);
  const now = Date.now();
  if (current && current.expiresAt > now) {
    return false;
  }
  inMemoryLocks.set(key, { token, expiresAt: now + LOCK_SECONDS * 1000 });
  return true;
}

function memoryReleaseLock(key: string, token: string): void {
  const current = inMemoryLocks.get(key);
  if (!current) return;
  if (current.token === token) {
    inMemoryLocks.delete(key);
  }
}

export async function getSessionContext(phone: string): Promise<SessionContext | null> {
  const key = ctxKey(phone);
  const redis = getRedisClient();

  let raw: string | null = null;
  if (redis) {
    raw = await redis.get(key);
  } else {
    raw = memoryGet(key);
  }

  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as SessionContext;
    return parsed;
  } catch {
    return null;
  }
}

export async function setSessionContext(
  phone: string,
  context: Omit<SessionContext, "updated_at" | "version">,
  ttlSeconds = getTtlSeconds()
): Promise<SessionContext> {
  const key = ctxKey(phone);
  const payload: SessionContext = {
    ...context,
    updated_at: getNow(),
    version: 1,
  };
  const raw = JSON.stringify(payload);
  const redis = getRedisClient();

  if (redis) {
    await redis.set(key, raw, "EX", ttlSeconds);
  } else {
    memorySet(key, raw, ttlSeconds);
  }

  return payload;
}

export async function patchSessionContext(
  phone: string,
  partial: Partial<Omit<SessionContext, "updated_at" | "version">>,
  ttlSeconds = getTtlSeconds()
): Promise<SessionContext | null> {
  const current = await getSessionContext(phone);
  if (!current) return null;

  const nextData = {
    ...(current.data ?? {}),
    ...(partial.data ?? {}),
  };

  return setSessionContext(
    phone,
    {
      module: partial.module ?? current.module,
      step: partial.step ?? current.step,
      business_id: partial.business_id ?? current.business_id,
      data: nextData,
    },
    ttlSeconds
  );
}

export async function clearSessionContext(phone: string): Promise<void> {
  const key = ctxKey(phone);
  const redis = getRedisClient();

  if (redis) {
    await redis.del(key);
  } else {
    memoryDelete(key);
  }
}

export async function withSessionLock<T>(phone: string, fn: () => Promise<T>): Promise<T> {
  const key = lockKey(phone);
  const token = randomUUID();
  const redis = getRedisClient();

  const acquired = await acquireLock(key, token, redis);
  if (!acquired) {
    throw new Error(`No se pudo adquirir lock de sesión para ${phone}`);
  }

  try {
    return await fn();
  } finally {
    await releaseLock(key, token, redis);
  }
}

async function acquireLock(
  key: string,
  token: string,
  redis: ReturnType<typeof getRedisClient>
): Promise<boolean> {
  for (let i = 0; i < 15; i += 1) {
    if (redis) {
      const result = await redis.set(key, token, "EX", LOCK_SECONDS, "NX");
      if (result === "OK") return true;
    } else if (memoryTryAcquireLock(key, token)) {
      return true;
    }

    await new Promise((resolve) => setTimeout(resolve, 60));
  }

  return false;
}

async function releaseLock(key: string, token: string, redis: ReturnType<typeof getRedisClient>): Promise<void> {
  if (!redis) {
    memoryReleaseLock(key, token);
    return;
  }

  await redis.eval(
    "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
    1,
    key,
    token
  );
}
