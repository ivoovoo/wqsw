import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';

export type RequestChannel = 'web' | 'telegram' | 'api';
export type RequestType = 'chat' | 'image' | 'music' | 'video';

export interface UserRecord {
  id: string;
  username: string;
  email?: string;
  photoURL?: string;
  channel: RequestChannel;
  firstSeen: string;
  lastActive: string;
  requestCount: number;
}

export interface RequestLog {
  id: string;
  userId: string;
  username: string;
  email?: string;
  channel: RequestChannel;
  type: RequestType;
  prompt: string;
  responsePreview: string;
  latencyMs: number;
  status: 'ok' | 'error';
  createdAt: string;
}

interface LocalStore {
  adminHash: string | null;
  users: Record<string, UserRecord>;
  requests: RequestLog[];
}

export interface DashboardStats {
  totalUsers: number;
  activeToday: number;
  totalRequests: number;
  avgLatencyMs: number;
  byChannel: Record<RequestChannel, number>;
  byType: Record<RequestType, number>;
  storageMode: 'postgresql' | 'local-store';
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

let pool: Pool | null = null;
let localStore: LocalStore = {
  adminHash: null,
  users: {},
  requests: [],
};

function ensureLocalStore(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<LocalStore>;
      localStore = {
        adminHash: parsed.adminHash ?? null,
        users: parsed.users ?? {},
        requests: Array.isArray(parsed.requests) ? parsed.requests : [],
      };
    } catch {
      localStore = { adminHash: null, users: {}, requests: [] };
    }
  } else {
    saveLocalStore();
  }
}

function saveLocalStore(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(STORE_PATH, JSON.stringify(localStore, null, 2), 'utf-8');
}

export async function initDatabase(): Promise<void> {
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (dbUrl) {
    try {
      pool = new Pool({ connectionString: dbUrl, max: 10 });
      await pool.query(`
        CREATE TABLE IF NOT EXISTS admin_config (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          username TEXT NOT NULL,
          email TEXT,
          photo_url TEXT,
          channel TEXT NOT NULL,
          first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          last_active TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          request_count INTEGER NOT NULL DEFAULT 0
        );
      `);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_url TEXT;`);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS requests (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          username TEXT NOT NULL,
          email TEXT,
          channel TEXT NOT NULL,
          type TEXT NOT NULL,
          prompt TEXT NOT NULL,
          response_preview TEXT NOT NULL,
          latency_ms INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'ok',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await pool.query(`ALTER TABLE requests ADD COLUMN IF NOT EXISTS email TEXT;`);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_requests_created_at ON requests (created_at DESC);
      `);
      return;
    } catch (err) {
      console.error('PostgreSQL init failed, falling back to local store:', err);
      pool = null;
    }
  }
  ensureLocalStore();
}

export async function getStoredAdminHash(): Promise<string | null> {
  if (pool) {
    const res = await pool.query<{ value: string }>(
      'SELECT value FROM admin_config WHERE key = $1 LIMIT 1',
      ['admin_passcode_hash']
    );
    return res.rows[0]?.value ?? null;
  }
  return localStore.adminHash;
}

export async function setStoredAdminHashIfUnset(hash: string): Promise<boolean> {
  if (pool) {
    const res = await pool.query(
      'INSERT INTO admin_config (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING RETURNING key',
      ['admin_passcode_hash', hash]
    );
    return (res.rowCount ?? 0) > 0;
  }
  if (localStore.adminHash) {
    return false;
  }
  localStore.adminHash = hash;
  saveLocalStore();
  return true;
}

