import React, { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import type { ChatDepth, MusicCompositionResult } from '../types';
import { renderCompositionToWavBlob } from '../utils/audioSynth';

type BotMode = 'chat' | 'image' | 'music' | 'video';

interface TgMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
  time: string;
  showMenu?: boolean;
  imageSrc?: string;
  audioSrc?: string;
  videoSrc?: string;
}

const DEPTH_LABELS: Record<ChatDepth, string> = {
  detailed: 'Подробный',
  technical: 'Технический',
  creative: 'Творческий',
  concise: 'Краткий',
};

const DEPTH_ORDER: ChatDepth[] = ['detailed', 'technical', 'creative', 'concise'];

export function TelegramSimulator() {
  const [mode, setMode] = useState<BotMode>('chat');
  const [depth, setDepth] = useState<ChatDepth>('detailed');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [chatHistory, setChatHistory] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([]);
  const [messages, setMessages] = useState<TgMessage[]>([
    {
      id: 'welcome',
      sender: 'bot',
      text: 'Добро пожаловать в WQSW.\n\nВыберите режим в меню кнопок ниже или отправьте сообщение — бот отвечает через сервер, помнит контекст диалога, присылает фото/аудио/видео и сохраняет все запросы в админ-панель.',
      time: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
      showMenu: true,
    },
  ]);

  const blobUrlsRef = useRef<string[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

  useEffect(() => {
    return () => {
      for (const u of blobUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
    };
  }, []);

  const nowStr = () => new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

  const selectMode = (nextMode: BotMode) => {
    setMode(nextMode);
    const modeTexts: Record<BotMode, string> = {
      chat: 'Режим «Умный чат» активен. Напишите любой вопрос — WQSW ответит развёрнуто и структурированно.',
      image: 'Режим «Создать фото» активен. Опишите сцену, стиль и освещение.',
      music: 'Режим «Создать музыку» активен. Укажите жанр, темп и настроение — пришлю WAV-трек прямо в чат.',
      video: 'Режим «Создать видео» активен. Опишите сюжет и движение камеры.',
    };
    setMessages((prev) => [
      ...prev,
      { id: `b_${Date.now()}`, sender: 'bot', text: modeTexts[nextMode], time: nowStr(), showMenu: true },
    ]);
  };

  const cycleDepth = () => {
    const next = DEPTH_ORDER[(DEPTH_ORDER.indexOf(depth) + 1) % DEPTH_ORDER.length];
    setDepth(next);
    setMessages((prev) => [
      ...prev,
      {
        id: `d_${Date.now()}`,
        sender: 'bot',
        text: `Стиль ответов переключён на «${DEPTH_LABELS[next]}».`,
        time: nowStr(),
        showMenu: true,
      },
    ]);
  };

  const clearDialog = () => {
    setChatHistory([]);
    setMessages((prev) => [
      ...prev,
      {
        id: `c_${Date.now()}`,
        sender: 'bot',
        text: 'Контекст диалога очищен. Можем начать новую тему.',
        time: nowStr(),
        showMenu: true,
      },
    ]);
  };

  const showHelp = () => {
    setMessages((prev) => [
      ...prev,
      {
        id: `h_${Date.now()}`,
        sender: 'bot',
        text: 'Доступные команды WQSW:\n/start — запуск и главное меню\n/menu — показать кнопки режимов\n/clear — очистить память диалога\n\nВсе обращения пользователей сохраняются в PostgreSQL и доступны в веб-админке.',
        time: nowStr(),
        showMenu: true,
      },
    ]);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;

    setInput('');
    setMessages((prev) => [...prev, { id: `u_${Date.now()}`, sender: 'user', text, time: nowStr() }]);

    if (text === '/start' || text === '/menu') {
      setMessages((prev) => [
        ...prev,
        { id: `m_${Date.now()}`, sender: 'bot', text: 'Главное меню WQSW:', time: nowStr(), showMenu: true },
      ]);
      return;
    }

    if (text === '/clear') {
      clearDialog();
      return;
    }

    setBusy(true);
    try {
      const endpointMap: Record<BotMode, string> = {
        chat: '/api/v1/chat',
        image: '/api/v1/media/image',
        music: '/api/v1/media/music',
        video: '/api/v1/media/video',
      };

      const res = await fetch(endpointMap[mode], {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          prompt: text,
          history: mode === 'chat' ? chatHistory.slice(-8) : [],
          depth,
          channel: 'telegram',
          userId: 'tg_demo_user',
          username: '@telegram_tester',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ошибка обработки запроса.');

      if (mode === 'chat') {
        const replyText = data.reply || 'Пустой ответ.';
        setChatHistory((prev) => [
          ...prev.slice(-10),
          { role: 'user', text },
          { role: 'assistant', text: replyText },
        ]);
        setMessages((prev) => [
          ...prev,
          { id: `r_${Date.now()}`, sender: 'bot', text: replyText, time: nowStr(), showMenu: true },
        ]);
      } else if (mode === 'image') {
        const r = data.result;
        const imgSrc =
          r.imageUrl ||
          (r.svgPreview ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(r.svgPreview)}` : undefined);
        setMessages((prev) => [
          ...prev,
          {
            id: `r_${Date.now()}`,
            sender: 'bot',
            text: `Фото готово: ${r.title}\n${r.compositionSummaryRu}`,
            imageSrc: imgSrc,
            time: nowStr(),
            showMenu: true,
          },
        ]);
      } else if (mode === 'music') {
        const r = data.result as MusicCompositionResult;
        let audioSrc = r.audioUrl;
        if (!audioSrc) {
          const blob = renderCompositionToWavBlob(r);
          audioSrc = URL.createObjectURL(blob);
          blobUrlsRef.current.push(audioSrc);
        }
        setMessages((prev) => [
          ...prev,
          {
            id: `r_${Date.now()}`,
            sender: 'bot',
            text: `Трек: ${r.title}\n${r.genre} · ${r.bpm} BPM · ${r.musicalKey}\nАккорды: ${(r.chords || []).join(' → ')}`,
            audioSrc,
            time: nowStr(),
            showMenu: true,
          },
        ]);
      } else {
        const r = data.result;
        const scenes = (r.scenes || [])
          .map((s: { timeRange: string; visualRu: string }) => `• ${s.timeRange}: ${s.visualRu}`)
          .join('\n');
        setMessages((prev) => [
          ...prev,
          {
            id: `r_${Date.now()}`,
            sender: 'bot',
            text: `Видео: ${r.title} (${r.durationSec}s)\nКамера: ${r.cameraMovementRu}${scenes ? `\n\n${scenes}` : ''}`,
            videoSrc: r.videoUrl,
            time: nowStr(),
            showMenu: true,
          },
        ]);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          sender: 'bot',
          text: `Ошибка: ${err instanceof Error ? err.message : 'Сбой сети'}`,
          time: nowStr(),
          showMenu: true,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Telegram-бот WQSW и интерактивное меню
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Полный интерактивный тест логики серверного бота (<span className="font-mono text-xs">deploy/bot/bot.py</span> на aiogram 3).
          Работают все кнопки меню, память диалога, генерация фото/WAV-музыки/видео и автоматическая запись в админ-панель.
        </p>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3.5">
            <div>
              <div className="text-sm font-semibold text-slate-900">WQSW Bot</div>
              <div className="text-xs text-slate-500">
                Режим: {mode === 'chat' ? 'Умный чат' : mode === 'image' ? 'Фото' : mode === 'music' ? 'Музыка' : 'Видео'} · Стиль: {DEPTH_LABELS[depth]}
              </div>
            </div>
            <span className="font-mono text-xs text-slate-400">aiogram 3</span>
          </div>

          <div ref={scrollRef} className="h-[480px] space-y-4 overflow-y-auto p-5">
            {messages.map((m) => (
              <div key={m.id} className={m.sender === 'user' ? 'flex justify-end' : 'flex flex-col items-start'}>
                <div
                  className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    m.sender === 'user'
                      ? 'bg-blue-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-800'
                  }`}
                >
                  {m.imageSrc && (
                    <img
                      src={m.imageSrc}
                      alt="Сгенерированное изображение"
                      referrerPolicy="no-referrer"
                      className="mb-2.5 max-h-56 w-full rounded-lg object-cover"
                    />
                  )}
                  {m.audioSrc && (
                    <audio src={m.audioSrc} controls className="mb-2.5 w-full min-w-[240px]" />
                  )}
                  {m.videoSrc && (
                    <video src={m.videoSrc} controls className="mb-2.5 w-full rounded-lg" />
                  )}
                  <div>{m.text}</div>
                  <div
                    className={`mt-1 text-right font-mono text-[11px] tabular-nums ${
                      m.sender === 'user' ? 'text-blue-100' : 'text-slate-400'
                    }`}
                  >
                    {m.time}
                  </div>
                </div>

                {m.showMenu && (
                  <div className="mt-2 grid w-full max-w-[88%] grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => selectMode('chat')}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
                    >
                      Умный чат
                    </button>
                    <button
                      type="button"
                      onClick={() => selectMode('image')}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
                    >
                      Создать фото
                    </button>
                    <button
                      type="button"
                      onClick={() => selectMode('music')}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
                    >
                      Создать музыку
                    </button>
                    <button
                      type="button"
                      onClick={() => selectMode('video')}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
                    >
                      Создать видео
                    </button>
                    <button
                      type="button"
                      onClick={cycleDepth}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
                    >
                      Стиль: {DEPTH_LABELS[depth]}
                    </button>
                    <button
                      type="button"
                      onClick={clearDialog}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
                    >
                      Очистить диалог
                    </button>
                    <button
                      type="button"
                      onClick={showHelp}
                      className="col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
                    >
                      Помощь и команды
                    </button>
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <div className="inline-block rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-500">
                WQSW обрабатывает запрос...
              </div>
            )}
          </div>

          <form onSubmit={handleSend} className="flex items-center gap-2 border-t border-slate-200 bg-white p-3">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Напишите сообщение боту, /menu или /clear..."
              className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:bg-slate-300 whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" />
              <span>Отправить</span>
            </button>
          </form>
        </div>

        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">Возможности бота WQSW</h2>
            <ul className="mt-3 space-y-2.5 text-sm text-slate-600">
              <li>1. Кнопочное меню переключения режимов: Умный чат, Фото, Музыка и Видео.</li>
              <li>2. Четыре стиля ответов: Подробный, Технический, Творческий и Краткий.</li>
              <li>3. Память контекста диалога с быстрой очисткой по кнопке или команде <span className="font-mono text-xs">/clear</span>.</li>
              <li>4. Автоматическая запись всех пользователей и обращений в админ-панель.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
