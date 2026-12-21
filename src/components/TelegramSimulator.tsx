import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  BadgeCheck,
  Check,
  CheckCheck,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  MessageSquareText,
  Mic,
  MicOff,
  Music,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { recordCloudRequest } from '../services/cloudStore';
import type { ChatDepth, MusicCompositionResult } from '../types';
import { renderCompositionToWavBlob } from '../utils/audioSynth';
import { MarkdownRenderer } from './MarkdownRenderer';

type BotMode = 'chat' | 'image' | 'music' | 'video';
type BotPersona = 'universal' | 'developer' | 'marketer' | 'translator';

interface VideoSceneItem {
  timeRange: string;
  visualRu: string;
  cameraActionRu?: string;
}

interface TgMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
  time: string;
  latencyMs?: number;
  modeTag?: string;
  showMenu?: boolean;
  showPersonaPicker?: boolean;
  showFollowups?: boolean;
  imageSrc?: string;
  imagePromptEn?: string;
  audioSrc?: string;
  audioTitle?: string;
  audioChords?: string[];
  videoSrc?: string;
  videoScenes?: VideoSceneItem[];
  videoPromptEn?: string;
  reaction?: string;
}

const MODE_META: Record<
  BotMode,
  { label: string; actionStatus: string; placeholder: string; icon: React.ComponentType<{ className?: string }> }
> = {
  chat: {
    label: 'Chat',
    actionStatus: 'typing...',
    placeholder: 'Message WQSW Bot or type / for commands...',
    icon: MessageSquareText,
  },
  image: {
    label: 'Photo',
    actionStatus: 'creating photo...',
    placeholder: 'Describe the scene, lighting, and visual style...',
    icon: ImageIcon,
  },
  music: {
    label: 'Music',
    actionStatus: 'composing track...',
    placeholder: 'Describe genre, mood, and tempo...',
    icon: Music,
  },
  video: {
    label: 'Video',
    actionStatus: 'building scene...',
    placeholder: 'Describe the video shot and camera motion...',
    icon: Film,
  },
};

const DEPTH_LABELS: Record<ChatDepth, string> = {
  pro: 'WQSW Pro',
  fast: 'WQSW Fast',
  code: 'WQSW Code',
  creative: 'WQSW Creative',
};

const DEPTH_ORDER: ChatDepth[] = ['pro', 'fast', 'code', 'creative'];

const PERSONAS: Record<
  BotPersona,
  { label: string; short: string; prefix: string }
> = {
  universal: {
    label: 'Universal',
    short: 'Balanced clarity & depth',
    prefix: '',
  },
  developer: {
    label: 'Senior Engineer',
    short: 'Clean code & architecture',
    prefix: '[Role: Senior software architect. Respond with engineering precision, runnable code examples, and concise trade-offs.]\n\n',
  },
  marketer: {
    label: 'Product Marketer',
    short: 'Positioning, copy & growth',
    prefix: '[Role: sharp product marketer. Deliver concrete positioning, crisp copy, and measurable growth tactics.]\n\n',
  },
  translator: {
    label: 'Translator',
    short: 'Natural, fluent translation',
    prefix: '[Role: editorial translator. Translate naturally and offer the cleanest phrasing.]\n\n',
  },
};

const SLASH_COMMANDS: Array<{ cmd: string; desc: string }> = [
  { cmd: '/start', desc: 'Restart bot and open main menu' },
  { cmd: '/menu', desc: 'Show interactive mode keyboard' },
  { cmd: '/pro', desc: 'Switch model to WQSW Pro' },
  { cmd: '/fast', desc: 'Switch model to WQSW Fast' },
  { cmd: '/code', desc: 'Enable WQSW Code engineering mode' },
  { cmd: '/creative', desc: 'Enable WQSW Creative writing mode' },
  { cmd: '/photo', desc: 'Switch to image generation' },
  { cmd: '/music', desc: 'Switch to WAV music synthesis' },
  { cmd: '/video', desc: 'Switch to video scene generation' },
  { cmd: '/persona', desc: 'Pick an assistant role' },
  { cmd: '/stats', desc: 'View live session metrics' },
  { cmd: '/clear', desc: 'Clear conversation memory' },
  { cmd: '/help', desc: 'Show bot command reference' },
];

const QUICK_SCENARIOS: Array<{
  title: string;
  tag: string;
  mode: BotMode;
  depth?: ChatDepth;
  prompt: string;
}> = [
  {
    title: 'Telegram Bot Growth Playbook',
    tag: 'Chat · Pro',
    mode: 'chat',
    depth: 'pro',
    prompt: 'Give me a sharp step-by-step launch plan to grow a new AI Telegram bot from 0 to 5,000 active users, plus a channel comparison table.',
  },
  {
    title: 'Rainy Tokyo Architecture',
    tag: 'Photo',
    mode: 'image',
    prompt: 'Minimalist architectural photo of Tokyo at night after rain, warm storefront glow reflected on wet asphalt, 35mm lens',
  },
  {
    title: 'Midnight Focus Synthwave',
    tag: 'Music · WAV',
    mode: 'music',
    prompt: 'Deep atmospheric synthwave with warm analog bass and airy pads for late-night engineering work',
  },
  {
    title: 'FastAPI Webhook Handler',
    tag: 'Code · Code',
    mode: 'chat',
    depth: 'code',
    prompt: 'Write a clean, minimal Telegram webhook handler in Python FastAPI with secret token header validation.',
  },
];

