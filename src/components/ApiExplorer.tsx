import React, { useState } from 'react';
import { Check, Copy, Play } from 'lucide-react';

interface EndpointDef {
  id: string;
  method: 'POST';
  path: string;
  title: string;
  description: string;
  sampleBody: Record<string, unknown>;
}

const ENDPOINTS: EndpointDef[] = [
  {
    id: 'chat',
    method: 'POST',
    path: '/api/v1/chat',
    title: 'Текстовый ИИ-чат',
    description: 'Отправляет запрос локальной модели (или облачному ядру) и возвращает развёрнутый ответ без раскрытия имени модели.',
    sampleBody: {
      message: 'Напиши пошаговый план запуска SaaS-платформы на Ubuntu.',
      depth: 'detailed',
      channel: 'api',
      userId: 'webapp_user_01',
      username: 'External Web App',
    },
  },
  {
    id: 'image',
    method: 'POST',
    path: '/api/v1/media/image',
    title: 'Генерация фото',
    description: 'Возвращает готовый URL фото (при подключённом GPU-воркере) или детальный промпт + оптические параметры + SVG-превью.',
    sampleBody: {
      prompt: 'Минималистичная кофейня в скандинавском стиле, мягкий утренний свет',
      style: 'Фотореализм',
      aspectRatio: '16:9',
      channel: 'api',
    },
  },
  {
    id: 'music',
    method: 'POST',
    path: '/api/v1/media/music',
    title: 'Генерация музыки',
    description: 'Генерирует партитуру (BPM, тональность, аккорды, мелодию) или готовый аудиопоток с локального MusicGen.',
    sampleBody: {
      prompt: 'Спокойный атмосферный эмбиент для концентрации и работы',
      genre: 'Атмосферная электроника',
      bpm: 96,
      channel: 'api',
    },
  },
  {
    id: 'video',
    method: 'POST',
    path: '/api/v1/media/video',
    title: 'Генерация видео',
    description: 'Возвращает видео-файл с локального воркера или покадровую раскадровку с движением камеры.',
    sampleBody: {
      prompt: 'Плавный пролёт камеры над вечерним мегаполисом после дождя',
      durationSec: 6,
      aspectRatio: '16:9',
      channel: 'api',
    },
  },
];

export function ApiExplorer() {
  const [selectedId, setSelectedId] = useState('chat');
  const [snippetLang, setSnippetLang] = useState<'fetch' | 'curl' | 'python'>('fetch');
  const [requestBody, setRequestBody] = useState(JSON.stringify(ENDPOINTS[0].sampleBody, null, 2));
  const [responseText, setResponseText] = useState<string>('');
  const [responseMeta, setResponseMeta] = useState<{ status: number; ms: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);

  const selected = ENDPOINTS.find((e) => e.id === selectedId) || ENDPOINTS[0];
  const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://ВАШ_СЕРВЕР';

  const selectEndpoint = (ep: EndpointDef) => {
    setSelectedId(ep.id);
    setRequestBody(JSON.stringify(ep.sampleBody, null, 2));
    setResponseText('');
    setResponseMeta(null);
  };

  const buildSnippet = () => {
    if (snippetLang === 'curl') {
      return `curl -X POST "${baseUrl}${selected.path}" \\\n  -H "Content-Type: application/json" \\\n  -H "Authorization: Bearer YOUR_API_ACCESS_KEY" \\\n  -d '${requestBody.replace(/\n\s*/g, ' ')}'`;
    }
    if (snippetLang === 'python') {
      return `import requests\n\nresp = requests.post(\n    "${baseUrl}${selected.path}",\n    headers={"Authorization": "Bearer YOUR_API_ACCESS_KEY"},\n    json=${requestBody.replace(/true/g, 'True').replace(/false/g, 'False')},\n    timeout=120,\n)\nprint(resp.json())`;
    }
    return `const response = await fetch("${baseUrl}${selected.path}", {\n  method: "POST",\n  headers: {\n    "Content-Type": "application/json",\n    "Authorization": "Bearer YOUR_API_ACCESS_KEY",\n  },\n  body: JSON.stringify(${requestBody}),\n});\nconst data = await response.json();\nconsole.log(data);`;
  };

  const handleTest = async () => {
    setRunning(true);
    setResponseText('');
    const started = performance.now();
    try {
      const parsed = JSON.parse(requestBody);
      const res = await fetch(selected.path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      const text = await res.text();
      let formatted = text;
      try {
        formatted = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        // keep raw
      }
      setResponseMeta({ status: res.status, ms: Math.round(performance.now() - started) });
      setResponseText(formatted);
    } catch (err) {
      setResponseMeta({ status: 400, ms: Math.round(performance.now() - started) });
      setResponseText(err instanceof Error ? err.message : 'Ошибка JSON или сети.');
    } finally {
      setRunning(false);
    }
  };

  const handleCopySnippet = () => {
    navigator.clipboard.writeText(buildSnippet()).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          REST API для веб-приложений
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Подключайте любые сторонние сайты и мобильные приложения к серверу по HTTPS. Ниже можно
          протестировать каждый метод в реальном времени и скопировать готовый код.
        </p>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Endpoints List */}
        <div className="space-y-2 lg:col-span-4">
          {ENDPOINTS.map((ep) => (
            <button
              key={ep.id}
              type="button"
              onClick={() => selectEndpoint(ep)}
              className={`w-full rounded-xl border p-4 text-left transition-colors ${
                ep.id === selected.id
                  ? 'border-blue-600 bg-blue-50/40'
                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2 font-mono text-xs">
                <span className="font-semibold text-blue-700">{ep.method}</span>
                <span className="text-slate-700">{ep.path}</span>
              </div>
              <div className="mt-1.5 text-sm font-semibold text-slate-900">{ep.title}</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{ep.description}</p>
            </button>
          ))}
        </div>

        {/* Interactive Tester & Code Snippets */}
        <div className="space-y-6 lg:col-span-8">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="font-mono text-xs font-semibold text-slate-900">
                POST {selected.path}
              </div>
              <button
                type="button"
                onClick={handleTest}
                disabled={running}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300 whitespace-nowrap shrink-0"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{running ? 'Выполняю...' : 'Отправить тестовый запрос'}</span>
              </button>
            </div>

            <div className="mt-4">
              <label className="block text-xs font-semibold text-slate-700">Тело запроса (JSON)</label>
              <textarea
                rows={7}
                value={requestBody}
                onChange={(e) => setRequestBody(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            {responseText && (
              <div className="mt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Ответ сервера</span>
                  {responseMeta && (
                    <span className="font-mono text-slate-500 tabular-nums">
                      HTTP {responseMeta.status} · {responseMeta.ms} мс
                    </span>
                  )}
                </div>
                <pre className="mt-1.5 max-h-64 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-100">
                  {responseText}
                </pre>
              </div>
            )}
          </div>

          {/* Code Snippet Generator */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950 text-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-2.5">
              <div className="flex items-center gap-1">
                {(['fetch', 'curl', 'python'] as const).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setSnippetLang(lang)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      snippetLang === lang
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {lang === 'fetch' ? 'JavaScript (fetch)' : lang === 'curl' ? 'cURL' : 'Python'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleCopySnippet}
                className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Скопировано' : 'Копировать пример'}</span>
              </button>
            </div>
            <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-slate-100">
              <code>{buildSnippet()}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