export async function upsertRegisteredUser(entry: {
  userId: string;
  username: string;
  email?: string;
  photoURL?: string;
  channel: RequestChannel;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const safeEmail = entry.email?.trim().slice(0, 200) || undefined;
  const safePhoto = entry.photoURL?.trim().slice(0, 500) || undefined;

  if (pool) {
    await pool.query(
      `INSERT INTO users (id, username, email, photo_url, channel, first_seen, last_active, request_count)
       VALUES ($1, $2, $3, $4, $5, $6, $6, 0)
       ON CONFLICT (id) DO UPDATE
       SET username = EXCLUDED.username,
           email = COALESCE(EXCLUDED.email, users.email),
           photo_url = COALESCE(EXCLUDED.photo_url, users.photo_url),
           last_active = EXCLUDED.last_active`,
      [entry.userId, entry.username, safeEmail ?? null, safePhoto ?? null, entry.channel, nowIso]
    );
    return;
  }

  const existing = localStore.users[entry.userId];
  if (existing) {
    existing.username = entry.username;
    if (safeEmail) existing.email = safeEmail;
    if (safePhoto) existing.photoURL = safePhoto;
    existing.lastActive = nowIso;
  } else {
    localStore.users[entry.userId] = {
      id: entry.userId,
      username: entry.username,
      email: safeEmail,
      photoURL: safePhoto,
      channel: entry.channel,
      firstSeen: nowIso,
      lastActive: nowIso,
      requestCount: 0,
    };
  }
  saveLocalStore();
}

export async function logRequest(entry: {
  id: string;
  userId: string;
  username: string;
  email?: string;
  channel: RequestChannel;
  type: RequestType;
  prompt: string;
  responsePreview: string;
  latencyMs: number;
  status: 'ok' | 'error';
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const safePrompt = entry.prompt.slice(0, 2000);
  const safePreview = entry.responsePreview.slice(0, 4000);
  const safeEmail = entry.email?.trim().slice(0, 200) || undefined;

  if (pool) {
    await pool.query(
      `INSERT INTO users (id, username, email, channel, first_seen, last_active, request_count)
       VALUES ($1, $2, $3, $4, $5, $5, 1)
       ON CONFLICT (id) DO UPDATE
       SET username = EXCLUDED.username,
           email = COALESCE(EXCLUDED.email, users.email),
           last_active = EXCLUDED.last_active,
           request_count = users.request_count + 1`,
      [entry.userId, entry.username, safeEmail ?? null, entry.channel, nowIso]
    );
    await pool.query(
      `INSERT INTO requests (id, user_id, username, email, channel, type, prompt, response_preview, latency_ms, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        entry.id,
        entry.userId,
        entry.username,
        safeEmail ?? null,
        entry.channel,
        entry.type,
        safePrompt,
        safePreview,
        Math.max(0, Math.round(entry.latencyMs)),
        entry.status,
        nowIso,
      ]
    );
    return;
  }

  const existing = localStore.users[entry.userId];
  if (existing) {
    existing.username = entry.username;
    if (safeEmail) existing.email = safeEmail;
    existing.lastActive = nowIso;
    existing.requestCount += 1;
  } else {
    localStore.users[entry.userId] = {
      id: entry.userId,
      username: entry.username,
      email: safeEmail,
      channel: entry.channel,
      firstSeen: nowIso,
      lastActive: nowIso,
      requestCount: 1,
    };
  }

  localStore.requests.unshift({
    id: entry.id,
    userId: entry.userId,
    username: entry.username,
    email: safeEmail,
    channel: entry.channel,
    type: entry.type,
    prompt: safePrompt,
    responsePreview: safePreview,
    latencyMs: Math.max(0, Math.round(entry.latencyMs)),
    status: entry.status,
    createdAt: nowIso,
  });

  if (localStore.requests.length > 500) {
    localStore.requests = localStore.requests.slice(0, 500);
  }
  saveLocalStore();
}

export async function getDashboardStats(): Promise<DashboardStats> {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const todayIso = startOfToday.toISOString();

  if (pool) {
    const [usersRes, activeRes, reqRes, channelRes, typeRes] = await Promise.all([
      pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users'),
      pool.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM users WHERE last_active >= $1',
        [todayIso]
      ),
      pool.query<{ count: string; avg_latency: string | null }>(
        'SELECT COUNT(*)::text AS count, COALESCE(AVG(latency_ms), 0)::text AS avg_latency FROM requests'
      ),
      pool.query<{ channel: RequestChannel; count: string }>(
        'SELECT channel, COUNT(*)::text AS count FROM requests GROUP BY channel'
      ),
      pool.query<{ type: RequestType; count: string }>(
        'SELECT type, COUNT(*)::text AS count FROM requests GROUP BY type'
      ),
    ]);

    const byChannel: Record<RequestChannel, number> = { web: 0, telegram: 0, api: 0 };
    for (const row of channelRes.rows) {
      if (row.channel in byChannel) {
        byChannel[row.channel] = Number(row.count);
      }
    }

    const byType: Record<RequestType, number> = { chat: 0, image: 0, music: 0, video: 0 };
    for (const row of typeRes.rows) {
      if (row.type in byType) {
        byType[row.type] = Number(row.count);
      }
    }

    return {
      totalUsers: Number(usersRes.rows[0]?.count ?? 0),
      activeToday: Number(activeRes.rows[0]?.count ?? 0),
      totalRequests: Number(reqRes.rows[0]?.count ?? 0),
      avgLatencyMs: Math.round(Number(reqRes.rows[0]?.avg_latency ?? 0)),
      byChannel,
      byType,
      storageMode: 'postgresql',
    };
  }

  const allUsers = Object.values(localStore.users);
  const allReqs = localStore.requests;
  const activeToday = allUsers.filter((u) => u.lastActive >= todayIso).length;
  const avgLatencyMs =
    allReqs.length > 0
      ? Math.round(allReqs.reduce((acc, r) => acc + r.latencyMs, 0) / allReqs.length)
      : 0;

  const byChannel: Record<RequestChannel, number> = { web: 0, telegram: 0, api: 0 };
  const byType: Record<RequestType, number> = { chat: 0, image: 0, music: 0, video: 0 };
  for (const r of allReqs) {
    byChannel[r.channel] = (byChannel[r.channel] ?? 0) + 1;
    byType[r.type] = (byType[r.type] ?? 0) + 1;
  }

  return {
    totalUsers: allUsers.length,
    activeToday,
    totalRequests: allReqs.length,
    avgLatencyMs,
    byChannel,
    byType,
    storageMode: 'local-store',
  };
}

export async function getRequestHistory(filters?: {
  channel?: string;
  type?: string;
  search?: string;
  limit?: number;
}): Promise<RequestLog[]> {
  const limit = Math.min(Math.max(filters?.limit ?? 100, 1), 300);
  const channel = filters?.channel && filters.channel !== 'all' ? filters.channel : null;
  const type = filters?.type && filters.type !== 'all' ? filters.type : null;
  const search = filters?.search?.trim().toLowerCase() || null;

  if (pool) {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (channel) {
      params.push(channel);
      conditions.push(`channel = $${params.length}`);
    }
    if (type) {
      params.push(type);
      conditions.push(`type = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      conditions.push(
        `(LOWER(prompt) LIKE $${params.length} OR LOWER(username) LIKE $${params.length} OR LOWER(response_preview) LIKE $${params.length})`
      );
    }

    params.push(limit);
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await pool.query<{
      id: string;
      user_id: string;
      username: string;
      email: string | null;
      channel: RequestChannel;
      type: RequestType;
      prompt: string;
      response_preview: string;
      latency_ms: number;
      status: 'ok' | 'error';
      created_at: Date;
    }>(
      `SELECT id, user_id, username, email, channel, type, prompt, response_preview, latency_ms, status, created_at
       FROM requests
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${params.length}`,
      params
    );

    return res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      username: r.username,
      email: r.email ?? undefined,
      channel: r.channel,
      type: r.type,
      prompt: r.prompt,
      responsePreview: r.response_preview,
      latencyMs: r.latency_ms,
      status: r.status,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    }));
  }

  return localStore.requests
    .filter((r) => {
      if (channel && r.channel !== channel) return false;
      if (type && r.type !== type) return false;
      if (search) {
        const hay = `${r.username} ${r.email || ''} ${r.prompt} ${r.responsePreview}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .slice(0, limit);
}

export async function getUsersList(limit = 100): Promise<UserRecord[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 300);
  if (pool) {
    const res = await pool.query<{
      id: string;
      username: string;
      email: string | null;
      photo_url: string | null;
      channel: RequestChannel;
      first_seen: Date;
      last_active: Date;
      request_count: number;
    }>(
      `SELECT id, username, email, photo_url, channel, first_seen, last_active, request_count
       FROM users
       ORDER BY last_active DESC
       LIMIT $1`,
      [safeLimit]
    );
    return res.rows.map((u) => ({
      id: u.id,
      username: u.username,
      email: u.email ?? undefined,
      photoURL: u.photo_url ?? undefined,
      channel: u.channel,
      firstSeen: u.first_seen instanceof Date ? u.first_seen.toISOString() : String(u.first_seen),
      lastActive: u.last_active instanceof Date ? u.last_active.toISOString() : String(u.last_active),
      requestCount: u.request_count,
    }));
  }

  return Object.values(localStore.users)
    .sort((a, b) => b.lastActive.localeCompare(a.lastActive))
    .slice(0, safeLimit);
}
