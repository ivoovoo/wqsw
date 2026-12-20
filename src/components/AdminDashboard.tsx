import React, { useCallback, useEffect, useState } from 'react';
import { Download, Lock, LogOut, RefreshCw, Search } from 'lucide-react';
import type { DashboardStats, RequestLog, UserRecord } from '../types';

const CHANNEL_LABELS: Record<string, string> = {
  web: 'Веб-чат',
  telegram: 'Telegram',
  api: 'REST API',
};

const TYPE_LABELS: Record<string, string> = {
  chat: 'Чат',
  image: 'Фото',
  music: 'Музыка',
  video: 'Видео',
};

export function AdminDashboard() {
  const [authStatus, setAuthStatus] = useState<{
    configured: boolean;
    source: 'env' | 'claimed' | 'unclaimed';
  } | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [history, setHistory] = useState<RequestLog[]>([]);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [selectedLog, setSelectedLog] = useState<RequestLog | null>(null);

  const [activeTab, setActiveTab] = useState<'history' | 'users'>('history');
  const [channelFilter, setChannelFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loadingData, setLoadingData] = useState(false);

  useEffect(() => {
    fetch('/api/admin/status')
      .then((r) => r.json())
      .then((data) => setAuthStatus(data))
      .catch(() => setAuthStatus({ configured: false, source: 'unclaimed' }));
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!token) return;
    setLoadingData(true);
    try {
      const qs = new URLSearchParams({
        channel: channelFilter,
        type: typeFilter,
        search,
      });
      const res = await fetch(`/api/admin/dashboard?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        setToken(null);
        setAuthError('Сессия истекла. Войдите снова.');
        return;
      }
      const data = (await res.json()) as {
        stats: DashboardStats;
        history: RequestLog[];
        users: UserRecord[];
      };
      setStats(data.stats);
      setHistory(data.history || []);
      setUsers(data.users || []);
    } finally {
      setLoadingData(false);
    }
  }, [token, channelFilter, typeFilter, search]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcode.trim() || authLoading) return;
    setAuthLoading(true);
    setAuthError(null);

    const endpoint = authStatus?.source === 'unclaimed' ? '/api/admin/setup' : '/api/admin/login';
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        throw new Error(data.error || 'Не удалось выполнить вход.');
      }
      setToken(data.token);
      setPasscode('');
      setAuthStatus({ configured: true, source: authStatus?.source === 'env' ? 'env' : 'claimed' });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Ошибка авторизации.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleExportCsv = async () => {
    if (!token) return;
    const res = await fetch('/api/admin/export', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'wqsw-history.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!token) {
    const isSetup = authStatus?.source === 'unclaimed';
    return (
      <div className="mx-auto max-w-md px-6 py-20">
        <div className="rounded-xl border border-slate-200 bg-white p-7">
          <div className="flex items-center gap-2.5 text-slate-900">
            <Lock className="h-5 w-5 text-slate-700" />
            <h1 className="text-lg font-semibold">
              {isSetup ? 'Первичная настройка админки' : 'Вход в админ-панель'}
            </h1>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {isSetup
              ? 'Задайте пароль администратора (минимум 6 символов). Он сохранится в зашифрованном виде на сервере. В продакшене пароль можно переопределить через переменную ADMIN_PASSCODE.'
              : 'Введите пароль администратора для доступа к статистике пользователей и истории запросов.'}
          </p>

          <form onSubmit={handleAuthSubmit} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Пароль администратора</label>
              <input
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder={isSetup ? 'Придумайте надёжный пароль' : 'Введите пароль'}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            {authError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authLoading || !passcode.trim()}
              className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:bg-slate-300"
            >
              {authLoading ? 'Проверка...' : isSetup ? 'Установить пароль и войти' : 'Войти'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Админ-панель</h1>
          <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
            <span>
              Хранилище: {stats?.storageMode === 'postgresql' ? 'PostgreSQL' : 'Локальный серверный журнал'}
            </span>
            <span aria-hidden="true">·</span>
            <span>Статистика пользователей и история всех каналов</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadDashboard}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            <span>Обновить</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Экспорт CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setToken(null)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Выйти</span>
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Всего пользователей</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats?.totalUsers ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Активных сегодня</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats?.activeToday ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Всего запросов</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats?.totalRequests ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Средний отклик</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats?.avgLatencyMs ? `${stats.avgLatencyMs} мс` : '—'}
          </div>
        </div>
      </div>

      {/* Distribution Strip */}
      {stats && (
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="text-xs font-semibold text-slate-700">Запросы по каналам</div>
            <div className="mt-3 flex items-center gap-6 text-sm">
              <div>
                <span className="text-slate-500">Веб-чат:</span>{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">{stats.byChannel.web}</span>
              </div>
              <div>
                <span className="text-slate-500">Telegram:</span>{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">{stats.byChannel.telegram}</span>
              </div>
              <div>
                <span className="text-slate-500">REST API:</span>{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">{stats.byChannel.api}</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="text-xs font-semibold text-slate-700">Запросы по типам</div>
            <div className="mt-3 flex flex-wrap items-center gap-6 text-sm">
              <div>
                <span className="text-slate-500">Чат:</span>{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">{stats.byType.chat}</span>
              </div>
              <div>
                <span className="text-slate-500">Фото:</span>{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">{stats.byType.image}</span>
              </div>
              <div>
                <span className="text-slate-500">Музыка:</span>{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">{stats.byType.music}</span>
              </div>
              <div>
                <span className="text-slate-500">Видео:</span>{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">{stats.byType.video}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Filter & View Switcher */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'history' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            История запросов ({history.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'users' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Пользователи ({users.length})
          </button>
        </div>

        {activeTab === 'history' && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск по тексту или имени..."
                className="rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-8 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">Все каналы</option>
              <option value="web">Веб-чат</option>
              <option value="telegram">Telegram</option>
              <option value="api">REST API</option>
            </select>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">Все типы</option>
              <option value="chat">Чат</option>
              <option value="image">Фото</option>
              <option value="music">Музыка</option>
              <option value="video">Видео</option>
            </select>
          </div>
        )}
      </div>

      {/* Data Table */}
      <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {activeTab === 'history' ? (
          history.length === 0 ? (
            <div className="px-6 py-14 text-center text-sm text-slate-500">
              Запросов пока нет. Отправьте сообщение в чате, медиа-студии или симуляторе Telegram-бота — оно сразу появится здесь.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Время</th>
                    <th className="px-4 py-3 font-medium">Пользователь</th>
                    <th className="px-4 py-3 font-medium">Канал</th>
                    <th className="px-4 py-3 font-medium">Тип</th>
                    <th className="px-4 py-3 font-medium">Запрос</th>
                    <th className="px-4 py-3 text-right font-medium">Задержка</th>
                    <th className="px-4 py-3 text-right font-medium">Статус</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => setSelectedLog(row)}
                      className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                        selectedLog?.id === row.id ? 'bg-blue-50/50' : ''
                      }`}
                    >
                      <td className="px-4 py-3 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                        {new Date(row.createdAt).toLocaleString('ru-RU', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">{row.username}</td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {CHANNEL_LABELS[row.channel] || row.channel}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {TYPE_LABELS[row.type] || row.type}
                      </td>
                      <td className="max-w-sm truncate px-4 py-3 text-slate-700">{row.prompt}</td>
                      <td className="px-4 py-3 text-right font-mono text-slate-600 whitespace-nowrap tabular-nums">
                        {row.latencyMs} мс
                      </td>
                      <td className="px-4 py-3 text-right font-medium whitespace-nowrap">
                        <span className={row.status === 'ok' ? 'text-emerald-700' : 'text-red-700'}>
                          {row.status === 'ok' ? 'Выполнен' : 'Ошибка'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : users.length === 0 ? (
          <div className="px-6 py-14 text-center text-sm text-slate-500">
            Пользователи появятся автоматически после первого обращения к боту, чату или API.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Имя / Логин</th>
                  <th className="px-4 py-3 font-medium">ID</th>
                  <th className="px-4 py-3 font-medium">Канал</th>
                  <th className="px-4 py-3 text-right font-medium">Запросов</th>
                  <th className="px-4 py-3 text-right font-medium">Последняя активность</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">{u.username}</td>
                    <td className="px-4 py-3 font-mono text-slate-500">{u.id}</td>
                    <td className="px-4 py-3 text-slate-600">{CHANNEL_LABELS[u.channel] || u.channel}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {u.requestCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-500 tabular-nums">
                      {new Date(u.lastActive).toLocaleString('ru-RU')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Selected Request Detail Drawer */}
      {selectedLog && activeTab === 'history' && (
        <div className="mt-5 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="text-xs text-slate-500">
              <span className="font-semibold text-slate-900">{selectedLog.username}</span>
              <span className="mx-2">·</span>
              <span>{CHANNEL_LABELS[selectedLog.channel]}</span>
              <span className="mx-2">·</span>
              <span>{TYPE_LABELS[selectedLog.type]}</span>
              <span className="mx-2">·</span>
              <span className="font-mono tabular-nums">{selectedLog.latencyMs} мс</span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedLog(null)}
              className="text-xs font-medium text-slate-500 hover:text-slate-900"
            >
              Закрыть
            </button>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <div className="text-xs font-semibold text-slate-700">Запрос пользователя</div>
              <div className="mt-1.5 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">
                {selectedLog.prompt}
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-700">Ответ системы</div>
              <div className="mt-1.5 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">
                {selectedLog.responsePreview}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
