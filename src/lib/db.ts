import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

export type ConversationMode = "AI" | "HUMAN";
export type MessageRole = "user" | "assistant" | "human";

export interface Conversation {
  id: number;
  phone: string;
  name: string | null;
  mode: ConversationMode;
  last_message_at: number | null;
  created_at: number;
}

export interface ConversationListItem extends Conversation {
  last_message_preview: string | null;
}

export interface Message {
  id: number;
  conversation_id: number;
  role: MessageRole;
  content: string;
  wa_message_id: string | null;
  created_at: number;
}

const dataDir = path.join(process.cwd(), "data");
const dbPath = path.join(dataDir, "messages.db");

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = new Database(dbPath);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT UNIQUE NOT NULL,
  name TEXT,
  mode TEXT CHECK(mode IN ('AI','HUMAN')) NOT NULL DEFAULT 'AI',
  last_message_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id),
  role TEXT CHECK(role IN ('user','assistant','human')) NOT NULL,
  content TEXT NOT NULL,
  wa_message_id TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_messages_conv
  ON messages(conversation_id, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_wa_id
  ON messages(wa_message_id) WHERE wa_message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS processed_webhook_messages (
  wa_message_id TEXT PRIMARY KEY,
  processed_at INTEGER NOT NULL DEFAULT (unixepoch())
);
`);

const selectConversationByPhone = db
  .prepare<[string], Conversation>(
    `SELECT id, phone, name, mode, last_message_at, created_at
     FROM conversations
     WHERE phone = ?`
  );

const insertConversationStmt = db.prepare(
  `INSERT INTO conversations (phone, name, last_message_at)
   VALUES (?, ?, unixepoch())`
);

const updateConversationNameStmt = db.prepare(
  `UPDATE conversations
   SET name = COALESCE(?, name)
   WHERE id = ?`
);

const selectConversationById = db
  .prepare<[number], Conversation>(
    `SELECT id, phone, name, mode, last_message_at, created_at
     FROM conversations
     WHERE id = ?`
  );

const insertMessageStmt = db.prepare(
  `INSERT INTO messages (conversation_id, role, content, wa_message_id)
   VALUES (?, ?, ?, ?)`
);

const touchConversationStmt = db.prepare(
  `UPDATE conversations
   SET last_message_at = unixepoch()
   WHERE id = ?`
);

const updateMessageWaIdStmt = db.prepare(
  `UPDATE messages
   SET wa_message_id = ?
   WHERE id = ?`
);

const setModeStmt = db.prepare(`UPDATE conversations SET mode = ? WHERE id = ?`);

const listConversationsStmt = db
  .prepare<[], ConversationListItem>(
    `SELECT
      c.id,
      c.phone,
      c.name,
      c.mode,
      c.last_message_at,
      c.created_at,
      (
        SELECT m.content
        FROM messages m
        WHERE m.conversation_id = c.id
        ORDER BY m.created_at DESC, m.id DESC
        LIMIT 1
      ) AS last_message_preview
     FROM conversations c
     ORDER BY c.last_message_at DESC, c.id DESC`
  );

const getMessagesDescStmt = db.prepare(
  `SELECT id, conversation_id, role, content, wa_message_id, created_at
   FROM messages
   WHERE conversation_id = ?
   ORDER BY created_at DESC, id DESC
   LIMIT ?`
);

const deleteConversationTx = db.transaction((conversationId: number) => {
  db.prepare(`DELETE FROM messages WHERE conversation_id = ?`).run(conversationId);
  db.prepare(`DELETE FROM conversations WHERE id = ?`).run(conversationId);
});

const wasProcessedStmt = db.prepare(
  `SELECT 1 FROM processed_webhook_messages WHERE wa_message_id = ?`
);

const markProcessedStmt = db.prepare(
  `INSERT OR IGNORE INTO processed_webhook_messages (wa_message_id)
   VALUES (?)`
);

const insertMessageTx = db.transaction(
  (
    conversationId: number,
    role: MessageRole,
    content: string,
    waMessageId: string | null
  ) => {
    const result = insertMessageStmt.run(conversationId, role, content, waMessageId);
    touchConversationStmt.run(conversationId);
    return Number(result.lastInsertRowid);
  }
);

export function getOrCreateConversation(phone: string, name?: string | null): Conversation {
  const existing = selectConversationByPhone.get(phone);
  if (existing) {
    if (name && (!existing.name || existing.name.trim().length === 0)) {
      updateConversationNameStmt.run(name, existing.id);
      return { ...existing, name };
    }
    return existing;
  }

  const insertResult = insertConversationStmt.run(phone, name ?? null);
  const insertedId = Number(insertResult.lastInsertRowid);
  const created = selectConversationById.get(insertedId);

  if (!created) {
    throw new Error(`No se pudo crear la conversación para ${phone}`);
  }

  return created;
}

export function getConversationById(id: number): Conversation | null {
  return selectConversationById.get(id) ?? null;
}

export function insertMessage(
  conversationId: number,
  role: MessageRole,
  content: string,
  waMessageId?: string | null
): number {
  return insertMessageTx(conversationId, role, content, waMessageId ?? null);
}

export function updateMessageWaId(messageId: number, waMessageId: string): void {
  updateMessageWaIdStmt.run(waMessageId, messageId);
}

export function getMessages(conversationId: number, limit = 50): Message[] {
  const rows = getMessagesDescStmt.all(conversationId, limit) as Message[];
  return rows.reverse();
}

export function getRecentHistory(conversationId: number, limit = 20): Message[] {
  const rows = getMessagesDescStmt.all(conversationId, limit) as Message[];
  return rows.reverse();
}

export function setMode(conversationId: number, mode: ConversationMode): void {
  setModeStmt.run(mode, conversationId);
}

export function listConversations(): ConversationListItem[] {
  return listConversationsStmt.all();
}

export function deleteConversation(id: number): void {
  deleteConversationTx(id);
}

export function wasMessageProcessed(waMessageId: string): boolean {
  return Boolean(wasProcessedStmt.get(waMessageId));
}

export function markMessageProcessed(waMessageId: string): void {
  markProcessedStmt.run(waMessageId);
}

export { db };
