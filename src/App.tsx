import React, { useEffect, useState } from 'react';
import {
  Bot,
  ChevronRight,
  Menu,
  MessageSquare,
  MessageSquareText,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { ChatWorkspace } from './components/ChatWorkspace';
import { MediaStudio } from './components/MediaStudio';
import { getAccentClasses, ProfileModal } from './components/ProfileModal';
import { TelegramSimulator } from './components/TelegramSimulator';
import { useAuth } from './contexts/AuthContext';
import {
  deleteCloudThread,
  loadCloudMessages,
  loadCloudThreads,
  persistChatTurnToCloud,
} from './services/cloudStore';
import type { ChatMessage, ChatThread } from './types';

type PublicSection = 'chat' | 'media' | 'telegram';

const PUBLIC_NAV_ITEMS: Array<{
  id: PublicSection;
  label: string;
  breadcrumb: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'chat', label: 'WQSW Chat', breadcrumb: 'Chat & Model Studio', icon: MessageSquareText },
  { id: 'media', label: 'Media Studio', breadcrumb: 'Photos, Music & Video', icon: Sparkles },
  { id: 'telegram', label: 'Telegram Bot', breadcrumb: 'Bot Workspace', icon: Bot },
];

function createEmptyThread(): ChatThread {
  return {
    id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: 'New conversation',
    updatedAt: new Date().toISOString(),
    messages: [],
  };
}

