import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  ChatDepth,
  ChatMessage,
  ChatThread,
  EditableUserProfile,
  PreferredLanguage,
  ProfileAccent,
  RequestLog,
  ResponseStyle,
  UserProfileData,
  UserRecord,
} from '../types';

const ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function sanitizeId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  if (cleaned && ID_REGEX.test(cleaned)) return cleaned;
  return `${fallbackPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function clampStr(val: string | null | undefined, maxLen: number, fallback = ''): string {
  const trimmed = (val ?? '').trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function normalizeDefaultModel(raw: unknown): ChatDepth {
  if (raw === 'fast' || raw === 'code' || raw === 'creative' || raw === 'pro') return raw;
  return 'pro';
}

function normalizeStyle(raw: unknown): ResponseStyle {
  if (raw === 'concise' || raw === 'detailed' || raw === 'technical' || raw === 'balanced') {
    return raw;
  }
  return 'balanced';
}

function normalizeLanguage(raw: unknown): PreferredLanguage {
  if (raw === 'ru' || raw === 'auto' || raw === 'en') return raw;
  return 'en';
}

function normalizeAccent(raw: unknown): ProfileAccent {
  if (raw === 'blue' || raw === 'emerald' || raw === 'violet' || raw === 'amber' || raw === 'zinc') {
    return raw;
  }
  return 'zinc';
}

export async function syncGoogleUserProfile(user: User): Promise<UserProfileData> {
  const uid = sanitizeId(user.uid, 'u');
  const fallbackName = clampStr(user.displayName || user.email?.split('@')[0], 120, 'WQSW User');
  const email = clampStr(user.email, 200, 'user@wqsw.local');
  const photoURL = clampStr(user.photoURL, 500, '');

  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  let resolvedProfile: UserProfileData = {
    uid,
    displayName: fallbackName,
    email,
    photoURL,
    bio: '',
    customInstructions: '',
    defaultModel: 'pro',
    responseStyle: 'balanced',
    preferredLanguage: 'en',
    accentColor: 'zinc',
    requestCount: 0,
    createdAt: new Date().toISOString(),
    lastActiveAt: new Date().toISOString(),
  };

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid,
        displayName: fallbackName,
        email,
        photoURL,
        provider: 'google',
        requestCount: 0,
        bio: '',
        customInstructions: '',
        defaultModel: 'pro',
        responseStyle: 'balanced',
        preferredLanguage: 'en',
        accentColor: 'zinc',
        createdAt: serverTimestamp(),
        lastActiveAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data();
      const preservedName = clampStr(
        typeof existing.displayName === 'string' ? existing.displayName : fallbackName,
        120,
        fallbackName
      );
      await updateDoc(userRef, {
        email,
        photoURL,
        lastActiveAt: serverTimestamp(),
      });
      resolvedProfile = {
        uid,
        displayName: preservedName,
        email,
        photoURL,
        bio: typeof existing.bio === 'string' ? existing.bio : '',
        customInstructions:
          typeof existing.customInstructions === 'string' ? existing.customInstructions : '',
        defaultModel: normalizeDefaultModel(existing.defaultModel),
        responseStyle: normalizeStyle(existing.responseStyle),
        preferredLanguage: normalizeLanguage(existing.preferredLanguage),
        accentColor: normalizeAccent(existing.accentColor),
        requestCount: typeof existing.requestCount === 'number' ? existing.requestCount : 0,
        createdAt: timestampToIso(existing.createdAt),
        lastActiveAt: new Date().toISOString(),
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  // Mirror registered Google user to Express server DB (PostgreSQL / local store)
  fetch('/api/users/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: uid,
      username: resolvedProfile.displayName,
      email,
      photoURL,
      channel: 'web',
    }),
  }).catch(() => undefined);

  return resolvedProfile;
}

export async function updateCloudUserProfile(
  user: User,
  patch: EditableUserProfile
): Promise<EditableUserProfile> {
  const uid = sanitizeId(user.uid, 'u');
  const clean: EditableUserProfile = {
    displayName: clampStr(patch.displayName, 120, user.displayName || 'WQSW User'),
    bio: (patch.bio ?? '').trim().slice(0, 240),
    customInstructions: (patch.customInstructions ?? '').trim().slice(0, 1500),
    defaultModel: normalizeDefaultModel(patch.defaultModel),
    responseStyle: normalizeStyle(patch.responseStyle),
    preferredLanguage: normalizeLanguage(patch.preferredLanguage),
    accentColor: normalizeAccent(patch.accentColor),
  };

  const userPath = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...clean,
      lastActiveAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }

  // Sync updated display name to Express server DB as well
  fetch('/api/users/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: uid,
      username: clean.displayName,
      email: user.email || undefined,
      photoURL: user.photoURL || undefined,
      channel: 'web',
    }),
  }).catch(() => undefined);

  return clean;
}

export async function checkIsCloudAdmin(user: User): Promise<boolean> {
  if (user.emailVerified && user.email === 'daoecosystem@gmail.com') {
    return true;
  }
  const uid = sanitizeId(user.uid, 'u');
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function recordCloudRequest(
  user: User | null,
  entry: {
    channel: 'web' | 'telegram' | 'api';
    type: 'chat' | 'image' | 'music' | 'video';
    prompt: string;
    responsePreview: string;
    latencyMs: number;
    status: 'ok' | 'error';
    displayNameOverride?: string;
  }
): Promise<void> {
  if (!user) return;
  const uid = sanitizeId(user.uid, 'u');
  const reqId = sanitizeId(`req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, 'req');
  const reqPath = `requests/${reqId}`;

  try {
    await setDoc(doc(db, 'requests', reqId), {
      id: reqId,
      userId: uid,
      username: clampStr(
        entry.displayNameOverride || user.displayName || user.email?.split('@')[0],
        120,
        'WQSW User'
      ),
      email: clampStr(user.email, 200, ''),
      channel: entry.channel,
      type: entry.type,
      prompt: clampStr(entry.prompt, 4000, '(empty prompt)'),
      responsePreview: clampStr(entry.responsePreview, 6000, ''),
      latencyMs: Math.min(Math.max(Math.round(entry.latencyMs || 0), 0), 600000),
      status: entry.status,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, reqPath);
  }

  try {
    await updateDoc(doc(db, 'users', uid), {
      requestCount: increment(1),
      lastActiveAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function loadCloudThreads(uidRaw: string): Promise<ChatThread[]> {
  const uid = sanitizeId(uidRaw, 'u');
  const threadsPath = `users/${uid}/threads`;
  try {
    const q = query(
      collection(db, 'users', uid, 'threads'),
      where('userId', '==', uid),
      limit(25)
    );
    const snap = await getDocs(q);
    const threads: ChatThread[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        title: String(data.title || 'New conversation'),
        updatedAt: timestampToIso(data.updatedAt),
        messages: [],
      };
    });
    threads.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return threads;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, threadsPath);
  }
}

export async function loadCloudMessages(uidRaw: string, threadIdRaw: string): Promise<ChatMessage[]> {
  const uid = sanitizeId(uidRaw, 'u');
  const threadId = sanitizeId(threadIdRaw, 't');
  const msgsPath = `users/${uid}/threads/${threadId}/messages`;
  try {
    const q = query(
      collection(db, 'users', uid, 'threads', threadId, 'messages'),
      where('userId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => {
      const data = d.data();
      const iso = timestampToIso(data.createdAt);
      return {
        sortKey: iso,
        msg: {
          id: String(data.id || d.id),
          role: (data.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
          text: String(data.text || ''),
          thought: typeof data.thought === 'string' ? data.thought : undefined,
          modelLabel: typeof data.modelLabel === 'string' ? data.modelLabel : undefined,
          latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
          ttftMs: typeof data.ttftMs === 'number' ? data.ttftMs : undefined,
          thinkingMs: typeof data.thinkingMs === 'number' ? data.thinkingMs : undefined,
          createdAt: new Date(iso).toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        },
      };
    });
    rows.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
    return rows.map((r) => r.msg);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, msgsPath);
  }
}

export async function persistChatTurnToCloud(
  user: User,
  thread: { id: string; title: string; messageCount: number },
  messagesToSave: ChatMessage[]
): Promise<void> {
  const uid = sanitizeId(user.uid, 'u');
  const threadId = sanitizeId(thread.id, 't');
  const threadPath = `users/${uid}/threads/${threadId}`;
  const threadRef = doc(db, 'users', uid, 'threads', threadId);

  try {
    const existingSnap = await getDoc(threadRef);
    const safeTitle = clampStr(thread.title, 120, 'New conversation');
    const safeCount = Math.min(Math.max(Math.round(thread.messageCount), 0), 5000);
    if (!existingSnap.exists()) {
      await setDoc(threadRef, {
        id: threadId,
        userId: uid,
        title: safeTitle,
        messageCount: safeCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(threadRef, {
        title: safeTitle,
        messageCount: safeCount,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, threadPath);
  }

  for (const m of messagesToSave) {
    if (!m.text.trim()) continue;
    const msgId = sanitizeId(m.id, 'm');
    const msgPath = `users/${uid}/threads/${threadId}/messages/${msgId}`;
    const payload: Record<string, unknown> = {
      id: msgId,
      userId: uid,
      threadId,
      role: m.role,
      text: clampStr(m.text, 32000, ' '),
      createdAt: serverTimestamp(),
    };
    if (m.thought && m.thought.trim()) {
      payload.thought = clampStr(m.thought, 8000);
    }
    if (m.modelLabel && m.modelLabel.trim()) {
      payload.modelLabel = clampStr(m.modelLabel, 48);
    }
    if (typeof m.latencyMs === 'number') {
      payload.latencyMs = Math.min(Math.max(Math.round(m.latencyMs), 0), 600000);
    }
    if (typeof m.ttftMs === 'number') {
      payload.ttftMs = Math.min(Math.max(Math.round(m.ttftMs), 0), 600000);
    }
    if (typeof m.thinkingMs === 'number') {
      payload.thinkingMs = Math.min(Math.max(Math.round(m.thinkingMs), 0), 600000);
    }
    try {
      await setDoc(doc(db, 'users', uid, 'threads', threadId, 'messages', msgId), payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, msgPath);
    }
  }
}

export async function deleteCloudThread(uidRaw: string, threadIdRaw: string): Promise<void> {
  const uid = sanitizeId(uidRaw, 'u');
  const threadId = sanitizeId(threadIdRaw, 't');
  const msgsPath = `users/${uid}/threads/${threadId}/messages`;
  try {
    const q = query(
      collection(db, 'users', uid, 'threads', threadId, 'messages'),
      where('userId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      await deleteDoc(d.ref);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, msgsPath);
  }

  try {
    await deleteDoc(doc(db, 'users', uid, 'threads', threadId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/threads/${threadId}`);
  }
}

export async function loadAdminCloudOverview(): Promise<{
  users: UserRecord[];
  requests: RequestLog[];
}> {
  let cloudUsers: UserRecord[] = [];
  let cloudRequests: RequestLog[] = [];

  try {
    const uSnap = await getDocs(query(collection(db, 'users'), limit(150)));
    cloudUsers = uSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.uid || d.id),
        username: String(data.displayName || 'WQSW User'),
        email: typeof data.email === 'string' ? data.email : undefined,
        photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
        channel: 'web',
        firstSeen: timestampToIso(data.createdAt),
        lastActive: timestampToIso(data.lastActiveAt),
        requestCount: typeof data.requestCount === 'number' ? data.requestCount : 0,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }

  try {
    const rSnap = await getDocs(query(collection(db, 'requests'), limit(200)));
    cloudRequests = rSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        userId: String(data.userId || ''),
        username: String(data.username || 'WQSW User'),
        email: typeof data.email === 'string' ? data.email : undefined,
        channel: (data.channel === 'telegram' || data.channel === 'api' ? data.channel : 'web') as
          | 'web'
          | 'telegram'
          | 'api',
        type: (data.type === 'image' || data.type === 'music' || data.type === 'video'
          ? data.type
          : 'chat') as 'chat' | 'image' | 'music' | 'video',
        prompt: String(data.prompt || ''),
        responsePreview: String(data.responsePreview || ''),
        latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : 0,
        status: data.status === 'error' ? 'error' : 'ok',
        createdAt: timestampToIso(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'requests');
  }

  return { users: cloudUsers, requests: cloudRequests };
}
