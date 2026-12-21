import React, { useState } from 'react';
import { ArrowUp, Check, Copy } from 'lucide-react';

interface EndpointDef {
  id: string;
  method: 'POST';
  path: string;
  title: string;
  description: string;
  promptField: 'message' | 'prompt';
  defaultPrompt: string;
  extraFields: Record<string, unknown>;
}

const ENDPOINTS: EndpointDef[] = [
  {
    id: 'chat',
    method: 'POST',
    path: '/api/v1/chat',
    title: 'AI Text Chat',
    description: 'Returns a structured WQSW response (streaming SSE is also available on /api/v1/chat/stream).',
    promptField: 'message',
    defaultPrompt: 'Explain 4 high-impact ways to speed up a modern web application.',
    extraFields: { depth: 'pro', channel: 'api', userId: 'webapp_01', username: 'Web Client' },
  },
  {
    id: 'image',
    method: 'POST',
    path: '/api/v1/media/image',
    title: 'Photo Generation',
    description: 'Generates an image render or refined prompt with optical camera parameters.',
    promptField: 'prompt',
    defaultPrompt: 'Minimalist Scandinavian coffee shop in soft morning light, editorial photography',
    extraFields: { style: 'Photorealism', aspectRatio: '16:9', channel: 'api' },
  },
  {
    id: 'music',
    method: 'POST',
    path: '/api/v1/media/music',
    title: 'Music Generation',
    description: 'Returns synthesized WAV audio or a complete musical score with BPM and chord progression.',
    promptField: 'prompt',
    defaultPrompt: 'Calm atmospheric ambient track for deep concentration and coding',
    extraFields: { genre: 'Atmospheric Electronic', bpm: 96, channel: 'api' },
  },
  {
    id: 'video',
    method: 'POST',
    path: '/api/v1/media/video',
    title: 'Video Generation',
    description: 'Returns an MP4 clip or scene-by-scene storyboard with camera motion cues.',
    promptField: 'prompt',
    defaultPrompt: 'Smooth aerial glide over a neon-lit skyline after evening rain',
    extraFields: { durationSec: 6, aspectRatio: '16:9', channel: 'api' },
  },
];

