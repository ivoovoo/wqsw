import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Code2,
  Download,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { loadAdminCloudOverview } from '../services/cloudStore';
import type { DashboardStats, RequestLog, UserRecord } from '../types';
import { ApiExplorer } from './ApiExplorer';

interface AdminDashboardProps {
  onCloseAdmin?: () => void;
}

const CHANNEL_LABELS: Record<string, string> = {
  web: 'Web Chat',
  telegram: 'Telegram',
  api: 'REST API',
};

const TYPE_LABELS: Record<string, string> = {
  chat: 'Chat',
  image: 'Photo',
  music: 'Music',
  video: 'Video',
};

function mergeUsers(serverUsers: UserRecord[], cloudUsers: UserRecord[]): UserRecord[] {
  const map = new Map<string, UserRecord>();
  for (const u of serverUsers) {
    map.set(u.id, { ...u });
  }
  for (const cu of cloudUsers) {
    const existing = map.get(cu.id);
    if (!existing) {
      map.set(cu.id, { ...cu });
    } else {
      map.set(cu.id, {
        ...existing,
        username: cu.username || existing.username,
        email: cu.email || existing.email,
        photoURL: cu.photoURL || existing.photoURL,
        requestCount: Math.max(existing.requestCount, cu.requestCount),
        lastActive:
          cu.lastActive > existing.lastActive ? cu.lastActive : existing.lastActive,
        firstSeen:
          cu.firstSeen < existing.firstSeen ? cu.firstSeen : existing.firstSeen,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.lastActive.localeCompare(a.lastActive));
}

function mergeRequests(serverReqs: RequestLog[], cloudReqs: RequestLog[]): RequestLog[] {
  const map = new Map<string, RequestLog>();
  const sigSet = new Set<string>();
  for (const r of serverReqs) {
    map.set(r.id, r);
    sigSet.add(`${r.userId}|${r.type}|${r.prompt.slice(0, 60)}|${r.createdAt.slice(0, 16)}`);
  }
  for (const cr of cloudReqs) {
    const sig = `${cr.userId}|${cr.type}|${cr.prompt.slice(0, 60)}|${cr.createdAt.slice(0, 16)}`;
    if (!map.has(cr.id) && !sigSet.has(sig)) {
      map.set(cr.id, cr);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function AdminDashboard({ onCloseAdmin }: AdminDashboardProps) {
  const { isCloudAdmin } = useAuth();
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
  const [cloudSynced, setCloudSynced] = useState(false);
  const [selectedLog, setSelectedLog] = useState<RequestLog | null>(null);

  const [activeTab, setActiveTab] = useState<'history' | 'users' | 'api'>('history');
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
        setAuthError('Session expired. Please sign in again.');
        return;
      }
      const data = (await res.json()) as {
        stats: DashboardStats;
        history: RequestLog[];
        users: UserRecord[];
      };

      let mergedUsers = data.users || [];
      let mergedHistory = data.history || [];

      if (isCloudAdmin) {
        try {
          const cloud = await loadAdminCloudOverview();
          setCloudSynced(true);
          mergedUsers = mergeUsers(mergedUsers, cloud.users);

          const filteredCloudReqs = cloud.requests.filter((r) => {
            if (channelFilter !== 'all' && r.channel !== channelFilter) return false;
            if (typeFilter !== 'all' && r.type !== typeFilter) return false;
            if (search.trim()) {
              const q = search.trim().toLowerCase();
              const hay = `${r.username} ${r.email || ''} ${r.prompt} ${r.responsePreview}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          });
          mergedHistory = mergeRequests(mergedHistory, filteredCloudReqs);
        } catch (err) {
          console.error('Cloud admin sync error:', err);
          setCloudSynced(false);
        }
      }

      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const todayIso = startOfToday.toISOString();
      const computedStats: DashboardStats = {
        ...data.stats,
        totalUsers: Math.max(data.stats.totalUsers, mergedUsers.length),
        activeToday: Math.max(
          data.stats.activeToday,
          mergedUsers.filter((u) => u.lastActive >= todayIso).length
        ),
        totalRequests: Math.max(data.stats.totalRequests, mergedHistory.length),
      };

      setStats(computedStats);
      setHistory(mergedHistory);
      setUsers(mergedUsers);
    } finally {
      setLoadingData(false);
    }
  }, [token, channelFilter, typeFilter, search, isCloudAdmin]);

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
        throw new Error(data.error || 'Authentication failed.');
      }
      setToken(data.token);
      setPasscode('');
      setAuthStatus({ configured: true, source: authStatus?.source === 'env' ? 'env' : 'claimed' });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in.');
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
      <div className="flex h-full items-center justify-center overflow-y-auto bg-zinc-50 px-6 py-12">
        <div className="w-full max-w-md rounded-3xl bg-white p-7 shadow-xs ring-1 ring-zinc-900/[0.06]">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-zinc-950">
              <Lock className="h-5 w-5 text-zinc-700" />
              <h1 className="text-lg font-semibold">
                {isSetup ? 'Admin Setup' : 'Admin Sign In'}
              </h1>
            </div>
            {onCloseAdmin && (
              <button
                type="button"
                onClick={onCloseAdmin}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-950"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>
            )}
          </div>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">
            {isSetup
              ? 'Create an admin passcode (minimum 6 characters). Signing in unlocks user directory, request logs, and the REST API console.'
              : 'Enter your admin passcode to access users, request history, and the REST API console.'}
          </p>

          <form onSubmit={handleAuthSubmit} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-zinc-700">
                Admin Passcode
              </label>
              <input
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder={isSetup ? 'Create a strong passcode' : 'Enter passcode'}
                className="mt-1.5 w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
              />
            </div>

            {authError && (
              <div className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authLoading || !passcode.trim()}
              className="w-full rounded-xl bg-zinc-950 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-600 disabled:bg-zinc-200 disabled:text-zinc-400"
            >
              {authLoading ? 'Verifying...' : isSetup ? 'Set Passcode & Enter' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {/* Persistent Admin Subheader with Protected REST API Tab */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-4 bg-white/80 px-6 py-3 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          {onCloseAdmin && (
            <button
              type="button"
              onClick={onCloseAdmin}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-200/80 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Workspace</span>
            </button>
          )}
          <div className="flex items-center gap-1 rounded-xl bg-zinc-100 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'history'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>Requests ({history.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'users'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Users ({users.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('api')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'api'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>REST API</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {activeTab !== 'api' && (
            <>
              <button
                type="button"
                onClick={loadDashboard}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-200/80 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-200/80 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export CSV</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setToken(null)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-200/80 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Lock</span>
          </button>
        </div>
      </div>

      {activeTab === 'api' ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <ApiExplorer />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-6 py-7">
          <div className="mx-auto max-w-6xl">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-zinc-950">WQSW Admin</h1>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                  <span>
                    Server: {stats?.storageMode === 'postgresql' ? 'PostgreSQL' : 'Server Log Store'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Cloud Firestore: {cloudSynced ? 'Synced' : 'Server logs only'}
                  </span>
                </div>
              </div>
            </div>

            {/* KPI Row */}
            <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div className="rounded-2xl bg-zinc-50/90 p-5">
                <div className="text-xs font-medium text-zinc-500">Total Users</div>
                <div className="mt-2 font-mono text-2xl font-semibold text-zinc-950 tabular-nums">
                  {stats?.totalUsers ?? 0}
                </div>
              </div>
              <div className="rounded-2xl bg-zinc-50/90 p-5">
                <div className="text-xs font-medium text-zinc-500">Active Today</div>
                <div className="mt-2 font-mono text-2xl font-semibold text-zinc-950 tabular-nums">
                  {stats?.activeToday ?? 0}
                </div>
              </div>
              <div className="rounded-2xl bg-zinc-50/90 p-5">
                <div className="text-xs font-medium text-zinc-500">Total Requests</div>
                <div className="mt-2 font-mono text-2xl font-semibold text-zinc-950 tabular-nums">
                  {stats?.totalRequests ?? 0}
                </div>
              </div>
              <div className="rounded-2xl bg-zinc-50/90 p-5">
                <div className="text-xs font-medium text-zinc-500">Avg Latency</div>
                <div className="mt-2 font-mono text-2xl font-semibold text-zinc-950 tabular-nums">
                  {stats?.avgLatencyMs ? `${stats.avgLatencyMs} ms` : '—'}
                </div>
              </div>
            </div>

            {/* Distribution Strip */}
            {stats && (
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-2xl bg-zinc-50/90 p-5">
                  <div className="text-xs font-semibold text-zinc-700">Requests by Channel</div>
                  <div className="mt-3 flex flex-wrap items-center gap-6 text-sm">
                    <div>
                      <span className="text-zinc-500">Web Chat:</span>{' '}
                      <span className="font-mono font-semibold text-zinc-950 tabular-nums">
                        {stats.byChannel.web}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-500">Telegram:</span>{' '}
                      <span className="font-mono font-semibold text-zinc-950 tabular-nums">
                        {stats.byChannel.telegram}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-500">REST API:</span>{' '}
                      <span className="font-mono font-semibold text-zinc-950 tabular-nums">
                        {stats.byChannel.api}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl bg-zinc-50/90 p-5">
                  <div className="text-xs font-semibold text-zinc-700">Requests by Type</div>
                  <div className="mt-3 flex flex-wrap items-center gap-6 text-sm">
                    <div>
                      <span className="text-zinc-500">Chat:</span>{' '}
                      <span className="font-mono font-semibold text-zinc-950 tabular-nums">
                        {stats.byType.chat}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-500">Photo:</span>{' '}
                      <span className="font-mono font-semibold text-zinc-950 tabular-nums">
                        {stats.byType.image}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-500">Music:</span>{' '}
                      <span className="font-mono font-semibold text-zinc-950 tabular-nums">
                        {stats.byType.music}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-500">Video:</span>{' '}
                      <span className="font-mono font-semibold text-zinc-950 tabular-nums">
                        {stats.byType.video}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Filters for History */}
            {activeTab === 'history' && (
              <div className="mt-6 flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-zinc-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search prompt, user, or email..."
                    className="rounded-xl bg-zinc-50 py-2 pr-3 pl-8 text-xs text-zinc-950 ring-1 ring-zinc-900/[0.08] focus:bg-white focus:ring-zinc-900/25 focus:outline-none"
                  />
                </div>
                <select
                  value={channelFilter}
                  onChange={(e) => setChannelFilter(e.target.value)}
                  className="rounded-xl bg-zinc-50 px-3 py-2 text-xs text-zinc-700 ring-1 ring-zinc-900/[0.08] focus:outline-none"
                >
                  <option value="all">All channels</option>
                  <option value="web">Web Chat</option>
                  <option value="telegram">Telegram</option>
                  <option value="api">REST API</option>
                </select>
                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  className="rounded-xl bg-zinc-50 px-3 py-2 text-xs text-zinc-700 ring-1 ring-zinc-900/[0.08] focus:outline-none"
                >
                  <option value="all">All types</option>
                  <option value="chat">Chat</option>
                  <option value="image">Photo</option>
                  <option value="music">Music</option>
                  <option value="video">Video</option>
                </select>
              </div>
            )}

            {/* Data Table */}
            <div className="mt-4 overflow-hidden rounded-2xl border border-zinc-200/80 bg-white">
              {activeTab === 'history' ? (
                history.length === 0 ? (
                  <div className="px-6 py-14 text-center text-sm text-zinc-500">
                    No requests recorded yet. Activity from Chat, Media Studio, Telegram Bot, and REST API appears here automatically.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-500">
                        <tr>
                          <th className="px-4 py-3 font-medium">Time</th>
                          <th className="px-4 py-3 font-medium">User</th>
                          <th className="px-4 py-3 font-medium">Channel</th>
                          <th className="px-4 py-3 font-medium">Type</th>
                          <th className="px-4 py-3 font-medium">Prompt</th>
                          <th className="px-4 py-3 text-right font-medium">Latency</th>
                          <th className="px-4 py-3 text-right font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {history.map((row) => (
                          <tr
                            key={row.id}
                            onClick={() => setSelectedLog(row)}
                            className={`cursor-pointer transition-colors hover:bg-zinc-50 ${
                              selectedLog?.id === row.id ? 'bg-blue-50/50' : ''
                            }`}
                          >
                            <td className="px-4 py-3 font-mono text-zinc-500 whitespace-nowrap tabular-nums">
                              {new Date(row.createdAt).toLocaleString('en-US', {
                                month: 'short',
                                day: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <div className="font-medium text-zinc-950">{row.username}</div>
                              {row.email && (
                                <div className="text-[11px] text-zinc-400">{row.email}</div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-zinc-600 whitespace-nowrap">
                              {CHANNEL_LABELS[row.channel] || row.channel}
                            </td>
                            <td className="px-4 py-3 text-zinc-600 whitespace-nowrap">
                              {TYPE_LABELS[row.type] || row.type}
                            </td>
                            <td className="max-w-sm truncate px-4 py-3 text-zinc-700">{row.prompt}</td>
                            <td className="px-4 py-3 text-right font-mono text-zinc-600 whitespace-nowrap tabular-nums">
                              {row.latencyMs} ms
                            </td>
                            <td className="px-4 py-3 text-right font-medium whitespace-nowrap">
                              <span className={row.status === 'ok' ? 'text-emerald-700' : 'text-red-700'}>
                                {row.status === 'ok' ? 'Completed' : 'Error'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : users.length === 0 ? (
                <div className="px-6 py-14 text-center text-sm text-zinc-500">
                  Registered Google accounts and Telegram participants will appear here automatically.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-500">
                      <tr>
                        <th className="px-4 py-3 font-medium">User</th>
                        <th className="px-4 py-3 font-medium">Email / ID</th>
                        <th className="px-4 py-3 font-medium">Channel</th>
                        <th className="px-4 py-3 text-right font-medium">Requests</th>
                        <th className="px-4 py-3 text-right font-medium">Last Active</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {users.map((u) => (
                        <tr key={u.id} className="hover:bg-zinc-50">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              {u.photoURL ? (
                                <img
                                  src={u.photoURL}
                                  alt={u.username}
                                  referrerPolicy="no-referrer"
                                  className="h-7 w-7 rounded-full border border-zinc-200 object-cover"
                                />
                              ) : (
                                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-zinc-100 text-[11px] font-semibold text-zinc-700">
                                  {(u.username || 'U').slice(0, 1).toUpperCase()}
                                </div>
                              )}
                              <span className="font-medium text-zinc-950">{u.username}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="text-zinc-800">{u.email || '—'}</div>
                            <div className="font-mono text-[11px] text-zinc-400">{u.id}</div>
                          </td>
                          <td className="px-4 py-3 text-zinc-600">
                            {CHANNEL_LABELS[u.channel] || u.channel}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold text-zinc-950 tabular-nums">
                            {u.requestCount}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-zinc-500 tabular-nums">
                            {new Date(u.lastActive).toLocaleString('en-US')}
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
              <div className="mt-5 rounded-2xl bg-zinc-50/90 p-5">
                <div className="flex items-center justify-between pb-3">
                  <div className="text-xs text-zinc-500">
                    <span className="font-semibold text-zinc-950">{selectedLog.username}</span>
                    {selectedLog.email && (
                      <>
                        <span className="mx-2">·</span>
                        <span>{selectedLog.email}</span>
                      </>
                    )}
                    <span className="mx-2">·</span>
                    <span>{CHANNEL_LABELS[selectedLog.channel]}</span>
                    <span className="mx-2">·</span>
                    <span>{TYPE_LABELS[selectedLog.type]}</span>
                    <span className="mx-2">·</span>
                    <span className="font-mono tabular-nums">{selectedLog.latencyMs} ms</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedLog(null)}
                    className="text-xs font-medium text-zinc-500 hover:text-zinc-950"
                  >
                    Close
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <div className="text-xs font-semibold text-zinc-700">User Prompt</div>
                    <div className="mt-1.5 max-h-56 overflow-y-auto rounded-xl bg-white p-3 text-xs leading-relaxed text-zinc-800 whitespace-pre-wrap">
                      {selectedLog.prompt}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-zinc-700">Response Preview</div>
                    <div className="mt-1.5 max-h-56 overflow-y-auto rounded-xl bg-white p-3 text-xs leading-relaxed text-zinc-800 whitespace-pre-wrap">
                      {selectedLog.responsePreview}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
