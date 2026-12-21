import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  generateChatReply,
  generateImagePayload,
  generateMusicPayload,
  generateVideoPayload,
  streamChatReply,
  type ChatHistoryTurn,
} from './server/ai.ts';
import {
  claimInitialAdminPasscode,
  getAdminAuthStatus,
  loginAdmin,
  requireAdminAuth,
} from './server/auth.ts';
import {
  getDashboardStats,
  getRequestHistory,
  getUsersList,
  initDatabase,
  logRequest,
  upsertRegisteredUser,
  type RequestChannel,
} from './server/db.ts';

function normalizeChannel(raw: unknown): RequestChannel {
  if (raw === 'telegram' || raw === 'api' || raw === 'web') return raw;
  return 'web';
}

function checkExternalApiKey(req: express.Request): boolean {
  const configuredKey = process.env.API_ACCESS_KEY?.trim();
  if (!configuredKey) return true;
  // Same-origin UI requests pass freely; external API callers with Authorization must match
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host && origin.includes(host)) return true;
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return false;
  const provided = auth.slice('Bearer '.length).trim();
  const a = Buffer.from(provided);
  const b = Buffer.from(configuredKey);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function startServer() {
  await initDatabase();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      brand: 'WQSW',
      status: 'ok',
      localOnly: process.env.LOCAL_ONLY === 'true',
      engine: process.env.OLLAMA_URL?.trim() ? 'local-ollama' : 'preview-core',
      database: process.env.DATABASE_URL?.trim() ? 'postgresql' : 'local-store',
      mediaWorkerConnected: Boolean(process.env.MEDIA_WORKER_URL?.trim()),
    });
  });

  // Sync authenticated Google user profile to server DB (PostgreSQL / local store)
  app.post('/api/users/sync', async (req, res) => {
    const body = req.body as {
      userId?: unknown;
      username?: unknown;
      email?: unknown;
      photoURL?: unknown;
      channel?: unknown;
    };
    const userId = typeof body.userId === 'string' ? body.userId.trim().slice(0, 128) : '';
    const username = typeof body.username === 'string' ? body.username.trim().slice(0, 120) : '';
    if (!userId || !username) {
      res.status(400).json({ error: 'Не указаны userId и username.' });
      return;
    }
    const email = typeof body.email === 'string' ? body.email.trim().slice(0, 200) : undefined;
    const photoURL = typeof body.photoURL === 'string' ? body.photoURL.trim().slice(0, 500) : undefined;
    try {
      await upsertRegisteredUser({
        userId,
        username,
        email,
        photoURL,
        channel: normalizeChannel(body.channel),
      });
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Не удалось сохранить профиль на сервере.' });
    }
  });

  // Safe proxy for locally generated image/music/video files from Ubuntu media-worker
  app.get('/api/v1/media/file/:filename', async (req, res) => {
    const workerUrl = process.env.MEDIA_WORKER_URL?.trim();
    if (!workerUrl) {
      res.status(404).json({ error: 'Локальный медиа-воркер не подключён.' });
      return;
    }
    const filename = req.params.filename || '';
    if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|wav|mp3|mp4)$/.test(filename)) {
      res.status(400).json({ error: 'Некорректное имя медиа-файла.' });
      return;
    }
    try {
      const parsed = new URL(workerUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        res.status(500).json({ error: 'Некорректный MEDIA_WORKER_URL.' });
        return;
      }
      const upstream = await fetch(`${workerUrl.replace(/\/$/, '')}/files/${filename}`);
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Файл не найден на медиа-воркере.' });
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      res.setHeader('Content-Type', contentType);
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch {
      res.status(502).json({ error: 'Не удалось получить файл с локального медиа-воркера.' });
    }
  });

  // Public Chat API (Web UI, Telegram Bot, External Web Apps)
  app.post('/api/v1/chat', async (req, res) => {
    if (!checkExternalApiKey(req)) {
      res.status(401).json({ error: 'Неверный ключ доступа API (Bearer token).' });
      return;
    }

    const body = req.body as {
      message?: unknown;
      history?: unknown;
      depth?: unknown;
      channel?: unknown;
      userId?: unknown;
      username?: unknown;
      personalization?: {
        displayName?: string;
        bio?: string;
        customInstructions?: string;
        responseStyle?: string;
        preferredLanguage?: string;
      };
    };

    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > 8000) {
      res.status(400).json({ error: 'Message must be between 1 and 8000 characters.' });
      return;
    }

    const history: ChatHistoryTurn[] = Array.isArray(body.history)
      ? body.history
          .filter(
            (h): h is ChatHistoryTurn =>
              Boolean(h) &&
              typeof h === 'object' &&
              ((h as ChatHistoryTurn).role === 'user' || (h as ChatHistoryTurn).role === 'assistant') &&
              typeof (h as ChatHistoryTurn).text === 'string'
          )
          .slice(-10)
      : [];

    const depth = typeof body.depth === 'string' ? body.depth : 'pro';
    const channel = normalizeChannel(body.channel);
    const userId =
      typeof body.userId === 'string' && body.userId.trim()
        ? body.userId.trim().slice(0, 64)
        : `${channel}_guest`;
    const username =
      typeof body.username === 'string' && body.username.trim()
        ? body.username.trim().slice(0, 64)
        : channel === 'telegram'
          ? '@telegram_user'
          : channel === 'api'
            ? 'API Client'
            : 'Web User';

    const started = Date.now();
    try {
      const { reply, engine } = await generateChatReply({
        message,
        history,
        depth,
        personalization: body.personalization,
      });
      const latencyMs = Date.now() - started;

      await logRequest({
        id: crypto.randomUUID(),
        userId,
        username,
        channel,
        type: 'chat',
        prompt: message,
        responsePreview: reply,
        latencyMs,
        status: 'ok',
      });

      res.json({ reply, engine, latencyMs });
    } catch (err) {
      const latencyMs = Date.now() - started;
      const errMsg = err instanceof Error ? err.message : 'Ошибка генерации ответа.';
      await logRequest({
        id: crypto.randomUUID(),
        userId,
        username,
        channel,
        type: 'chat',
        prompt: message,
        responsePreview: errMsg,
        latencyMs,
        status: 'error',
      }).catch(() => undefined);
      res.status(500).json({ error: errMsg });
    }
  });

  // Real-time SSE Streaming Chat API (GPT-style token streaming)
  app.post('/api/v1/chat/stream', async (req, res) => {
    if (!checkExternalApiKey(req)) {
      res.status(401).json({ error: 'Неверный ключ доступа API (Bearer token).' });
      return;
    }

    const body = req.body as {
      message?: unknown;
      history?: unknown;
      depth?: unknown;
      channel?: unknown;
      userId?: unknown;
      username?: unknown;
      email?: unknown;
      personalization?: {
        displayName?: string;
        bio?: string;
        customInstructions?: string;
        responseStyle?: string;
        preferredLanguage?: string;
      };
    };

    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > 8000) {
      res.status(400).json({ error: 'Message must be between 1 and 8000 characters.' });
      return;
    }

    const history: ChatHistoryTurn[] = Array.isArray(body.history)
      ? body.history
          .filter(
            (h): h is ChatHistoryTurn =>
              Boolean(h) &&
              typeof h === 'object' &&
              ((h as ChatHistoryTurn).role === 'user' || (h as ChatHistoryTurn).role === 'assistant') &&
              typeof (h as ChatHistoryTurn).text === 'string'
          )
          .slice(-10)
      : [];

    const depth = typeof body.depth === 'string' ? body.depth : 'pro';
    const channel = normalizeChannel(body.channel);
    const userId =
      typeof body.userId === 'string' && body.userId.trim()
        ? body.userId.trim().slice(0, 128)
        : `${channel}_guest`;
    const username =
      typeof body.username === 'string' && body.username.trim()
        ? body.username.trim().slice(0, 120)
        : 'WQSW User';
    const email =
      typeof body.email === 'string' && body.email.trim()
        ? body.email.trim().slice(0, 200)
        : undefined;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const started = Date.now();
    let firstTokenMs: number | null = null;
    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
    });

    try {
      const { fullText, engine } = await streamChatReply(
        { message, history, depth, personalization: body.personalization },
        (delta) => {
          if (clientClosed) return;
          if (firstTokenMs === null) {
            firstTokenMs = Date.now() - started;
          }
          res.write(`data: ${JSON.stringify({ delta })}\n\n`);
        },
        (thought) => {
          if (clientClosed) return;
          res.write(`data: ${JSON.stringify({ thought })}\n\n`);
        }
      );

      const latencyMs = Date.now() - started;
      await logRequest({
        id: crypto.randomUUID(),
        userId,
        username,
        email,
        channel,
        type: 'chat',
        prompt: message,
        responsePreview: fullText,
        latencyMs,
        status: 'ok',
      });

      if (!clientClosed) {
        res.write(
          `data: ${JSON.stringify({
            done: true,
            engine,
            latencyMs,
            ttftMs: firstTokenMs ?? latencyMs,
            thinkingMs: firstTokenMs ?? latencyMs,
          })}\n\n`
        );
        res.end();
      }
    } catch (err) {
      const latencyMs = Date.now() - started;
      const errMsg = err instanceof Error ? err.message : 'Ошибка потоковой генерации.';
      await logRequest({
        id: crypto.randomUUID(),
        userId,
        username,
        email,
        channel,
        type: 'chat',
        prompt: message,
        responsePreview: errMsg,
        latencyMs,
        status: 'error',
      }).catch(() => undefined);
      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ error: errMsg })}\n\n`);
        res.end();
      }
    }
  });

  // Media Generation API: Image
  app.post('/api/v1/media/image', async (req, res) => {
    if (!checkExternalApiKey(req)) {
      res.status(401).json({ error: 'Неверный ключ доступа API.' });
      return;
    }

    const body = req.body as {
      prompt?: unknown;
      style?: unknown;
      aspectRatio?: unknown;
      channel?: unknown;
      userId?: unknown;
      username?: unknown;
    };

    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > 2000) {
      res.status(400).json({ error: 'Опишите изображение (от 1 до 2000 символов).' });
      return;
    }

    const channel = normalizeChannel(body.channel);
    const userId =
      typeof body.userId === 'string' && body.userId.trim()
        ? body.userId.trim().slice(0, 64)
        : `${channel}_guest`;
    const username =
      typeof body.username === 'string' && body.username.trim()
        ? body.username.trim().slice(0, 64)
        : 'Веб-пользователь';

    const started = Date.now();
    try {
      const result = await generateImagePayload({
        prompt,
        style: typeof body.style === 'string' ? body.style : 'Фотореализм',
        aspectRatio: typeof body.aspectRatio === 'string' ? body.aspectRatio : '16:9',
      });
      const latencyMs = Date.now() - started;

      await logRequest({
        id: crypto.randomUUID(),
        userId,
        username,
        channel,
        type: 'image',
        prompt,
        responsePreview: `${result.title} — ${result.refinedPromptEn}`,
        latencyMs,
        status: 'ok',
      });

      res.json({ result, latencyMs });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Ошибка подготовки изображения.';
      res.status(500).json({ error: errMsg });
    }
  });

  // Media Generation API: Music
  app.post('/api/v1/media/music', async (req, res) => {
    if (!checkExternalApiKey(req)) {
      res.status(401).json({ error: 'Неверный ключ доступа API.' });
      return;
    }

    const body = req.body as {
      prompt?: unknown;
      genre?: unknown;
      bpm?: unknown;
      channel?: unknown;
      userId?: unknown;
      username?: unknown;
    };

    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > 2000) {
      res.status(400).json({ error: 'Опишите музыкальный трек (от 1 до 2000 символов).' });
      return;
    }

    const channel = normalizeChannel(body.channel);
    const userId =
      typeof body.userId === 'string' && body.userId.trim()
        ? body.userId.trim().slice(0, 64)
        : `${channel}_guest`;
    const username =
      typeof body.username === 'string' && body.username.trim()
        ? body.username.trim().slice(0, 64)
        : 'Веб-пользователь';

    const started = Date.now();
    try {
      const result = await generateMusicPayload({
        prompt,
        genre: typeof body.genre === 'string' ? body.genre : 'Атмосферная электроника',
        bpm: typeof body.bpm === 'number' ? body.bpm : 112,
      });
      const latencyMs = Date.now() - started;

      await logRequest({
        id: crypto.randomUUID(),
        userId,
        username,
        channel,
        type: 'music',
        prompt,
        responsePreview: `${result.title} (${result.genre}, ${result.bpm} BPM, ${result.musicalKey})`,
        latencyMs,
        status: 'ok',
      });

      res.json({ result, latencyMs });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Ошибка генерации музыки.';
      res.status(500).json({ error: errMsg });
    }
  });

  // Media Generation API: Video
  app.post('/api/v1/media/video', async (req, res) => {
    if (!checkExternalApiKey(req)) {
      res.status(401).json({ error: 'Неверный ключ доступа API.' });
      return;
    }

    const body = req.body as {
      prompt?: unknown;
      durationSec?: unknown;
      aspectRatio?: unknown;
      channel?: unknown;
      userId?: unknown;
      username?: unknown;
    };

    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > 2000) {
      res.status(400).json({ error: 'Опишите сюжет видео (от 1 до 2000 символов).' });
      return;
    }

    const channel = normalizeChannel(body.channel);
    const userId =
      typeof body.userId === 'string' && body.userId.trim()
        ? body.userId.trim().slice(0, 64)
        : `${channel}_guest`;
    const username =
      typeof body.username === 'string' && body.username.trim()
        ? body.username.trim().slice(0, 64)
        : 'Веб-пользователь';

    const started = Date.now();
    try {
      const result = await generateVideoPayload({
        prompt,
        durationSec: typeof body.durationSec === 'number' ? body.durationSec : 6,
        aspectRatio: typeof body.aspectRatio === 'string' ? body.aspectRatio : '16:9',
      });
      const latencyMs = Date.now() - started;

      await logRequest({
        id: crypto.randomUUID(),
        userId,
        username,
        channel,
        type: 'video',
        prompt,
        responsePreview: `${result.title} (${result.durationSec}s · ${result.resolution})`,
        latencyMs,
        status: 'ok',
      });

      res.json({ result, latencyMs });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Ошибка подготовки видео.';
      res.status(500).json({ error: errMsg });
    }
  });

  // Admin Authentication Endpoints
  app.get('/api/admin/status', async (_req, res) => {
    const status = await getAdminAuthStatus();
    res.json(status);
  });

  app.post('/api/admin/setup', async (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const result = await claimInitialAdminPasscode(passcode);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ token: result.token });
  });

  app.post('/api/admin/login', async (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const result = await loginAdmin(passcode);
    if (!result.ok) {
      res.status(401).json({ error: result.error });
      return;
    }
    res.json({ token: result.token });
  });

  // Protected Admin Data Endpoints
  app.get('/api/admin/dashboard', requireAdminAuth, async (req, res) => {
    const channel = typeof req.query.channel === 'string' ? req.query.channel : 'all';
    const type = typeof req.query.type === 'string' ? req.query.type : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search : '';

    const [stats, history, users] = await Promise.all([
      getDashboardStats(),
      getRequestHistory({ channel, type, search, limit: 150 }),
      getUsersList(100),
    ]);

    res.json({ stats, history, users });
  });

  app.get('/api/admin/export', requireAdminAuth, async (_req, res) => {
    const rows = await getRequestHistory({ limit: 300 });
    const escapeCsv = (val: string) => `"${String(val).replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
    const header = 'id,created_at,username,channel,type,status,latency_ms,prompt';
    const lines = rows.map((r) =>
      [
        escapeCsv(r.id),
        escapeCsv(r.createdAt),
        escapeCsv(r.username),
        escapeCsv(r.channel),
        escapeCsv(r.type),
        escapeCsv(r.status),
        String(r.latencyMs),
        escapeCsv(r.prompt),
      ].join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="wqsw-history.csv"');
    res.send('\uFEFF' + [header, ...lines].join('\n'));
  });

  // Vite dev middleware or production static serving
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd || !fs.existsSync(distDir)) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`WQSW server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