function isAdminLocation(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.pathname === '/admin' ||
    window.location.hash === '#admin' ||
    window.location.hash.startsWith('#/admin')
  );
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.22 7.22 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.62H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.99-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.09c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export default function App() {
  const { user, profile, authReady, signingIn, authError, signInWithGoogle } = useAuth();
  const [section, setSection] = useState<PublicSection>('chat');
  const [adminOpen, setAdminOpen] = useState<boolean>(() => isAdminLocation());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const [threads, setThreads] = useState<ChatThread[]>(() => [createEmptyThread()]);
  const [activeThreadId, setActiveThreadId] = useState<string>(() => threads[0].id);
  const [loadedThreadIds, setLoadedThreadIds] = useState<Record<string, boolean>>({});
  const [loadingThreads, setLoadingThreads] = useState(false);

  // Hidden Admin Panel triggers: /admin or #admin URL, or Ctrl+Shift+A (Cmd+Shift+A)
  useEffect(() => {
    const syncRoute = () => setAdminOpen(isAdminLocation());
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setAdminOpen((prev) => {
          const next = !prev;
          if (next) {
            window.history.replaceState(null, '', '#admin');
          } else if (window.location.hash === '#admin') {
            window.history.replaceState(
              null,
              '',
              window.location.pathname === '/admin' ? '/' : window.location.pathname
            );
          }
          return next;
        });
      }
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Load user's saved chat threads from Firestore on Google sign-in
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady) return;
    if (!uid) {
      const fresh = createEmptyThread();
      setThreads([fresh]);
      setActiveThreadId(fresh.id);
      setLoadedThreadIds({ [fresh.id]: true });
      return;
    }

    let cancelled = false;
    setLoadingThreads(true);
    loadCloudThreads(uid)
      .then(async (cloudThreads) => {
        if (cancelled) return;
        if (cloudThreads.length === 0) {
          const fresh = createEmptyThread();
          setThreads([fresh]);
          setActiveThreadId(fresh.id);
          setLoadedThreadIds({ [fresh.id]: true });
          return;
        }
        const firstId = cloudThreads[0].id;
        const firstMsgs = await loadCloudMessages(uid, firstId).catch(() => []);
        if (cancelled) return;
        const hydrated = cloudThreads.map((t, idx) =>
          idx === 0 ? { ...t, messages: firstMsgs } : t
        );
        setThreads(hydrated);
        setActiveThreadId(firstId);
        setLoadedThreadIds({ [firstId]: true });
      })
      .catch((err) => {
        console.error('Failed to load cloud threads:', err);
      })
      .finally(() => {
        if (!cancelled) setLoadingThreads(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, uid]);

  // Lazy-load messages from Firestore when clicking a saved thread
  const handleSelectThread = async (threadId: string) => {
    setActiveThreadId(threadId);
    setSection('chat');
    setAdminOpen(false);
    setMobileMenuOpen(false);

    if (uid && !loadedThreadIds[threadId]) {
      try {
        const msgs = await loadCloudMessages(uid, threadId);
        setThreads((prev) =>
          prev.map((t) => (t.id === threadId ? { ...t, messages: msgs } : t))
        );
        setLoadedThreadIds((prev) => ({ ...prev, [threadId]: true }));
      } catch (err) {
        console.error('Failed to load thread messages:', err);
      }
    }
  };

  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];
  const currentNav = PUBLIC_NAV_ITEMS.find((item) => item.id === section) || PUBLIC_NAV_ITEMS[0];

  const closeAdminView = () => {
    setAdminOpen(false);
    if (window.location.hash === '#admin' || window.location.pathname === '/admin') {
      window.history.replaceState(null, '', '/');
    }
  };

  const handleSelectSection = (id: PublicSection) => {
    setSection(id);
    if (adminOpen) closeAdminView();
    setMobileMenuOpen(false);
  };

  const handleNewThread = () => {
    const fresh = createEmptyThread();
    setThreads((prev) => [fresh, ...prev].slice(0, 25));
    setActiveThreadId(fresh.id);
    setLoadedThreadIds((prev) => ({ ...prev, [fresh.id]: true }));
    setSection('chat');
    if (adminOpen) closeAdminView();
    setMobileMenuOpen(false);
  };

  const handleDeleteThread = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (uid) {
      void deleteCloudThread(uid, id).catch(() => undefined);
    }
    setThreads((prev) => {
      const remaining = prev.filter((t) => t.id !== id);
      if (remaining.length === 0) {
        const fresh = createEmptyThread();
        setActiveThreadId(fresh.id);
        setLoadedThreadIds((m) => ({ ...m, [fresh.id]: true }));
        return [fresh];
      }
      if (id === activeThreadId) {
        setActiveThreadId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleChangeMessages = (updater: (prev: ChatMessage[]) => ChatMessage[]) => {
    setThreads((prev) =>
      prev.map((t) => {
        if (t.id !== activeThread.id) return t;
        const nextMessages = updater(t.messages);
        const firstUser = nextMessages.find((m) => m.role === 'user');
        const nextTitle = firstUser
          ? firstUser.text.slice(0, 38) + (firstUser.text.length > 38 ? '…' : '')
          : 'New conversation';
        return {
          ...t,
          title: nextTitle,
          updatedAt: new Date().toISOString(),
          messages: nextMessages,
        };
      })
    );
  };

  const handleTurnComplete = (
    userMsg: ChatMessage,
    assistantMsg: ChatMessage,
    totalCount: number
  ) => {
    if (!user) return;
    const titleSource =
      activeThread.messages.find((m) => m.role === 'user')?.text || userMsg.text;
    const nextTitle =
      titleSource.slice(0, 38) + (titleSource.length > 38 ? '…' : '');
    void persistChatTurnToCloud(
      user,
      { id: activeThread.id, title: nextTitle, messageCount: totalCount },
      [userMsg, assistantMsg]
    ).catch((err) => console.error('Cloud chat save error:', err));
  };

  // Hidden Admin Panel direct view
  if (adminOpen) {
    return (
      <div className="h-screen w-screen overflow-hidden bg-white text-zinc-950">
        <AdminDashboard onCloseAdmin={closeAdminView} />
      </div>
    );
  }

  // Auth readiness loading state
  if (!authReady) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-white">
        <div className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-zinc-950 font-mono text-sm font-bold text-white">
            W
          </div>
          <p className="mt-3 text-xs text-zinc-500">Connecting to WQSW...</p>
        </div>
      </div>
    );
  }

  // Google Registration & Sign-In Gate
  if (!user) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-zinc-50 px-6">
        <div className="w-full max-w-md rounded-3xl bg-white p-8 shadow-[0_16px_48px_-16px_rgba(9,9,11,0.12)] ring-1 ring-zinc-900/[0.06]">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-950 font-mono text-sm font-bold text-white">
              W
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-zinc-950">WQSW</h1>
              <p className="text-xs text-zinc-500">Intelligent Workspace</p>
            </div>
          </div>

          <h2 className="mt-7 text-2xl font-bold tracking-tight text-zinc-950 [text-wrap:balance]">
            Sign in with Google
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-zinc-600">
            Register and sign in with one click. Your conversations, custom AI instructions,
            and media generations sync securely across all your devices.
          </p>

          {authError && (
            <div className="mt-4 rounded-xl bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {authError}
            </div>
          )}

          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={signingIn}
            className="mt-6 flex w-full items-center justify-center gap-3 rounded-2xl bg-zinc-950 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-600 disabled:opacity-60"
          >
            <GoogleLogo />
            <span>{signingIn ? 'Signing in...' : 'Continue with Google'}</span>
          </button>

          <p className="mt-5 text-center text-xs text-zinc-400">
            Protected Google Authentication · WQSW Cloud Sync
          </p>
        </div>
      </div>
    );
  }

  const displayName = profile?.displayName || user.displayName || 'WQSW User';
  const accent = getAccentClasses(profile?.accentColor);

  const renderSidebarContent = () => (
    <>
      <div className="flex h-14 shrink-0 items-center justify-between px-5">
        <span className="text-base font-bold tracking-tight text-zinc-950 whitespace-nowrap">
          WQSW
        </span>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-200/60 lg:hidden"
          aria-label="Close menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="p-3">
        <button
          type="button"
          onClick={handleNewThread}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-950 px-3.5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-zinc-800 whitespace-nowrap"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>New Chat</span>
        </button>
      </div>

      {/* Public Navigation ONLY (Admin & API strictly hidden) */}
      <nav className="space-y-0.5 px-3">
        {PUBLIC_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = item.id === section;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectSection(item.id)}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-zinc-200/80 text-zinc-950'
                  : 'text-zinc-600 hover:bg-zinc-200/50 hover:text-zinc-950'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Cloud-Synced Chat Threads */}
      <div className="mt-5 flex min-h-0 flex-1 flex-col px-3">
        <div className="px-2 pb-2 text-xs font-medium text-zinc-400">
          {loadingThreads ? 'Loading chats...' : 'Chat History'}
        </div>
        <div className="flex-1 space-y-0.5 overflow-y-auto pb-3">
          {threads.map((t) => {
            const isActive = section === 'chat' && t.id === activeThread.id;
            return (
              <div
                key={t.id}
                onClick={() => void handleSelectThread(t.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    void handleSelectThread(t.id);
                  }
                }}
                className={`group flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                  isActive
                    ? 'bg-white font-medium text-zinc-950 shadow-xs'
                    : 'text-zinc-600 hover:bg-zinc-200/50 hover:text-zinc-950'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <MessageSquare className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  <span className="truncate">{t.title}</span>
                </div>
                <button
                  type="button"
                  onClick={(e) => handleDeleteThread(e, t.id)}
                  className="rounded p-1 text-zinc-400 opacity-0 transition-opacity hover:bg-zinc-200/70 hover:text-zinc-700 group-hover:opacity-100"
                  aria-label="Delete chat"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Clickable Profile & Personalization Card */}
      <div className="shrink-0 p-3">
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setProfileOpen(true);
          }}
          className="group flex w-full items-center justify-between gap-2 rounded-2xl bg-white/85 px-2.5 py-2 text-left shadow-xs ring-1 ring-zinc-900/[0.06] backdrop-blur-md transition-all hover:bg-white hover:ring-zinc-900/15"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={displayName}
                referrerPolicy="no-referrer"
                className={`h-8 w-8 shrink-0 rounded-full object-cover ring-2 ring-offset-1 ${accent.ring}`}
              />
            ) : (
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ${accent.bg}`}
              >
                {(displayName || user.email || 'U').slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-zinc-950">
                {displayName}
              </div>
              <div className="truncate text-[11px] text-zinc-500">
                {profile?.bio ? profile.bio : 'Edit profile & AI'}
              </div>
            </div>
          </div>
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform group-hover:translate-x-0.5 group-hover:text-zinc-700" />
        </button>
      </div>
    </>
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-white text-zinc-950">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col bg-zinc-50/85 lg:flex">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-zinc-950/40 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-72 flex-col bg-zinc-50 shadow-2xl">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Locked Full-Height Main Shell */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Bar (Strict 3-zone SaaS Contract, lineless frosted glass) */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-8 bg-white/75 px-5 backdrop-blur-xl">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-100 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 truncate text-sm">
              <span className="font-semibold text-zinc-400 whitespace-nowrap">WQSW</span>
              <span className="text-zinc-300">/</span>
              <span className="truncate font-semibold text-zinc-950">{currentNav.breadcrumb}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => handleSelectSection(section === 'media' ? 'chat' : 'media')}
              className="rounded-xl bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0"
            >
              {section === 'media' ? 'Open Chat' : 'Media Studio'}
            </button>
          </div>
        </header>

        {/* Active Workspace View */}
        <main className="min-h-0 flex-1 overflow-hidden bg-white">
          {section === 'chat' && (
            <ChatWorkspace
              messages={activeThread.messages}
              onChangeMessages={handleChangeMessages}
              onTurnComplete={handleTurnComplete}
              onNewThread={handleNewThread}
            />
          )}
          {section === 'media' && <MediaStudio />}
          {section === 'telegram' && <TelegramSimulator />}
        </main>
      </div>

      {/* Editable Profile & AI Personalization Modal */}
      <ProfileModal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        threadCount={threads.filter((t) => t.messages.length > 0).length}
      />
    </div>
  );
}