const REACTION_OPTIONS = ['👍', '🔥', '⚡'];

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function TelegramSimulator() {
  const { user, profile } = useAuth();
  const [mode, setMode] = useState<BotMode>('chat');
  const [depth, setDepth] = useState<ChatDepth>(() => profile?.defaultModel || 'pro');
  const [persona, setPersona] = useState<BotPersona>('universal');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [cmdMenuOpen, setCmdMenuOpen] = useState(false);
  const [cmdHighlightIdx, setCmdHighlightIdx] = useState(0);
  const [studioOpenMobile, setStudioOpenMobile] = useState(false);
  const [listening, setListening] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);

  const [chatHistory, setChatHistory] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([]);
  const [latencies, setLatencies] = useState<number[]>([]);
  const [messages, setMessages] = useState<TgMessage[]>([
    {
      id: 'welcome',
      sender: 'bot',
      text: '**WQSW Bot is ready.**\n\nI stream answers in real time with syntax-highlighted code and tables, and generate **photos**, **WAV tracks**, and **video storyboards** right inside the chat.\n\nPick a mode below or type `/` to browse bot commands.',
      time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
      modeTag: 'WQSW Pro',
      showMenu: true,
    },
  ]);

  const blobUrlsRef = useRef<string[]>([]);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const audioRefs = useRef<Record<string, HTMLAudioElement | null>>({});

  useEffect(() => {
    if (profile?.defaultModel) {
      setDepth(profile.defaultModel);
    }
  }, [profile?.defaultModel]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: streamingMsgId ? 'auto' : 'smooth' });
  }, [messages, busy, streamingMsgId]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = '0px';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 42), 136);
    el.style.height = `${nextHeight}px`;
  }, [input]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      recognitionRef.current?.stop();
      for (const u of blobUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
    };
  }, []);

  const filteredCommands = useMemo(() => {
    const trimmed = input.trim();
    if (!trimmed.startsWith('/')) return SLASH_COMMANDS;
    const q = trimmed.toLowerCase();
    return SLASH_COMMANDS.filter(
      (c) => c.cmd.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q)
    );
  }, [input]);

  const isSlashVisible = cmdMenuOpen || input.trim().startsWith('/');

  useEffect(() => {
    setCmdHighlightIdx(0);
  }, [filteredCommands.length, isSlashVisible]);

  const nowStr = () => new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

  const avgLatencySec = useMemo(() => {
    if (latencies.length === 0) return '—';
    const avg = latencies.reduce((acc, v) => acc + v, 0) / latencies.length;
    return `${(avg / 1000).toFixed(1)}s`;
  }, [latencies]);

  const pushBotNotice = (text: string, extras?: Partial<TgMessage>) => {
    setMessages((prev) => [
      ...prev,
      {
        id: `b_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        sender: 'bot',
        text,
        time: nowStr(),
        ...extras,
      },
    ]);
  };

  const selectMode = (nextMode: BotMode, silent = false) => {
    setMode(nextMode);
    if (silent) return;
    const modeTexts: Record<BotMode, string> = {
      chat: '**Smart Chat** mode active. Ask any question for live-streamed answers with code, tables, and structured takeaways.',
      image: '**Create Photo** mode active. Describe the scene, lens, and lighting — I will return the generated artwork right here.',
      music: '**Create Music** mode active. Specify genre and mood — I will synthesize a playable WAV track in chat.',
      video: '**Create Video** mode active. Describe the action and camera movement — I will generate a scene storyboard or MP4.',
    };
    pushBotNotice(modeTexts[nextMode], { modeTag: MODE_META[nextMode].label });
  };

  const selectDepth = (nextDepth: ChatDepth, announce = true) => {
    setDepth(nextDepth);
    if (announce) {
      pushBotNotice(`Model switched to **${DEPTH_LABELS[nextDepth]}**.`, {
        modeTag: DEPTH_LABELS[nextDepth],
      });
    }
  };

  const cycleDepth = () => {
    const next = DEPTH_ORDER[(DEPTH_ORDER.indexOf(depth) + 1) % DEPTH_ORDER.length];
    selectDepth(next, true);
  };

  const selectPersona = (nextPersona: BotPersona, announce = true) => {
    setPersona(nextPersona);
    if (announce) {
      pushBotNotice(
        `Assistant role set to **${PERSONAS[nextPersona].label}** (${PERSONAS[nextPersona].short.toLowerCase()}).`
      );
    }
  };

  const clearDialog = () => {
    abortRef.current?.abort();
    setBusy(false);
    setStreamingMsgId(null);
    setChatHistory([]);
    pushBotNotice('Conversation memory cleared. Ready for a fresh topic.', { showMenu: true });
  };

  const toggleReaction = (msgId: string, emoji: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId ? { ...m, reaction: m.reaction === emoji ? undefined : emoji } : m
      )
    );
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => undefined);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setStreamingMsgId(null);
  };

  const toggleVoiceInput = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) {
      pushBotNotice('Voice dictation is not supported in this browser — please use the text input.');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = profile?.preferredLanguage === 'ru' ? 'ru-RU' : 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const toggleAudioPlay = (id: string) => {
    const el = audioRefs.current[id];
    if (!el) return;
    if (el.paused) {
      Object.entries(audioRefs.current).forEach(([k, a]) => {
        if (k !== id && a && !a.paused) a.pause();
      });
      el.play().then(() => setPlayingAudioId(id)).catch(() => setPlayingAudioId(null));
    } else {
      el.pause();
      setPlayingAudioId(null);
    }
  };

  const executeBotInput = async (
    rawText: string,
    overrideMode?: BotMode,
    overrideDepth?: ChatDepth
  ) => {
    const text = rawText.trim();
    if (!text || busy) return;

    setCmdMenuOpen(false);
    setInput('');
    setMessages((prev) => [
      ...prev,
      { id: `u_${Date.now()}`, sender: 'user', text, time: nowStr() },
    ]);

    const cmd = text.split(/\s+/)[0].toLowerCase();
    const argText = text.slice(cmd.length).trim();

    if (cmd === '/start' || cmd === '/menu') {
      pushBotNotice('**WQSW Bot Main Menu** — choose an action:', { showMenu: true });
      return;
    }
    if (cmd === '/clear') {
      clearDialog();
      return;
    }
    if (cmd === '/pro') {
      selectDepth('pro', !argText);
      if (!argText) return;
    }
    if (cmd === '/fast') {
      selectDepth('fast', !argText);
      if (!argText) return;
    }
    if (cmd === '/code') {
      selectDepth('code', !argText);
      if (!argText) return;
    }
    if (cmd === '/creative') {
      selectDepth('creative', !argText);
      if (!argText) return;
    }
    if (cmd === '/photo') {
      selectMode('image', Boolean(argText));
      if (!argText) return;
    }
    if (cmd === '/music') {
      selectMode('music', Boolean(argText));
      if (!argText) return;
    }
    if (cmd === '/video') {
      selectMode('video', Boolean(argText));
      if (!argText) return;
    }
    if (cmd === '/persona') {
      pushBotNotice('Choose an assistant role for this session:', { showPersonaPicker: true });
      return;
    }
    if (cmd === '/stats') {
      pushBotNotice(
        `**WQSW Bot Session Metrics**\n\n` +
          `- Mode: **${MODE_META[mode].label}**\n` +
          `- Model: **${DEPTH_LABELS[depth]}**\n` +
          `- Role: **${PERSONAS[persona].label}**\n` +
          `- Context turns: **${chatHistory.length}**\n` +
          `- Replies sent: **${latencies.length}**\n` +
          `- Avg latency: **${avgLatencySec}**`
      );
      return;
    }
    if (cmd === '/help') {
      pushBotNotice(
        `**WQSW Bot Commands**\n\n` +
          `\`/start\` · \`/menu\` — main menu\n` +
          `\`/pro\` · \`/fast\` · \`/code\` · \`/creative\` — switch model\n` +
          `\`/photo\` · \`/music\` · \`/video\` — generate media (you can include a prompt right after the command)\n` +
          `\`/persona\` — assistant role\n` +
          `\`/stats\` — session metrics · \`/clear\` — reset memory`,
        { showMenu: true }
      );
      return;
    }

    const activeMode: BotMode =
      overrideMode ??
      (cmd === '/photo'
        ? 'image'
        : cmd === '/music'
          ? 'music'
          : cmd === '/video'
            ? 'video'
            : mode);
    const activeDepth: ChatDepth =
      overrideDepth ??
      (cmd === '/pro'
        ? 'pro'
        : cmd === '/fast'
          ? 'fast'
          : cmd === '/code'
            ? 'code'
            : cmd === '/creative'
              ? 'creative'
              : depth);

    if (overrideMode) setMode(overrideMode);
    if (overrideDepth) setDepth(overrideDepth);

    const effectivePrompt = argText && cmd.startsWith('/') ? argText : text;
    const personaPrefix = activeMode === 'chat' ? PERSONAS[persona].prefix : '';
    const resolvedName = profile?.displayName || user?.displayName || '@telegram_tester';

    setBusy(true);
    const started = Date.now();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      if (activeMode === 'chat') {
        const botMsgId = `r_${Date.now()}`;
        setStreamingMsgId(botMsgId);
        setMessages((prev) => [
          ...prev,
          {
            id: botMsgId,
            sender: 'bot',
            text: '',
            time: nowStr(),
            modeTag: DEPTH_LABELS[activeDepth],
          },
        ]);

        const res = await fetch('/api/v1/chat/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            message: `${personaPrefix}${effectivePrompt}`,
            history: chatHistory.slice(-8),
            depth: activeDepth,
            channel: 'telegram',
            userId: user?.uid || 'tg_demo_user',
            username: resolvedName,
            email: user?.email || undefined,
            personalization: profile
              ? {
                  displayName: profile.displayName,
                  bio: profile.bio,
                  customInstructions: profile.customInstructions,
                  responseStyle: profile.responseStyle,
                  preferredLanguage: profile.preferredLanguage,
                }
              : undefined,
          }),
        });

        if (!res.ok || !res.body) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || 'Bot streaming error.');
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = '';
        let fullReply = '';
        let finalLatency = 0;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const events = sseBuffer.split('\n\n');
          sseBuffer = events.pop() ?? '';

          for (const rawEvent of events) {
            const line = rawEvent.split('\n').find((l) => l.startsWith('data: '));
            if (!line) continue;
            const payload = JSON.parse(line.slice(6)) as {
              delta?: string;
              done?: boolean;
              latencyMs?: number;
              error?: string;
            };
            if (payload.error) throw new Error(payload.error);
            if (payload.delta) {
              fullReply += payload.delta;
              setMessages((prev) =>
                prev.map((m) => (m.id === botMsgId ? { ...m, text: fullReply } : m))
              );
            }
            if (payload.done) {
              finalLatency = payload.latencyMs ?? Date.now() - started;
            }
          }
        }

        const elapsed = finalLatency || Date.now() - started;
        setLatencies((prev) => [...prev, elapsed]);
        setChatHistory((prev) => [
          ...prev.slice(-10),
          { role: 'user', text: effectivePrompt },
          { role: 'assistant', text: fullReply },
        ]);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === botMsgId
              ? { ...m, latencyMs: elapsed, showFollowups: Boolean(fullReply.trim()) }
              : m
          )
        );
        void recordCloudRequest(user, {
          channel: 'telegram',
          type: 'chat',
          prompt: effectivePrompt,
          responsePreview: fullReply,
          latencyMs: elapsed,
          status: 'ok',
          displayNameOverride: resolvedName,
        }).catch(() => undefined);
      } else {
        const endpointMap: Record<Exclude<BotMode, 'chat'>, string> = {
          image: '/api/v1/media/image',
          music: '/api/v1/media/music',
          video: '/api/v1/media/video',
        };

        const res = await fetch(endpointMap[activeMode], {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            prompt: effectivePrompt,
            channel: 'telegram',
            userId: user?.uid || 'tg_demo_user',
            username: resolvedName,
            email: user?.email || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Request failed.');

        const elapsed = data.latencyMs ?? Date.now() - started;
        setLatencies((prev) => [...prev, elapsed]);

        if (activeMode === 'image') {
          const r = data.result;
          const imgSrc =
            r.imageUrl ||
            (r.svgPreview ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(r.svgPreview)}` : undefined);
          void recordCloudRequest(user, {
            channel: 'telegram',
            type: 'image',
            prompt: effectivePrompt,
            responsePreview: `${r.title} — ${r.compositionSummaryRu}`,
            latencyMs: elapsed,
            status: 'ok',
            displayNameOverride: resolvedName,
          }).catch(() => undefined);
          setMessages((prev) => [
            ...prev,
            {
              id: `r_${Date.now()}`,
              sender: 'bot',
              text: `**${r.title}**\n\n${r.compositionSummaryRu}`,
              imageSrc: imgSrc,
              imagePromptEn: r.refinedPromptEn,
              modeTag: 'Photo',
              latencyMs: elapsed,
              time: nowStr(),
            },
          ]);
        } else if (activeMode === 'music') {
          const r = data.result as MusicCompositionResult;
          let audioSrc = r.audioUrl;
          if (!audioSrc) {
            const blob = renderCompositionToWavBlob(r);
            audioSrc = URL.createObjectURL(blob);
            blobUrlsRef.current.push(audioSrc);
          }
          void recordCloudRequest(user, {
            channel: 'telegram',
            type: 'music',
            prompt: effectivePrompt,
            responsePreview: `${r.title} (${r.genre}, ${r.bpm} BPM)`,
            latencyMs: elapsed,
            status: 'ok',
            displayNameOverride: resolvedName,
          }).catch(() => undefined);
          setMessages((prev) => [
            ...prev,
            {
              id: `r_${Date.now()}`,
              sender: 'bot',
              text: `**${r.title}**\n${r.genre} · ${r.bpm} BPM · ${r.musicalKey}`,
              audioSrc,
              audioTitle: r.title,
              audioChords: r.chords,
              modeTag: 'WAV Track',
              latencyMs: elapsed,
              time: nowStr(),
            },
          ]);
        } else {
          const r = data.result;
          void recordCloudRequest(user, {
            channel: 'telegram',
            type: 'video',
            prompt: effectivePrompt,
            responsePreview: `${r.title} (${r.durationSec}s)`,
            latencyMs: elapsed,
            status: 'ok',
            displayNameOverride: resolvedName,
          }).catch(() => undefined);
          setMessages((prev) => [
            ...prev,
            {
              id: `r_${Date.now()}`,
              sender: 'bot',
              text: `**${r.title}** (${r.durationSec}s · ${r.resolution || '720p'})\nCamera: ${r.cameraMovementRu}`,
              videoSrc: r.videoUrl,
              videoScenes: r.scenes || [],
              videoPromptEn: r.wanPromptEn,
              modeTag: 'Video',
              latencyMs: elapsed,
              time: nowStr(),
            },
          ]);
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        pushBotNotice(`Error: ${err instanceof Error ? err.message : 'Network failure'}`);
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      setStreamingMsgId(null);
    }
  };

  const handleSelectSlashCmd = (cmd: string) => {
    setCmdMenuOpen(false);
    if (cmd === '/photo' || cmd === '/music' || cmd === '/video') {
      setInput(`${cmd} `);
      textareaRef.current?.focus();
      return;
    }
    void executeBotInput(cmd);
  };

  const renderControlSidebar = () => (
    <div className="flex h-full flex-col justify-between gap-6 overflow-y-auto p-5">
      <div className="space-y-6">
        {/* Bot Mode Switcher */}
        <div>
          <div className="mb-2.5 text-xs font-semibold text-zinc-500">Bot Mode</div>
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(MODE_META) as BotMode[]).map((key) => {
              const Icon = MODE_META[key].icon;
              const active = mode === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => selectMode(key)}
                  className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-zinc-950 text-white shadow-xs'
                      : 'bg-white/80 text-zinc-700 hover:bg-white hover:text-zinc-950'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{MODE_META[key].label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Model Selector */}
        <div>
          <div className="mb-2.5 text-xs font-semibold text-zinc-500">Model Profile</div>
          <div className="grid grid-cols-2 gap-1.5">
            {DEPTH_ORDER.map((d) => {
              const active = depth === d;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => selectDepth(d, false)}
                  className={`rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white/80 text-zinc-700 hover:bg-white hover:text-zinc-950'
                  }`}
                >
                  {DEPTH_LABELS[d]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Role / Persona Selector */}
        <div>
          <div className="mb-2.5 text-xs font-semibold text-zinc-500">Assistant Role</div>
          <div className="space-y-1.5">
            {(Object.keys(PERSONAS) as BotPersona[]).map((p) => {
              const active = persona === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => selectPersona(p, false)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors ${
                    active
                      ? 'bg-white text-zinc-950 shadow-xs ring-1 ring-zinc-900/10'
                      : 'text-zinc-600 hover:bg-white/60 hover:text-zinc-950'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">{PERSONAS[p].label}</div>
                    <div className="truncate text-[11px] text-zinc-400">{PERSONAS[p].short}</div>
                  </div>
                  {active && <Check className="h-3.5 w-3.5 shrink-0 text-blue-600" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* 1-Click Scenarios */}
        <div>
          <div className="mb-2.5 text-xs font-semibold text-zinc-500">Quick Scenarios</div>
          <div className="space-y-2">
            {QUICK_SCENARIOS.map((sc) => (
              <button
                key={sc.title}
                type="button"
                disabled={busy}
                onClick={() => {
                  setStudioOpenMobile(false);
                  void executeBotInput(sc.prompt, sc.mode, sc.depth);
                }}
                className="w-full rounded-xl bg-white/80 p-3 text-left transition-colors hover:bg-white disabled:opacity-50"
              >
                <div className="text-[11px] font-medium text-blue-600">{sc.tag}</div>
                <div className="mt-0.5 text-xs font-semibold text-zinc-950">{sc.title}</div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live Session Metrics */}
      <div className="rounded-2xl bg-white/80 p-3.5">
        <div className="text-[11px] font-semibold text-zinc-400">Current Session</div>
        <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
          <div>
            <div className="font-mono text-sm font-bold text-zinc-950 tabular-nums">
              {chatHistory.length}
            </div>
            <div className="text-[10px] text-zinc-500">in memory</div>
          </div>
          <div>
            <div className="font-mono text-sm font-bold text-zinc-950 tabular-nums">
              {latencies.length}
            </div>
            <div className="text-[10px] text-zinc-500">replies</div>
          </div>
          <div>
            <div className="font-mono text-sm font-bold text-zinc-950 tabular-nums">
              {avgLatencySec}
            </div>
            <div className="text-[10px] text-zinc-500">avg time</div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative flex h-full min-h-0 overflow-hidden bg-zinc-50/70">
      {/* Main Interactive Telegram Feed */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Frosted-Glass Telegram Header */}
        <div className="z-10 flex shrink-0 items-center justify-between gap-4 bg-white/80 px-5 py-3 backdrop-blur-xl">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-zinc-950 via-zinc-900 to-blue-700 font-mono text-sm font-bold text-white shadow-xs">
              W
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-bold text-zinc-950">WQSW Bot</span>
                <BadgeCheck className="h-4 w-4 shrink-0 text-blue-600" />
              </div>
              <div className="truncate text-xs text-zinc-500">
                {busy ? (
                  <span className="font-medium text-blue-600">
                    {MODE_META[mode].actionStatus}
                  </span>
                ) : (
                  <span>
                    @wqsw_bot · {MODE_META[mode].label} · {DEPTH_LABELS[depth]}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={clearDialog}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100/90 px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-200/80 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>

            <button
              type="button"
              onClick={() => setStudioOpenMobile((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100/90 px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-200/80 xl:hidden whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Controls</span>
            </button>
          </div>
        </div>

        {/* Subtle Tactile Telegram Dot Pattern Canvas */}
        <div className="wqsw-tg-canvas flex-1 overflow-y-auto px-4 pt-5 pb-32 sm:px-6">
          <div className="mx-auto max-w-2xl space-y-4">
            <div className="flex justify-center pb-1">
              <span className="rounded-xl bg-white/80 px-3 py-1 text-[11px] font-medium text-zinc-500 backdrop-blur-md">
                Today · Live WQSW Server
              </span>
            </div>

            {messages.map((m) => {
              const isStreamingThis = streamingMsgId === m.id;
              const isUser = m.sender === 'user';

              return (
                <div
                  key={m.id}
                  className={`wqsw-reveal flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  {/* Message Bubble */}
                  <div
                    className={`max-w-[90%] rounded-3xl px-4 py-3 text-[14px] leading-relaxed shadow-[0_2px_12px_-4px_rgba(9,9,11,0.08)] sm:max-w-[84%] ${
                      isUser
                        ? 'rounded-br-lg bg-zinc-950 text-white'
                        : 'rounded-bl-lg bg-white/95 text-zinc-800 backdrop-blur-sm'
                    }`}
                  >
                    {!isUser && m.modeTag && (
                      <div className="mb-1.5 flex items-center justify-between gap-3 text-[11px] font-semibold text-blue-600">
                        <span>WQSW Bot · {m.modeTag}</span>
                        {typeof m.latencyMs === 'number' && (
                          <span className="font-mono font-normal text-zinc-400 tabular-nums">
                            {(m.latencyMs / 1000).toFixed(1)}s
                          </span>
                        )}
                      </div>
                    )}

                    {/* Image Attachment */}
                    {m.imageSrc && (
                      <div className="mb-3 overflow-hidden rounded-2xl bg-zinc-950">
                        <img
                          src={m.imageSrc}
                          alt="Generated WQSW artwork"
                          referrerPolicy="no-referrer"
                          className="max-h-72 w-full object-cover"
                        />
                        <div className="flex items-center justify-between gap-2 bg-zinc-900/95 px-3 py-2 text-[11px] text-zinc-300">
                          <a
                            href={m.imageSrc}
                            download={`wqsw-tg-${m.id}.png`}
                            className="inline-flex items-center gap-1.5 hover:text-white"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download</span>
                          </a>
                          {m.imagePromptEn && (
                            <button
                              type="button"
                              onClick={() => handleCopy(`${m.id}_en`, m.imagePromptEn!)}
                              className="inline-flex items-center gap-1.5 hover:text-white"
                            >
                              {copiedId === `${m.id}_en` ? (
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              <span>{copiedId === `${m.id}_en` ? 'Copied' : 'Prompt'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Audio Attachment */}
                    {m.audioSrc && (
                      <div className="mb-3 rounded-2xl bg-zinc-50 p-3">
                        <div className="flex items-center justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => toggleAudioPlay(m.id)}
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white transition-colors hover:bg-blue-700"
                            aria-label="Play audio track"
                          >
                            {playingAudioId === m.id ? (
                              <Square className="h-3.5 w-3.5 fill-current" />
                            ) : (
                              <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                            )}
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-semibold text-zinc-950">
                              {m.audioTitle || 'WQSW Track'}
                            </div>
                            {m.audioChords && m.audioChords.length > 0 && (
                              <div className="truncate font-mono text-[11px] text-zinc-500">
                                {m.audioChords.join(' → ')}
                              </div>
                            )}
                          </div>
                          <a
                            href={m.audioSrc}
                            download={`${(m.audioTitle || 'wqsw-track').replace(/\s+/g, '_')}.wav`}
                            className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 shadow-2xs hover:text-zinc-950 whitespace-nowrap shrink-0"
                          >
                            <Download className="h-3 w-3" />
                            <span>WAV</span>
                          </a>
                        </div>
                        <audio
                          ref={(el) => {
                            audioRefs.current[m.id] = el;
                          }}
                          src={m.audioSrc}
                          onEnded={() => setPlayingAudioId(null)}
                          onPause={() =>
                            setPlayingAudioId((curr) => (curr === m.id ? null : curr))
                          }
                          className="mt-2 h-8 w-full"
                          controls
                        />
                      </div>
                    )}

                    {/* Video & Storyboard Attachment */}
                    {m.videoSrc && (
                      <video
                        src={m.videoSrc}
                        controls
                        className="mb-3 w-full rounded-2xl bg-zinc-950"
                      />
                    )}
                    {m.videoScenes && m.videoScenes.length > 0 && (
                      <div className="mb-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {m.videoScenes.map((sc, idx) => (
                          <div key={idx} className="rounded-xl bg-zinc-50 p-2.5 text-xs">
                            <div className="font-mono text-[11px] font-semibold text-blue-600 tabular-nums">
                              {sc.timeRange}
                            </div>
                            <div className="mt-0.5 leading-snug text-zinc-700">{sc.visualRu}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Message Body */}
                    {isUser ? (
                      <div className="whitespace-pre-wrap">{m.text}</div>
                    ) : m.text ? (
                      <MarkdownRenderer content={m.text} streaming={isStreamingThis} />
                    ) : (
                      <div className="space-y-2 py-1">
                        <div className="wqsw-shimmer h-3 w-48 rounded bg-zinc-100" />
                        <div className="wqsw-shimmer h-3 w-36 rounded bg-zinc-100" />
                      </div>
                    )}

                    {/* Timestamp + Read Receipts / Quick Reactions */}
                    <div className="mt-1.5 flex items-center justify-between gap-3">
                      {!isUser && !isStreamingThis && m.text ? (
                        <div className="flex items-center gap-1">
                          {REACTION_OPTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => toggleReaction(m.id, emoji)}
                              className={`rounded-lg px-1.5 py-0.5 text-xs transition-colors ${
                                m.reaction === emoji
                                  ? 'bg-blue-50 ring-1 ring-blue-200'
                                  : 'opacity-50 hover:bg-zinc-100 hover:opacity-100'
                              }`}
                              aria-label={`React ${emoji}`}
                            >
                              {emoji}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => handleCopy(m.id, m.text)}
                            className="ml-1 inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-800"
                            title="Copy message"
                          >
                            {copiedId === m.id ? (
                              <Check className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      ) : (
                        <span />
                      )}

                      <div className="inline-flex items-center gap-1 font-mono text-[10px] text-zinc-400 tabular-nums">
                        <span>{m.time}</span>
                        {isUser && <CheckCheck className="h-3.5 w-3.5 text-blue-400" />}
                      </div>
                    </div>
                  </div>

                  {/* Telegram Inline Keyboard (Main Menu) */}
                  {m.showMenu && (
                    <div className="mt-1.5 grid w-full max-w-[90%] grid-cols-2 gap-1.5 sm:max-w-[84%]">
                      <button
                        type="button"
                        onClick={() => selectMode('chat')}
                        className="rounded-2xl bg-white/80 px-3 py-2 text-xs font-semibold text-zinc-800 backdrop-blur-md transition-colors hover:bg-white hover:text-blue-700"
                      >
                        Smart Chat
                      </button>
                      <button
                        type="button"
                        onClick={() => selectMode('image')}
                        className="rounded-2xl bg-white/80 px-3 py-2 text-xs font-semibold text-zinc-800 backdrop-blur-md transition-colors hover:bg-white hover:text-blue-700"
                      >
                        Create Photo
                      </button>
                      <button
                        type="button"
                        onClick={() => selectMode('music')}
                        className="rounded-2xl bg-white/80 px-3 py-2 text-xs font-semibold text-zinc-800 backdrop-blur-md transition-colors hover:bg-white hover:text-blue-700"
                      >
                        Create Music
                      </button>
                      <button
                        type="button"
                        onClick={() => selectMode('video')}
                        className="rounded-2xl bg-white/80 px-3 py-2 text-xs font-semibold text-zinc-800 backdrop-blur-md transition-colors hover:bg-white hover:text-blue-700"
                      >
                        Create Video
                      </button>
                      <button
                        type="button"
                        onClick={cycleDepth}
                        className="rounded-2xl bg-white/80 px-3 py-2 text-xs font-semibold text-zinc-800 backdrop-blur-md transition-colors hover:bg-white hover:text-blue-700"
                      >
                        Model: {DEPTH_LABELS[depth]}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          pushBotNotice('Choose an assistant role:', { showPersonaPicker: true })
                        }
                        className="rounded-2xl bg-white/80 px-3 py-2 text-xs font-semibold text-zinc-800 backdrop-blur-md transition-colors hover:bg-white hover:text-blue-700"
                      >
                        Role: {PERSONAS[persona].label}
                      </button>
                    </div>
                  )}

                  {/* Inline Persona Picker */}
                  {m.showPersonaPicker && (
                    <div className="mt-1.5 grid w-full max-w-[90%] grid-cols-2 gap-1.5 sm:max-w-[84%]">
                      {(Object.keys(PERSONAS) as BotPersona[]).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => selectPersona(p, true)}
                          className={`rounded-2xl px-3 py-2 text-xs font-semibold backdrop-blur-md transition-colors ${
                            persona === p
                              ? 'bg-zinc-950 text-white'
                              : 'bg-white/80 text-zinc-800 hover:bg-white hover:text-blue-700'
                          }`}
                        >
                          {PERSONAS[p].label}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Contextual Inline Follow-Up Keyboard */}
                  {m.showFollowups && !isStreamingThis && (
                    <div className="mt-1.5 grid w-full max-w-[90%] grid-cols-3 gap-1.5 sm:max-w-[84%]">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void executeBotInput(
                            'Condense your previous answer into the 4 sharpest takeaways.',
                            'chat',
                            'fast'
                          )
                        }
                        className="rounded-2xl bg-white/75 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 backdrop-blur-md transition-colors hover:bg-white hover:text-blue-700 disabled:opacity-50"
                      >
                        Shorter
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void executeBotInput(
                            'Show a practical runnable example or code snippet for your previous answer.',
                            'chat',
                            'code'
                          )
                        }
                        className="rounded-2xl bg-white/75 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 backdrop-blur-md transition-colors hover:bg-white hover:text-blue-700 disabled:opacity-50"
                      >
                        Example
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void executeBotInput(
                            'Format the core points of your previous answer into a compact Markdown table.',
                            'chat',
                            'pro'
                          )
                        }
                        className="rounded-2xl bg-white/75 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 backdrop-blur-md transition-colors hover:bg-white hover:text-blue-700 disabled:opacity-50"
                      >
                        As table
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            {busy && !streamingMsgId && (
              <div className="wqsw-reveal inline-flex items-center gap-2 rounded-2xl bg-white/90 px-4 py-2.5 text-xs font-medium text-zinc-600 shadow-xs backdrop-blur-md">
                <span>WQSW Bot is {MODE_META[mode].actionStatus}</span>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Floating Slash-Command Sheet + Frosted Glass Composer */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-zinc-50 via-zinc-50/85 to-transparent px-4 pt-8 pb-5 sm:px-6">
          <div className="mx-auto max-w-2xl">
            {isSlashVisible && filteredCommands.length > 0 && (
              <div className="pointer-events-auto mb-2.5 max-h-60 overflow-y-auto rounded-3xl bg-white/85 p-2 shadow-[0_16px_44px_-12px_rgba(9,9,11,0.18)] ring-1 ring-zinc-900/[0.08] backdrop-blur-2xl">
                <div className="flex items-center justify-between px-3 py-1.5">
                  <span className="text-[11px] font-semibold text-zinc-400">Bot Commands</span>
                  <button
                    type="button"
                    onClick={() => setCmdMenuOpen(false)}
                    className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                    aria-label="Close commands"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="space-y-0.5">
                  {filteredCommands.map((item, idx) => (
                    <button
                      key={item.cmd}
                      type="button"
                      onClick={() => handleSelectSlashCmd(item.cmd)}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                        idx === cmdHighlightIdx
                          ? 'bg-zinc-950 text-white'
                          : 'text-zinc-700 hover:bg-zinc-100/90'
                      }`}
                    >
                      <span className="font-mono font-semibold">{item.cmd}</span>
                      <span
                        className={`truncate text-[11px] ${
                          idx === cmdHighlightIdx ? 'text-zinc-300' : 'text-zinc-500'
                        }`}
                      >
                        {item.desc}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Zero-Scrollbar Floating Glass Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void executeBotInput(input);
              }}
              className="pointer-events-auto flex items-end gap-1.5 rounded-3xl bg-white/75 p-1.5 shadow-[0_12px_36px_-10px_rgba(9,9,11,0.14)] ring-1 ring-zinc-900/[0.08] backdrop-blur-2xl transition-all focus-within:bg-white/92 focus-within:ring-zinc-900/20"
            >
              <button
                type="button"
                onClick={() => setCmdMenuOpen((v) => !v)}
                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl transition-colors ${
                  isSlashVisible
                    ? 'bg-zinc-950 text-white'
                    : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950'
                }`}
                title="Bot commands (/)"
                aria-label="Open bot commands"
              >
                <Terminal className="h-4 w-4" />
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (isSlashVisible && filteredCommands.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setCmdHighlightIdx((i) => (i + 1) % filteredCommands.length);
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setCmdHighlightIdx((i) => (i - 1 + filteredCommands.length) % filteredCommands.length);
                      return;
                    }
                    if (e.key === 'Escape') {
                      setCmdMenuOpen(false);
                      return;
                    }
                    if (e.key === 'Enter' && !e.shiftKey && input.trim().startsWith('/')) {
                      const exact = filteredCommands[cmdHighlightIdx];
                      if (exact && input.trim() !== exact.cmd && !input.includes(' ')) {
                        e.preventDefault();
                        handleSelectSlashCmd(exact.cmd);
                        return;
                      }
                    }
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void executeBotInput(input);
                  }
                }}
                placeholder={MODE_META[mode].placeholder}
                className="no-scrollbar max-h-36 min-h-[42px] flex-1 resize-none overflow-y-auto bg-transparent px-2 py-2.5 text-[14.5px] leading-relaxed text-zinc-950 placeholder:text-zinc-400 focus:outline-none"
              />

              <button
                type="button"
                onClick={toggleVoiceInput}
                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl transition-colors ${
                  listening
                    ? 'bg-red-600 text-white'
                    : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950'
                }`}
                title={listening ? 'Stop dictation' : 'Voice dictation'}
                aria-label={listening ? 'Stop dictation' : 'Voice dictation'}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>

              {busy ? (
                <button
                  type="button"
                  onClick={stopGeneration}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-zinc-950 text-white transition-colors hover:bg-zinc-800"
                  aria-label="Stop response"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-zinc-950 text-white transition-colors hover:bg-blue-600 disabled:cursor-not-allowed disabled:bg-zinc-200/80 disabled:text-zinc-400"
                  aria-label="Send to bot"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              )}
            </form>
          </div>
        </div>
      </div>

      {/* Desktop Right-Hand Bot Studio Panel */}
      <aside className="hidden w-80 shrink-0 bg-zinc-100/70 xl:block">
        {renderControlSidebar()}
      </aside>

      {/* Mobile/Tablet Slide-Over Settings Drawer */}
      {studioOpenMobile && (
        <div className="fixed inset-0 z-40 flex justify-end xl:hidden">
          <div
            className="fixed inset-0 bg-zinc-950/35 backdrop-blur-xs"
            onClick={() => setStudioOpenMobile(false)}
          />
          <aside className="relative z-10 flex w-80 max-w-[85vw] flex-col bg-zinc-50 shadow-2xl">
            <div className="flex items-center justify-between px-5 pt-4 pb-2">
              <span className="text-sm font-bold text-zinc-950">Bot Controls</span>
              <button
                type="button"
                onClick={() => setStudioOpenMobile(false)}
                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70"
                aria-label="Close controls"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1">{renderControlSidebar()}</div>
          </aside>
        </div>
      )}
    </div>
  );
}
