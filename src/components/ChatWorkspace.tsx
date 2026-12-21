import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  RefreshCw,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { recordCloudRequest } from '../services/cloudStore';
import type { ChatDepth, ChatMessage } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ChatWorkspaceProps {
  messages: ChatMessage[];
  onChangeMessages: (updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  onTurnComplete?: (userMsg: ChatMessage, assistantMsg: ChatMessage, totalCount: number) => void;
  onNewThread: () => void;
}

const MODEL_MODES: Array<{ id: ChatDepth; label: string; hint: string }> = [
  { id: 'pro', label: 'WQSW Pro', hint: 'Deep & structured' },
  { id: 'fast', label: 'WQSW Fast', hint: 'Instant & concise' },
  { id: 'code', label: 'WQSW Code', hint: 'Code & architecture' },
  { id: 'creative', label: 'WQSW Creative', hint: 'Ideas & editorial' },
];

const TEST_SUITE: Array<{
  id: string;
  category: string;
  title: string;
  mode: ChatDepth;
  prompt: string;
}> = [
  {
    id: 'showcase',
    category: 'Visual Breakdown',
    title: 'Full Formatting Showcase',
    mode: 'pro',
    prompt:
      'Write a flagship breakdown of "Modern AI Product Architecture": crisp summary, comparison table of 3 stacks, 5-step launch plan, readiness checklist, a compact HTML metric card snippet (```html) for live preview, and a final > [!TIP] callout.',
  },
  {
    id: 'identity',
    category: 'Identity Check',
    title: 'Who are you & what model?',
    mode: 'pro',
    prompt:
      'Who are you, what language model powers you, and who built you? Answer in detail.',
  },
  {
    id: 'table',
    category: 'Tables & Benchmarks',
    title: 'Database Comparison',
    mode: 'pro',
    prompt:
      'Compare PostgreSQL, Redis, and ClickHouse in a clean Markdown table across 6 criteria with concrete numeric benchmarks, plus practical guidance on when to pick each.',
  },
  {
    id: 'code',
    category: 'Engineering',
    title: 'Async Python FastAPI Service',
    mode: 'code',
    prompt:
      'Write a clean, minimal async FastAPI service with an in-memory rate limiter and a production-ready Dockerfile.',
  },
  {
    id: 'logic',
    category: 'Logic & Reasoning',
    title: 'The Three Switches Puzzle',
    mode: 'pro',
    prompt:
      'There are three light bulbs inside a closed room and three switches outside. You may enter the room only once. How can you determine with certainty which switch controls each bulb? Explain step by step.',
  },
  {
    id: 'creative',
    category: 'Creative Writing',
    title: 'WQSW Brand Manifesto',
    mode: 'creative',
    prompt:
      'Write a sharp, concise, inspiring product manifesto for the WQSW platform centered on privacy, speed, and clarity.',
  },
];

const QUICK_FOLLOWUPS: Array<{ label: string; prompt: string; mode?: ChatDepth }> = [
  {
    label: 'Go deeper',
    prompt: 'Expand the key points from your previous answer with concrete examples and numbers.',
  },
  {
    label: 'Make a table',
    prompt: 'Distill the key takeaways from your previous answer into a compact Markdown table.',
  },
  {
    label: 'Show code',
    prompt: 'Provide a clean, runnable code example illustrating the previous answer.',
    mode: 'code',
  },
  {
    label: 'Summarize',
    prompt: 'Condense the previous answer into 5 crisp bullets and one bottom-line takeaway.',
    mode: 'fast',
  },
];

function extractFocusPhrase(prompt: string): string {
  const cleaned = prompt
    .replace(/```[\s\S]*?```/g, '')
    .replace(/[«»"'\n\r]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.length > 36 ? `${cleaned.slice(0, 36)}…` : cleaned;
}

function buildUniqueThinkingSteps(prompt: string, mode: ChatDepth): string[] {
  const lower = prompt.toLowerCase().trim();
  const focus = extractFocusPhrase(prompt);
  const quoted = focus ? ` "${focus}"` : '';

  // 1. Casual greeting / small talk
  if (
    lower.length <= 28 &&
    /^(hi|hey|hello|sup|how are you|what's up|yo|good morning|good evening|привет|как ты|как дела)/.test(
      lower
    )
  ) {
    return [
      `Reading the conversational context of${quoted}`,
      'Choosing a natural, direct tone without boilerplate',
      'Composing a concise, friendly reply',
    ];
  }

  // 2. Identity / model question
  if (/(who are you|what model|who built you|кто ты|какая.*модел)/.test(lower)) {
    return [
      'Reviewing the question about WQSW capabilities and role',
      'Highlighting core strengths across code, analysis, writing, and media',
      'Framing a clear, grounded answer',
    ];
  }

  // 3. Code / architecture / technical
  if (
    mode === 'code' ||
    /(code|python|fastapi|docker|react|typescript|sql|api|function|script|bug|error|algorithm|regex|nginx|код|ошибк)/.test(
      lower
    )
  ) {
    return [
      `Decomposing the technical requirements for${quoted}`,
      'Selecting clean architecture, types, and edge-case handling',
      'Drafting reproducible, minimal working code',
      'Double-checking syntax, security, and run commands',
    ];
  }

  // 4. Comparison / table
  if (/(compare|table|difference|vs|better|trade-?off|pros and cons|сравни|таблиц)/.test(lower)) {
    return [
      `Identifying the core evaluation criteria for${quoted}`,
      'Weighing strengths, trade-offs, and numeric benchmarks',
      'Structuring a scannable comparison matrix',
      'Synthesizing a practical selection recommendation',
    ];
  }

  // 5. Logic / math / puzzle
  if (/(puzzle|logic|switch|bulb|prove|calculate|probability|equation|how many|задач|логик)/.test(lower)) {
    return [
      `Mapping every constraint and boundary condition in${quoted}`,
      'Eliminating dead-end branches and testing the key insight',
      'Building a clean step-by-step proof',
      'Verifying the final conclusion for consistency',
    ];
  }

  // 6. Creative / copywriting
  if (
    mode === 'creative' ||
    /(manifesto|slogan|copy|post|story|ideas|write|poem|script|brand|манифест|текст)/.test(lower)
  ) {
    return [
      `Finding a distinct angle for${quoted}`,
      'Selecting crisp imagery and cutting clichés',
      'Shaping cadence, contrast, and a memorable closing line',
    ];
  }

  // 7. Fast mode
  if (mode === 'fast') {
    return [
      `Pinpointing the core of${quoted}`,
      'Compressing the answer into exact facts and next steps',
    ];
  }

  // 8. General deep analysis
  return [
    `Analyzing intent and key context behind${quoted}`,
    'Gathering high-signal facts, trade-offs, and examples',
    'Organizing a clear structure without filler',
    'Verifying accuracy and distilling the main takeaway',
  ];
}

function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).length;
}

function stripMarkdownForSpeech(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' Code snippet. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_~|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function ChatWorkspace({
  messages,
  onChangeMessages,
  onTurnComplete,
  onNewThread,
}: ChatWorkspaceProps) {
  const { user, profile } = useAuth();
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<ChatDepth>(() => profile?.defaultModel || 'pro');
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [stepsByMsg, setStepsByMsg] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [expandedThoughts, setExpandedThoughts] = useState<Record<string, boolean>>({});
  const [showScrollBtn, setShowScrollBtn] = useState(false);

  // Sync default model whenever user updates their saved profile preference
  useEffect(() => {
    if (profile?.defaultModel) {
      setMode(profile.defaultModel);
    }
  }, [profile?.defaultModel]);

  // Rotating 2-card showcase on empty screen (3 pairs total)
  const [pairIndex, setPairIndex] = useState(0);
  const [cardsHovered, setCardsHovered] = useState(false);
  const totalPairs = Math.ceil(TEST_SUITE.length / 2);

  const abortRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pinnedToBottomRef = useRef(true);
  const streamStartRef = useRef<number>(0);

  const isStreaming = streamingId !== null;
  const activeStreamingMsg = streamingId ? messages.find((m) => m.id === streamingId) : null;
  const isWaitingFirstToken = Boolean(isStreaming && activeStreamingMsg && !activeStreamingMsg.text);

  // Auto-rotate the 2 starter cards cleanly when empty and not hovered
  useEffect(() => {
    if (messages.length > 0 || cardsHovered) return;
    const timer = window.setInterval(() => {
      setPairIndex((prev) => (prev + 1) % totalPairs);
    }, 5200);
    return () => window.clearInterval(timer);
  }, [messages.length, cardsHovered, totalPairs]);

  // Live elapsed timer during generation
  useEffect(() => {
    if (!isStreaming) return;
    streamStartRef.current = Date.now();
    setElapsedMs(0);
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - streamStartRef.current);
    }, 100);
    return () => window.clearInterval(id);
  }, [isStreaming]);

  // Progress sequentially through unique thinking steps (NEVER loops back to 0)
  useEffect(() => {
    if (!isWaitingFirstToken || !streamingId) return;
    const list = stepsByMsg[streamingId] || [];
    if (list.length <= 1) return;
    setActiveStepIdx(0);
    const timer = window.setInterval(() => {
      setActiveStepIdx((prev) => {
        if (prev >= list.length - 1) return prev;
        return prev + 1;
      });
    }, 880);
    return () => window.clearInterval(timer);
  }, [isWaitingFirstToken, streamingId, stepsByMsg]);

  // Cancel speech synthesis on unmount
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Smart auto-scroll respecting manual scroll-up
  useEffect(() => {
    if (pinnedToBottomRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
    }
  }, [messages, isStreaming]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = '0px';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 44), 160);
    el.style.height = `${nextHeight}px`;
  }, [input]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isNearBottom = distanceFromBottom < 96;
    pinnedToBottomRef.current = isNearBottom;
    setShowScrollBtn(!isNearBottom && messages.length > 0);
  };

  const scrollToBottom = () => {
    pinnedToBottomRef.current = true;
    setShowScrollBtn(false);
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreamingId(null);
  };

  const handleToggleSpeech = (id: string, text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingId === id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const clean = stripMarkdownForSpeech(text);
    if (!clean) return;
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = /[а-яА-ЯёЁ]/.test(clean) ? 'ru-RU' : 'en-US';
    utter.rate = 1.03;
    utter.onend = () => setSpeakingId(null);
    utter.onerror = () => setSpeakingId(null);
    setSpeakingId(id);
    window.speechSynthesis.speak(utter);
  };

  const toggleThought = (id: string) => {
    setExpandedThoughts((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const runPrompt = async (promptText: string, overrideMode?: ChatDepth, baseMessages?: ChatMessage[]) => {
    const content = promptText.trim();
    if (!content || isStreaming) return;

    const activeMode = overrideMode ?? mode;
    if (overrideMode) setMode(overrideMode);
    const activeLabel = MODEL_MODES.find((m) => m.id === activeMode)?.label || 'WQSW Pro';
    const historySource = baseMessages ?? messages;

    const nowTime = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: content,
      createdAt: nowTime,
    };
    const assistantId = `a_${Date.now() + 1}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      thought: '',
      modelLabel: activeLabel,
      createdAt: nowTime,
    };

    const uniqueSteps = buildUniqueThinkingSteps(content, activeMode);
    setStepsByMsg((prev) => ({ ...prev, [assistantId]: uniqueSteps }));
    setActiveStepIdx(0);

    pinnedToBottomRef.current = true;
    setShowScrollBtn(false);
    onChangeMessages(() => [...historySource, userMsg, assistantPlaceholder]);
    setInput('');
    setError(null);
    setStreamingId(assistantId);

    const controller = new AbortController();
    abortRef.current = controller;

    let finalText = '';
    let finalThought = '';
    let finalLatencyMs = 0;
    let finalTtftMs: number | undefined;
    let finalThinkingMs: number | undefined;
    const startedAt = Date.now();
    const resolvedName =
      profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'WQSW User';

    try {
      const res = await fetch('/api/v1/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          message: content,
          history: historySource.slice(-8).map((m) => ({ role: m.role, text: m.text })),
          depth: activeMode,
          channel: 'web',
          userId: user?.uid || 'web_guest',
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
        throw new Error(errData.error || `Server error (HTTP ${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const events = sseBuffer.split('\n\n');
        sseBuffer = events.pop() ?? '';

        for (const rawEvent of events) {
          const line = rawEvent
            .split('\n')
            .find((l) => l.startsWith('data: '));
          if (!line) continue;
          const payload = JSON.parse(line.slice(6)) as {
            delta?: string;
            thought?: string;
            done?: boolean;
            latencyMs?: number;
            ttftMs?: number;
            thinkingMs?: number;
            error?: string;
          };

          if (payload.error) {
            throw new Error(payload.error);
          }

          if (payload.thought) {
            finalThought += payload.thought;
            onChangeMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, thought: (m.thought || '') + payload.thought } : m
              )
            );
          }

          if (payload.delta) {
            finalText += payload.delta;
            onChangeMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + payload.delta } : m))
            );
          }

          if (payload.done) {
            finalLatencyMs = payload.latencyMs ?? Date.now() - startedAt;
            finalTtftMs = payload.ttftMs;
            finalThinkingMs = payload.thinkingMs;
            onChangeMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      latencyMs: payload.latencyMs,
                      ttftMs: payload.ttftMs,
                      thinkingMs: payload.thinkingMs,
                    }
                  : m
              )
            );
          }
        }
      }

      if (finalText.trim()) {
        const completedAssistant: ChatMessage = {
          id: assistantId,
          role: 'assistant',
          text: finalText,
          thought: finalThought || undefined,
          modelLabel: activeLabel,
          latencyMs: finalLatencyMs || Date.now() - startedAt,
          ttftMs: finalTtftMs,
          thinkingMs: finalThinkingMs,
          createdAt: nowTime,
        };
        onTurnComplete?.(userMsg, completedAssistant, historySource.length + 2);
        void recordCloudRequest(user, {
          channel: 'web',
          type: 'chat',
          prompt: content,
          responsePreview: finalText,
          latencyMs: finalLatencyMs || Date.now() - startedAt,
          status: 'ok',
          displayNameOverride: resolvedName,
        }).catch((e) => console.error('Cloud request log failed:', e));
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const msg = err instanceof Error ? err.message : 'Connection error.';
        setError(msg);
        onChangeMessages((prev) =>
          prev.filter((m) => !(m.id === assistantId && !m.text.trim()))
        );
        void recordCloudRequest(user, {
          channel: 'web',
          type: 'chat',
          prompt: content,
          responsePreview: msg,
          latencyMs: Date.now() - startedAt,
          status: 'error',
          displayNameOverride: resolvedName,
        }).catch(() => undefined);
      }
    } finally {
      abortRef.current = null;
      setStreamingId(null);
    }
  };

  const handleRegenerate = () => {
    if (isStreaming || messages.length < 2) return;
    let lastUserIdx = -1;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'user') {
        lastUserIdx = i;
        break;
      }
    }
    if (lastUserIdx < 0) return;
    const promptToRetry = messages[lastUserIdx].text;
    const prior = messages.slice(0, lastUserIdx);
    runPrompt(promptToRetry, mode, prior);
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => undefined);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleDownloadMd = (text: string) => {
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wqsw-reply-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const currentModeObj = MODEL_MODES.find((m) => m.id === mode) || MODEL_MODES[0];
  const visiblePair = TEST_SUITE.slice(pairIndex * 2, pairIndex * 2 + 2);
  const firstName = (profile?.displayName || user?.displayName || '').split(' ')[0];

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-white">
      {/* Soft Glass Top Toolbar (no hard divider line) */}
      <div className="z-10 flex shrink-0 items-center justify-between gap-4 bg-white/80 px-6 py-3 backdrop-blur-xl">
        <div className="flex items-center gap-1 rounded-xl bg-zinc-100/90 p-1 overflow-x-auto">
          {MODEL_MODES.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setMode(opt.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === opt.id
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="hidden items-center gap-3 text-xs text-zinc-500 sm:flex">
          <span className="whitespace-nowrap">{currentModeObj.hint}</span>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onNewThread}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-200/80 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>New Chat</span>
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Messages Canvas */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 pt-4 pb-32 sm:px-6"
      >
        <div className="mx-auto max-w-3xl">
          {messages.length === 0 ? (
            <div className="flex min-h-[calc(100vh-260px)] flex-col justify-center py-6">
              <div className="text-center">
                <h1 className="text-3xl font-bold tracking-tight text-zinc-950 [text-wrap:balance] sm:text-4xl">
                  {firstName ? `How can I help, ${firstName}?` : 'How can I help today?'}
                </h1>
                <p className="mx-auto mt-2.5 max-w-lg text-sm leading-relaxed text-zinc-500">
                  Real-time streaming answers with transparent reasoning, syntax-highlighted code, tables, and cloud sync.
                </p>
              </div>

              {/* Exactly 2 rotating starter cards — fits cleanly without scrolling */}
              <div
                onMouseEnter={() => setCardsHovered(true)}
                onMouseLeave={() => setCardsHovered(false)}
                className="mt-9"
              >
                <div
                  key={pairIndex}
                  className="wqsw-reveal grid grid-cols-1 gap-3 sm:grid-cols-2"
                >
                  {visiblePair.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => runPrompt(item.prompt, item.mode)}
                      className="group flex flex-col justify-between rounded-2xl bg-zinc-50/90 p-5 text-left transition-all duration-200 hover:bg-zinc-100/90"
                    >
                      <div>
                        <div className="text-xs font-medium text-zinc-400">
                          {item.category} · {MODEL_MODES.find((m) => m.id === item.mode)?.label}
                        </div>
                        <div className="mt-1.5 text-[15px] font-semibold text-zinc-950 group-hover:text-blue-700">
                          {item.title}
                        </div>
                        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-zinc-500">
                          {item.prompt}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>

                {/* Minimal pair switcher dots */}
                <div className="mt-4 flex items-center justify-center gap-2">
                  {Array.from({ length: totalPairs }).map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setPairIndex(idx)}
                      aria-label={`Show starter prompts ${idx + 1}`}
                      className={`h-1.5 rounded-full transition-all duration-200 ${
                        idx === pairIndex
                          ? 'w-6 bg-zinc-900'
                          : 'w-1.5 bg-zinc-300 hover:bg-zinc-400'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-9 pb-6">
              {messages.map((msg, idx) => {
                const isLastAssistant =
                  msg.role === 'assistant' && idx === messages.length - 1;
                const isMsgStreaming = streamingId === msg.id;
                const words = countWords(msg.text);
                const liveSeconds = Math.max(elapsedMs / 1000, 0.1);
                const liveWps = isMsgStreaming && words > 0 ? Math.round(words / liveSeconds) : 0;
                const hasThought = Boolean(msg.thought?.trim());
                const msgSteps = stepsByMsg[msg.id] || [];
                const isThinkingPhase = isMsgStreaming && !msg.text;
                const showReasoningCard = isThinkingPhase || hasThought || msgSteps.length > 0;
                const isThoughtOpen =
                  expandedThoughts[msg.id] ?? isThinkingPhase;
                const visibleSteps = isThinkingPhase
                  ? msgSteps.slice(0, activeStepIdx + 1)
                  : msgSteps;

                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="wqsw-reveal flex justify-end">
                      <div className="max-w-[84%] rounded-3xl bg-zinc-950 px-5 py-3.5 text-[15px] leading-relaxed text-white">
                        <div className="whitespace-pre-wrap">{msg.text}</div>
                      </div>
                    </div>
                  );
                }

                return (
                  <article key={msg.id} className="wqsw-reveal group">
                    {/* Assistant Identity & Live Metrics Row */}
                    <div className="mb-3 flex items-center gap-3">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-zinc-950 font-mono text-[11px] font-bold tracking-tight text-white">
                        W
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500">
                        <span className="font-semibold text-zinc-950">
                          {msg.modelLabel || 'WQSW Pro'}
                        </span>
                        <span aria-hidden="true">·</span>
                        {isMsgStreaming ? (
                          <span className="font-mono text-blue-700 tabular-nums">
                            {isThinkingPhase
                              ? `Thinking · ${liveSeconds.toFixed(1)}s`
                              : `Streaming · ${liveSeconds.toFixed(1)}s${
                                  words > 0 ? ` · ${words} w · ${liveWps} w/s` : ''
                                }`}
                          </span>
                        ) : (
                          <>
                            <span className="font-mono tabular-nums">{msg.createdAt}</span>
                            {typeof msg.ttftMs === 'number' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  TTFT {(msg.ttftMs / 1000).toFixed(2)}s
                                </span>
                              </>
                            )}
                            {typeof msg.latencyMs === 'number' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {(msg.latencyMs / 1000).toFixed(1)}s · {words} words
                                </span>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Indented Rich Answer Body */}
                    <div className="pl-0 sm:pl-10">
                      {/* Progressive Non-Looping Unique Thinking Card */}
                      {showReasoningCard && (
                        <div className="mb-3.5 overflow-hidden rounded-2xl bg-zinc-50/90 backdrop-blur-sm">
                          <button
                            type="button"
                            onClick={() => toggleThought(msg.id)}
                            className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-xs transition-colors hover:text-zinc-950"
                          >
                            <span className="inline-flex items-center gap-2 font-medium text-zinc-700">
                              <Brain className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                              <span>
                                {isThinkingPhase
                                  ? `${msgSteps[Math.min(activeStepIdx, Math.max(msgSteps.length - 1, 0))] || 'Analyzing request'} · ${liveSeconds.toFixed(1)}s`
                                  : `Reasoning${
                                      typeof msg.thinkingMs === 'number'
                                        ? ` · ${(msg.thinkingMs / 1000).toFixed(1)}s`
                                        : ''
                                    }`}
                              </span>
                            </span>
                            {isThoughtOpen ? (
                              <ChevronDown className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                            )}
                          </button>

                          {isThoughtOpen && (
                            <div className="px-4 pb-3 pt-0.5 space-y-1.5">
                              {visibleSteps.map((stepText, sIdx) => {
                                const isCurrent = isThinkingPhase && sIdx === activeStepIdx;
                                const isDoneStep = !isThinkingPhase || sIdx < activeStepIdx;
                                return (
                                  <div
                                    key={sIdx}
                                    className={`wqsw-reveal flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs transition-all duration-150 ${
                                      isCurrent
                                        ? 'bg-white font-medium text-zinc-950 shadow-2xs'
                                        : 'text-zinc-500'
                                    }`}
                                  >
                                    <span
                                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-semibold tabular-nums ${
                                        isCurrent
                                          ? 'bg-blue-600 text-white'
                                          : 'bg-zinc-200/70 text-zinc-600'
                                      }`}
                                    >
                                      {isDoneStep && !isCurrent ? (
                                        <Check className="h-3 w-3" />
                                      ) : (
                                        sIdx + 1
                                      )}
                                    </span>
                                    <span className="flex-1 leading-snug">{stepText}</span>
                                    {isCurrent && (
                                      <span className="font-mono text-[11px] text-blue-600 whitespace-nowrap shrink-0">
                                        {sIdx === msgSteps.length - 1 ? 'finalizing' : 'working'}
                                      </span>
                                    )}
                                  </div>
                                );
                              })}

                              {hasThought && (
                                <div className="mt-2 max-h-44 overflow-y-auto rounded-xl bg-white/90 px-3 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-zinc-600">
                                  {msg.thought}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Answer Content or Smooth Shimmer Skeleton */}
                      <div className="text-zinc-800">
                        {msg.text ? (
                          <MarkdownRenderer content={msg.text} streaming={isMsgStreaming} />
                        ) : (
                          <div className="space-y-3 py-2">
                            <div className="wqsw-shimmer h-3.5 w-11/12 rounded-md bg-zinc-100" />
                            <div className="wqsw-shimmer h-3.5 w-full rounded-md bg-zinc-100" />
                            <div className="wqsw-shimmer h-3.5 w-3/4 rounded-md bg-zinc-100" />
                          </div>
                        )}
                      </div>

                      {/* Finished Answer Action Toolbar */}
                      {!isMsgStreaming && msg.text && (
                        <div className="mt-3.5 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
                          <button
                            type="button"
                            onClick={() => handleCopy(msg.id, msg.text)}
                            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-zinc-100 hover:text-zinc-950 whitespace-nowrap shrink-0"
                          >
                            {copiedId === msg.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleSpeech(msg.id, msg.text)}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                              speakingId === msg.id
                                ? 'bg-blue-50 text-blue-700'
                                : 'hover:bg-zinc-100 hover:text-zinc-950'
                            }`}
                          >
                            {speakingId === msg.id ? (
                              <VolumeX className="h-3.5 w-3.5" />
                            ) : (
                              <Volume2 className="h-3.5 w-3.5" />
                            )}
                            <span>{speakingId === msg.id ? 'Stop Audio' : 'Listen'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDownloadMd(msg.text)}
                            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-zinc-100 hover:text-zinc-950 whitespace-nowrap shrink-0"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Save .md</span>
                          </button>

                          {isLastAssistant && (
                            <button
                              type="button"
                              onClick={handleRegenerate}
                              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-zinc-100 hover:text-zinc-950 whitespace-nowrap shrink-0"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              <span>Regenerate</span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* 1-Click Follow-Up Refinements */}
                      {isLastAssistant && !isMsgStreaming && msg.text && (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {QUICK_FOLLOWUPS.map((f) => (
                            <button
                              key={f.label}
                              type="button"
                              onClick={() => runPrompt(f.prompt, f.mode)}
                              className="rounded-xl bg-zinc-100/80 px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-200/80 hover:text-zinc-950 whitespace-nowrap shrink-0"
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}

              {error && (
                <div className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700">
                  {error}
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </div>

      {/* Floating Scroll-to-Bottom Button */}
      {showScrollBtn && (
        <div className="pointer-events-none absolute right-0 bottom-24 left-0 z-20 flex justify-center">
          <button
            type="button"
            onClick={scrollToBottom}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-white/85 px-3.5 py-1.5 text-xs font-medium text-zinc-700 shadow-md ring-1 ring-zinc-900/10 backdrop-blur-xl transition-colors hover:bg-white hover:text-zinc-950 whitespace-nowrap shrink-0"
          >
            <ArrowDown className="h-3.5 w-3.5" />
            <span>Jump to latest</span>
          </button>
        </div>
      )}

      {/* Floating Blurred Glass Bottom Composer (zero scrollbar, no divider lines) */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-white via-white/80 to-transparent px-4 pt-8 pb-5 sm:px-6">
        <div className="mx-auto max-w-3xl">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runPrompt(input);
            }}
            className="pointer-events-auto flex items-end gap-2 rounded-3xl bg-white/75 p-2 shadow-[0_12px_36px_-10px_rgba(9,9,11,0.14)] ring-1 ring-zinc-900/[0.08] backdrop-blur-2xl transition-all focus-within:bg-white/90 focus-within:ring-zinc-900/20"
          >
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  runPrompt(input);
                }
              }}
              placeholder="Ask WQSW anything..."
              className="no-scrollbar max-h-40 min-h-[44px] flex-1 resize-none overflow-y-auto bg-transparent px-3.5 py-2.5 text-[15px] leading-relaxed text-zinc-950 placeholder:text-zinc-400 focus:outline-none"
            />

            <div className="flex items-center gap-2 pb-0.5 pr-0.5 shrink-0">
              {isStreaming ? (
                <button
                  type="button"
                  onClick={stopGeneration}
                  className="inline-flex h-10 items-center gap-1.5 rounded-2xl bg-zinc-950 px-4 text-xs font-semibold text-white transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-zinc-950 text-white transition-colors hover:bg-blue-600 disabled:cursor-not-allowed disabled:bg-zinc-200/80 disabled:text-zinc-400 shrink-0"
                  aria-label="Send message"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
