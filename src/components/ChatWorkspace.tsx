import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, Copy, RotateCcw } from 'lucide-react';
import type { ChatDepth, ChatMessage } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

const DEPTH_OPTIONS: Array<{ id: ChatDepth; label: string }> = [
  { id: 'detailed', label: 'Подробный' },
  { id: 'technical', label: 'Технический' },
  { id: 'creative', label: 'Творческий' },
  { id: 'concise', label: 'Краткий' },
];

const STARTER_PROMPTS = [
  'Кто ты и на какой модели работаешь? Объясни свои возможности.',
  'Составь подробную архитектуру высоконагруженного веб-сервиса на Ubuntu с Docker, Nginx и PostgreSQL.',
  'Напиши детальный бизнес-план запуска SaaS-продукта с оценкой рисков и пошаговым планом на 90 дней.',
  'Объясни простым языком, как работает TLS/SSL рукопожатие и почему HTTPS обязателен для API.',
];

export function ChatWorkspace() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [depth, setDepth] = useState<ChatDepth>('detailed');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const sendMessage = async (textToSend?: string) => {
    const content = (textToSend ?? input).trim();
    if (!content || loading) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: content,
      createdAt: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setError(null);
    setLoading(true);

    try {
      const res = await fetch('/api/v1/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: content,
          history: messages.slice(-8).map((m) => ({ role: m.role, text: m.text })),
          depth,
          channel: 'web',
          userId: 'web_operator',
          username: 'Оператор веб-чата',
        }),
      });
      const data = (await res.json()) as { reply?: string; latencyMs?: number; error?: string };
      if (!res.ok || !data.reply) {
        throw new Error(data.error || 'Не удалось получить ответ от сервера.');
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: data.reply!,
          latencyMs: data.latencyMs,
          createdAt: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка соединения с сервером.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => undefined);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col bg-white">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {DEPTH_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setDepth(opt.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                depth === opt.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-500">
          <span>Скрытая идентификация модели активна</span>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setError(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Новый диалог</span>
            </button>
          )}
        </div>
      </div>

      {/* Messages Viewport */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-3xl">
          {messages.length === 0 ? (
            <div className="py-10">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                Интеллектуальный чат WQSW
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
                Модель настроена на глубокие, структурированные и развёрнутые ответы. Все диалоги
                автоматически сохраняются в историю запросов для админ-панели.
              </p>

              <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {STARTER_PROMPTS.map((prompt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => sendMessage(prompt)}
                    className="rounded-xl border border-slate-200 bg-white p-4 text-left text-sm leading-relaxed text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={msg.role === 'user' ? 'flex justify-end' : 'flex justify-start'}
                >
                  {msg.role === 'user' ? (
                    <div className="max-w-[82%] rounded-2xl bg-slate-900 px-4 py-3 text-[15px] leading-relaxed text-white">
                      <div className="whitespace-pre-wrap">{msg.text}</div>
                      <div className="mt-1.5 text-right font-mono text-[11px] text-slate-400 tabular-nums">
                        {msg.createdAt}
                      </div>
                    </div>
                  ) : (
                    <div className="w-full rounded-xl border border-slate-200 bg-white px-5 py-4">
                      <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2 text-xs text-slate-500">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">WQSW</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{msg.createdAt}</span>
                          {typeof msg.latencyMs === 'number' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {(msg.latencyMs / 1000).toFixed(1)} сек
                              </span>
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.id, msg.text)}
                          className="inline-flex items-center gap-1 text-slate-500 transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
                        >
                          {copiedId === msg.id ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{copiedId === msg.id ? 'Скопировано' : 'Копировать'}</span>
                        </button>
                      </div>
                      <MarkdownRenderer content={msg.text} />
                    </div>
                  )}
                </div>
              ))}

              {loading && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-5 py-4">
                  <div className="text-xs font-medium text-slate-500">
                    WQSW формирует развёрнутый ответ...
                  </div>
                  <div className="mt-3 space-y-2">
                    <div className="h-3 w-3/4 rounded bg-slate-200" />
                    <div className="h-3 w-full rounded bg-slate-200" />
                    <div className="h-3 w-2/3 rounded bg-slate-200" />
                  </div>
                </div>
              )}

              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {error}
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </div>

      {/* Composer */}
      <div className="border-t border-slate-200 bg-white px-6 py-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="mx-auto flex max-w-3xl items-end gap-3"
        >
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
              }
            }}
            placeholder="Напишите задачу или вопрос... (Enter — отправить, Shift+Enter — новая строка)"
            className="min-h-[52px] max-h-40 flex-1 resize-y rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex h-[52px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap shrink-0"
          >
            <ArrowUp className="h-4 w-4" />
            <span>Отправить</span>
          </button>
        </form>
      </div>
    </div>
  );
}
