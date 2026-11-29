import {
  MongoClient,
  type Collection,
  type Db,
  type Document as MongoDocument,
  type WithId,
} from "mongodb";
import { config } from "./config";

// MongoDB data layer. The Postgres pool/RLS design is replaced by:
// - one shared MongoClient (connection pooling built in)
// - indexes created at startup instead of SQL migration files
// - explicit userId filters on every user-scoped query (Mongo has no RLS)

let client: MongoClient | null = null;
let database: Db | null = null;

export type DbResult<T> = { rows: T[] };

export function collections(databaseRef: Db) {
  return {
    users: databaseRef.collection("users"),
    sessions: databaseRef.collection("sessions"),
    conversations: databaseRef.collection("conversations"),
    messages: databaseRef.collection("messages"),
    documents: databaseRef.collection("documents"),
    documentChunks: databaseRef.collection("document_chunks"),
    usageRecords: databaseRef.collection("usage_records"),
    auditEvents: databaseRef.collection("audit_events"),
    deletionRequests: databaseRef.collection("deletion_requests"),
  };
}

export type LumaCollections = ReturnType<typeof collections>;

export function getDb(): LumaCollections {
  if (!database) throw new Error("MONGODB_URI is required for this operation");
  return collections(database);
}

export function isConnected() {
  return Boolean(database);
}

export async function connectMongo() {
  if (!config.mongoUri)
    throw new Error("MONGODB_URI is required for the database");
  if (!client) {
    client = new MongoClient(config.mongoUri, {
      serverSelectionTimeoutMS: 8000,
    });
    await client.connect();
    database = client.db(config.mongoDatabase);
  }
  return database as Db;
}

export async function closeMongo() {
  if (client) await client.close();
  client = null;
  database = null;
}

// Serializable "rows" helpers keep call sites close to the previous shape.
export async function findRows<T extends MongoDocument>(
  cursor: ReturnType<Collection<MongoDocument>["find"]>,
): Promise<DbResult<WithId<T>>> {
  return { rows: (await cursor.toArray()) as WithId<T>[] };
}

export async function mongoHealth() {
  if (!database) throw new Error("MONGODB_URI is required for readiness");
  await database.command({ ping: 1 });
}

// Startup migration: create all indexes the SQL schema guaranteed.
export async function migrate() {
  const db = await connectMongo();
  const c = collections(db);

  await Promise.all([
    c.users.createIndex(
      { email: 1 },
      { unique: true, collation: { locale: "en", strength: 2 } },
    ),
    c.users.createIndex(
      { username: 1 },
      {
        unique: true,
        sparse: true,
        collation: { locale: "en", strength: 2 },
      },
    ),
    c.users.createIndex({ googleSubject: 1 }, { sparse: true }),
    c.sessions.createIndex({ userId: 1 }),
    c.sessions.createIndex({ refreshTokenHash: 1 }),
    c.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    c.conversations.createIndex({ userId: 1, updatedAt: -1 }),
    c.messages.createIndex({ conversationId: 1, sequence: 1 }),
    c.messages.createIndex({ userId: 1, createdAt: 1 }),
    c.documents.createIndex({ userId: 1, sha256: 1 }, { unique: true }),
    c.documents.createIndex({ userId: 1, createdAt: 1 }),
    c.documentChunks.createIndex({ documentId: 1, chunkIndex: 1 }),
    c.usageRecords.createIndex({ userId: 1, createdAt: 1 }),
    c.usageRecords.createIndex({ requestId: 1 }),
    c.auditEvents.createIndex({ userId: 1, createdAt: 1 }),
    c.deletionRequests.createIndex({ userId: 1 }, { unique: true }),
  ]);
}

// Retention sweep replaces the SQL purge_expired_data() function.
export async function purgeExpiredData(days: number) {
  const db = await connectMongo();
  const c = collections(db);
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  // Children first: find expiring parents, remove their children, then delete
  // the parents.
  const archived = await c.conversations
    .find({ archivedAt: { $ne: null, $lt: cutoff } })
    .project<{ id: string }>({ _id: 0, id: 1 })
    .toArray();
  const archivedIds = archived.map((row) => row.id);
  const removed = await c.documents
    .find({ deletedAt: { $ne: null, $lt: cutoff } })
    .project<{ id: string }>({ _id: 0, id: 1 })
    .toArray();
  const removedIds = removed.map((row) => row.id);
  const [messages, chunks, conversations, documents, usage, audits] =
    await Promise.all([
      archivedIds.length
        ? c.messages.deleteMany({ conversationId: { $in: archivedIds } })
        : Promise.resolve({ deletedCount: 0 }),
      removedIds.length
        ? c.documentChunks.deleteMany({ documentId: { $in: removedIds } })
        : Promise.resolve({ deletedCount: 0 }),
      c.conversations.deleteMany({ archivedAt: { $ne: null, $lt: cutoff } }),
      c.documents.deleteMany({ deletedAt: { $ne: null, $lt: cutoff } }),
      c.usageRecords.deleteMany({ createdAt: { $lt: cutoff } }),
      c.auditEvents.deleteMany({ createdAt: { $lt: cutoff } }),
    ]);
  return {
    conversations: conversations.deletedCount,
    messages: messages.deletedCount,
    chunks: chunks.deletedCount,
    documents: documents.deletedCount,
    usage: usage.deletedCount,
    audits: audits.deletedCount,
  };
}

export type { MongoDocument };