export function ApiExplorer() {
  const [selectedId, setSelectedId] = useState('chat');
  const [snippetLang, setSnippetLang] = useState<'fetch' | 'curl' | 'python'>('fetch');
  const [quickInput, setQuickInput] = useState(ENDPOINTS[0].defaultPrompt);
  const [responseText, setResponseText] = useState<string>('');
  const [responseMeta, setResponseMeta] = useState<{ status: number; ms: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);

  const selected = ENDPOINTS.find((e) => e.id === selectedId) || ENDPOINTS[0];
  const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://YOUR_SERVER';

  const currentPayload = {
    [selected.promptField]: quickInput.trim() || selected.defaultPrompt,
    ...selected.extraFields,
  };
  const payloadJson = JSON.stringify(currentPayload, null, 2);

  const selectEndpoint = (ep: EndpointDef) => {
    setSelectedId(ep.id);
    setQuickInput(ep.defaultPrompt);
    setResponseText('');
    setResponseMeta(null);
  };

  const buildSnippet = () => {
    if (snippetLang === 'curl') {
      return `curl -X POST "${baseUrl}${selected.path}" \\\n  -H "Content-Type: application/json" \\\n  -H "Authorization: Bearer YOUR_API_ACCESS_KEY" \\\n  -d '${payloadJson.replace(/\n\s*/g, ' ')}'`;
    }
    if (snippetLang === 'python') {
      return `import requests\n\nresp = requests.post(\n    "${baseUrl}${selected.path}",\n    headers={"Authorization": "Bearer YOUR_API_ACCESS_KEY"},\n    json=${payloadJson},\n    timeout=120,\n)\nprint(resp.json())`;
    }
    return `const response = await fetch("${baseUrl}${selected.path}", {\n  method: "POST",\n  headers: {\n    "Content-Type": "application/json",\n    "Authorization": "Bearer YOUR_API_ACCESS_KEY",\n  },\n  body: JSON.stringify(${payloadJson}),\n});\nconst data = await response.json();\nconsole.log(data);`;
  };

  const handleTest = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (running) return;
    setRunning(true);
    setResponseText('');
    const started = performance.now();
    try {
      const res = await fetch(selected.path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(currentPayload),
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
      setResponseText(err instanceof Error ? err.message : 'Network error.');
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
    <div className="relative flex h-full min-h-0 flex-col bg-white">
      {/* Endpoint Selector Bar */}
      <div className="z-10 flex shrink-0 flex-wrap items-center justify-between gap-4 bg-white/80 px-6 py-2.5 backdrop-blur-xl">
        <div className="flex items-center gap-1 rounded-xl bg-zinc-100 p-1">
          {ENDPOINTS.map((ep) => (
            <button
              key={ep.id}
              type="button"
              onClick={() => selectEndpoint(ep)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                ep.id === selected.id
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              {ep.title}
            </button>
          ))}
        </div>

        <span className="font-mono text-xs text-zinc-500">
          {selected.method} {selected.path}
        </span>
      </div>

      {/* Scrollable Docs + Live Response */}
      <div className="flex-1 overflow-y-auto px-4 pt-6 pb-28 sm:px-6">
        <div className="mx-auto max-w-4xl space-y-6">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-zinc-950">{selected.title}</h1>
            <p className="mt-1 text-sm text-zinc-600">{selected.description}</p>
          </div>

          <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 text-zinc-100">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-4 py-2.5">
              <div className="flex items-center gap-1">
                {(['fetch', 'curl', 'python'] as const).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setSnippetLang(lang)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      snippetLang === lang
                        ? 'bg-zinc-800 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {lang === 'fetch' ? 'JavaScript' : lang === 'curl' ? 'cURL' : 'Python'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleCopySnippet}
                className="inline-flex items-center gap-1.5 text-xs text-zinc-300 hover:text-white whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-zinc-100">
              <code>{buildSnippet()}</code>
            </pre>
          </div>

          {(running || responseText) && (
            <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-50">
              <div className="flex items-center justify-between border-b border-zinc-200 bg-white px-4 py-2.5 text-xs">
                <span className="font-semibold text-zinc-900">Server Response</span>
                {responseMeta && (
                  <span className="font-mono text-zinc-500 tabular-nums">
                    HTTP {responseMeta.status} · {responseMeta.ms} ms
                  </span>
                )}
              </div>
              {running ? (
                <div className="p-5 text-xs text-zinc-500">Sending test request to {selected.path}...</div>
              ) : (
                <pre className="max-h-96 overflow-auto bg-zinc-950 p-4 font-mono text-xs leading-relaxed text-zinc-100">
                  {responseText}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Floating Blurred Glass Bottom Quick-Test Input Bar */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-white via-white/80 to-transparent px-4 pt-8 pb-5 sm:px-6">
        <form
          onSubmit={handleTest}
          className="pointer-events-auto mx-auto flex max-w-4xl items-center gap-2 rounded-3xl bg-white/75 p-1.5 shadow-[0_12px_36px_-10px_rgba(9,9,11,0.14)] ring-1 ring-zinc-900/[0.08] backdrop-blur-2xl transition-all focus-within:bg-white/90 focus-within:ring-zinc-900/20"
        >
          <span className="hidden pl-3 font-mono text-xs font-semibold text-zinc-500 sm:inline">
            POST {selected.path}
          </span>
          <input
            type="text"
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            placeholder="Enter a test prompt for the API..."
            className="flex-1 bg-transparent px-3 py-2 text-sm text-zinc-950 placeholder:text-zinc-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={running}
            className="inline-flex h-10 items-center gap-1.5 rounded-2xl bg-zinc-950 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-600 disabled:bg-zinc-200 disabled:text-zinc-400 whitespace-nowrap shrink-0"
          >
            <ArrowUp className="h-3.5 w-3.5" />
            <span>{running ? 'Sending...' : 'Test API'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
