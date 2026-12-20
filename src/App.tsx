import React, { useState } from 'react';
import {
  Bot,
  Code2,
  Menu,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { WorkspaceSection } from './types';
import { AdminDashboard } from './components/AdminDashboard';
import { ApiExplorer } from './components/ApiExplorer';
import { ChatWorkspace } from './components/ChatWorkspace';
import { MediaStudio } from './components/MediaStudio';
import { TelegramSimulator } from './components/TelegramSimulator';

const NAV_ITEMS: Array<{
  id: WorkspaceSection;
  label: string;
  breadcrumb: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'chat', label: 'Чат WQSW', breadcrumb: 'Интеллектуальный чат', icon: MessageSquareText },
  { id: 'media', label: 'Медиа-студия', breadcrumb: 'Фото, музыка и видео', icon: Sparkles },
  { id: 'telegram', label: 'Telegram-бот', breadcrumb: 'Меню и тест бота WQSW', icon: Bot },
  { id: 'admin', label: 'Админ-панель', breadcrumb: 'Статистика и история запросов', icon: ShieldCheck },
  { id: 'api', label: 'API', breadcrumb: 'REST API для веб-приложений', icon: Code2 },
];

export default function App() {
  const [section, setSection] = useState<WorkspaceSection>('chat');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const currentNav = NAV_ITEMS.find((item) => item.id === section) || NAV_ITEMS[0];

  const handleSelect = (id: WorkspaceSection) => {
    setSection(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-white text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-50/70 lg:flex">
        <div className="flex h-16 items-center border-b border-slate-200 px-6">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            WQSW
          </span>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.id === section;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 px-5 py-4 text-xs text-slate-500">
          WQSW · Локальный ИИ и медиа
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
              <span className="text-base font-bold tracking-tight text-slate-900">WQSW</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Закрыть меню"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 px-3 py-4">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = item.id === section;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar (Strict 3-zone SaaS Contract) */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-8 border-b border-slate-200 bg-white px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Открыть меню"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 truncate text-sm">
              <span className="font-medium text-slate-400 whitespace-nowrap">WQSW</span>
              <span className="text-slate-300">/</span>
              <span className="truncate font-semibold text-slate-900">{currentNav.breadcrumb}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => handleSelect(section === 'media' ? 'chat' : 'media')}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {section === 'media' ? 'Открыть чат' : 'Медиа-студия'}
            </button>
          </div>
        </header>

        {/* Active Workspace View */}
        <main className="flex-1 bg-white">
          {section === 'chat' && <ChatWorkspace />}
          {section === 'media' && <MediaStudio />}
          {section === 'telegram' && <TelegramSimulator />}
          {section === 'admin' && <AdminDashboard />}
          {section === 'api' && <ApiExplorer />}
        </main>
      </div>
    </div>
  );
}
