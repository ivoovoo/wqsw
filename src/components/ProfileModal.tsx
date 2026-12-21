import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Check,
  LogOut,
  RotateCcw,
  Sliders,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type {
  ChatDepth,
  EditableUserProfile,
  PreferredLanguage,
  ProfileAccent,
  ResponseStyle,
} from '../types';

interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
  threadCount: number;
}

const ACCENTS: Array<{ id: ProfileAccent; label: string; swatch: string; ring: string; bg: string }> = [
  { id: 'zinc', label: 'Obsidian', swatch: 'bg-zinc-900', ring: 'ring-zinc-900', bg: 'bg-zinc-950' },
  { id: 'blue', label: 'Cobalt', swatch: 'bg-blue-600', ring: 'ring-blue-600', bg: 'bg-blue-600' },
  { id: 'emerald', label: 'Emerald', swatch: 'bg-emerald-600', ring: 'ring-emerald-600', bg: 'bg-emerald-600' },
  { id: 'violet', label: 'Violet', swatch: 'bg-violet-600', ring: 'ring-violet-600', bg: 'bg-violet-600' },
  { id: 'amber', label: 'Amber', swatch: 'bg-amber-500', ring: 'ring-amber-500', bg: 'bg-amber-600' },
];

const MODEL_OPTIONS: Array<{ id: ChatDepth; label: string; desc: string }> = [
  { id: 'pro', label: 'WQSW Pro', desc: 'Deep structured reasoning' },
  { id: 'fast', label: 'WQSW Fast', desc: 'Instant concise answers' },
  { id: 'code', label: 'WQSW Code', desc: 'Architecture & clean code' },
  { id: 'creative', label: 'WQSW Creative', desc: 'Editorial & brand writing' },
];

const STYLE_OPTIONS: Array<{ id: ResponseStyle; label: string }> = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'concise', label: 'Concise' },
  { id: 'detailed', label: 'Detailed' },
  { id: 'technical', label: 'Technical' },
];

const LANG_OPTIONS: Array<{ id: PreferredLanguage; label: string }> = [
  { id: 'en', label: 'English' },
  { id: 'auto', label: 'Auto (match prompt)' },
  { id: 'ru', label: 'Russian' },
];

const QUICK_ROLES = [
  'Full-Stack Engineer',
  'Product Founder',
  'UI/UX Designer',
  'AI Researcher',
];

const INSTRUCTION_PRESETS: Array<{ label: string; text: string }> = [
  {
    label: 'Senior Engineer',
    text: 'Assume I am an experienced software engineer. Skip basic intros, prefer production-ready TypeScript/Python examples, call out edge cases, and explain architectural trade-offs directly.',
  },
  {
    label: 'Executive Briefs',
    text: 'Lead with the bottom-line recommendation in 2 sentences, followed by crisp bullet points, measurable impact, and clear next steps.',
  },
  {
    label: 'Startup Strategist',
    text: 'Think like a pragmatic YC partner: challenge weak assumptions, focus on distribution and speed to ship, and quantify decisions wherever possible.',
  },
];

export function getAccentClasses(accent?: ProfileAccent): { ring: string; bg: string } {
  const found = ACCENTS.find((a) => a.id === accent) || ACCENTS[0];
  return { ring: found.ring, bg: found.bg };
}

export function ProfileModal({ open, onClose, threadCount }: ProfileModalProps) {
  const { user, profile, saveUserProfile, signOutUser } = useAuth();
  const [tab, setTab] = useState<'identity' | 'ai'>('identity');
  const [draft, setDraft] = useState<EditableUserProfile>({
    displayName: '',
    bio: '',
    customInstructions: '',
    defaultModel: 'pro',
    responseStyle: 'balanced',
    preferredLanguage: 'en',
    accentColor: 'zinc',
  });
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !profile) return;
    setDraft({
      displayName: profile.displayName || user?.displayName || 'WQSW User',
      bio: profile.bio || '',
      customInstructions: profile.customInstructions || '',
      defaultModel: profile.defaultModel || 'pro',
      responseStyle: profile.responseStyle || 'balanced',
      preferredLanguage: profile.preferredLanguage || 'en',
      accentColor: profile.accentColor || 'zinc',
    });
    setSavedNotice(false);
    setError(null);
  }, [open, profile, user]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !user) return null;

  const activeAccent = getAccentClasses(draft.accentColor);
  const memberSince = profile?.createdAt
    ? new Date(profile.createdAt).toLocaleDateString('en-US', {
        month: 'short',
        year: 'numeric',
      })
    : 'Today';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const trimmedName = draft.displayName.trim();
    if (!trimmedName) {
      setError('Display name cannot be empty.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveUserProfile({ ...draft, displayName: trimmedName });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetAi = () => {
    setDraft((prev) => ({
      ...prev,
      customInstructions: '',
      defaultModel: 'pro',
      responseStyle: 'balanced',
      preferredLanguage: 'en',
    }));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-zinc-950/35 backdrop-blur-sm"
        onClick={onClose}
      />

      <form
        onSubmit={handleSave}
        className="wqsw-reveal relative z-10 flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white/95 shadow-[0_24px_64px_-16px_rgba(9,9,11,0.28)] ring-1 ring-zinc-900/[0.08] backdrop-blur-2xl"
      >
        {/* Modal Header */}
        <div className="flex shrink-0 items-center justify-between gap-4 px-6 pt-5 pb-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={draft.displayName}
                referrerPolicy="no-referrer"
                className={`h-11 w-11 shrink-0 rounded-2xl object-cover ring-2 ring-offset-2 ${activeAccent.ring}`}
              />
            ) : (
              <div
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-bold text-white ${activeAccent.bg}`}
              >
                {(draft.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate text-base font-bold tracking-tight text-zinc-950">
                  {draft.displayName || 'Your Profile'}
                </h2>
                {user.emailVerified && (
                  <BadgeCheck className="h-4 w-4 shrink-0 text-blue-600" />
                )}
              </div>
              <div className="truncate text-xs text-zinc-500">{user.email}</div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-900 shrink-0"
            aria-label="Close profile"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Segmented Tab Switcher */}
        <div className="px-6 pb-3">
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-zinc-100/90 p-1">
            <button
              type="button"
              onClick={() => setTab('identity')}
              className={`inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === 'identity'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <UserIcon className="h-3.5 w-3.5" />
              <span>Profile & Identity</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('ai')}
              className={`inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === 'ai'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              <span>AI Personalization</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-3 space-y-5">
          {tab === 'identity' ? (
            <>
              {/* Account Stats Strip (real values, tabular numerals) */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-2xl bg-zinc-50/90 px-3.5 py-3">
                  <div className="text-[11px] text-zinc-500">Total Requests</div>
                  <div className="mt-1 font-mono text-base font-bold text-zinc-950 tabular-nums">
                    {profile?.requestCount ?? 0}
                  </div>
                </div>
                <div className="rounded-2xl bg-zinc-50/90 px-3.5 py-3">
                  <div className="text-[11px] text-zinc-500">Saved Chats</div>
                  <div className="mt-1 font-mono text-base font-bold text-zinc-950 tabular-nums">
                    {threadCount}
                  </div>
                </div>
                <div className="rounded-2xl bg-zinc-50/90 px-3.5 py-3">
                  <div className="text-[11px] text-zinc-500">Member Since</div>
                  <div className="mt-1 font-mono text-sm font-bold text-zinc-950 tabular-nums">
                    {memberSince}
                  </div>
                </div>
              </div>

              {/* Display Name */}
              <div>
                <label className="block text-xs font-semibold text-zinc-700">
                  Display Name
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={draft.displayName}
                  onChange={(e) => setDraft((p) => ({ ...p, displayName: e.target.value }))}
                  placeholder="How should WQSW address you?"
                  className="mt-1.5 w-full rounded-2xl bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-950 ring-1 ring-zinc-900/[0.08] transition-all placeholder:text-zinc-400 focus:bg-white focus:ring-zinc-900/25 focus:outline-none"
                />
              </div>

              {/* Role / Bio */}
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-zinc-700">
                    Role & Bio
                  </label>
                  <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                    {draft.bio.length}/240
                  </span>
                </div>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={draft.bio}
                  onChange={(e) => setDraft((p) => ({ ...p, bio: e.target.value }))}
                  placeholder="e.g., Founder building AI infrastructure and developer tools"
                  className="no-scrollbar mt-1.5 w-full resize-none rounded-2xl bg-zinc-50 px-3.5 py-2.5 text-sm leading-relaxed text-zinc-950 ring-1 ring-zinc-900/[0.08] transition-all placeholder:text-zinc-400 focus:bg-white focus:ring-zinc-900/25 focus:outline-none"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {QUICK_ROLES.map((role) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, bio: role }))}
                      className="rounded-xl bg-zinc-100/90 px-2.5 py-1 text-[11px] font-medium text-zinc-600 transition-colors hover:bg-zinc-200/80 hover:text-zinc-950 whitespace-nowrap"
                    >
                      {role}
                    </button>
                  ))}
                </div>
              </div>

              {/* Profile Accent Color */}
              <div>
                <div className="text-xs font-semibold text-zinc-700">Profile Accent</div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {ACCENTS.map((acc) => {
                    const selected = draft.accentColor === acc.id;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, accentColor: acc.id }))}
                        className={`inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium transition-all ${
                          selected
                            ? 'bg-zinc-950 text-white'
                            : 'bg-zinc-100/80 text-zinc-700 hover:bg-zinc-200/70'
                        }`}
                      >
                        <span className={`h-2.5 w-2.5 rounded-full ${acc.swatch}`} />
                        <span>{acc.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Default Model */}
              <div>
                <div className="text-xs font-semibold text-zinc-700">Default Model</div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {MODEL_OPTIONS.map((m) => {
                    const active = draft.defaultModel === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, defaultModel: m.id }))}
                        className={`rounded-2xl p-3 text-left transition-all ${
                          active
                            ? 'bg-zinc-950 text-white'
                            : 'bg-zinc-50 text-zinc-800 hover:bg-zinc-100'
                        }`}
                      >
                        <div className="text-xs font-semibold">{m.label}</div>
                        <div
                          className={`mt-0.5 text-[11px] ${
                            active ? 'text-zinc-300' : 'text-zinc-500'
                          }`}
                        >
                          {m.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Response Style & Preferred Language */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <div className="text-xs font-semibold text-zinc-700">Response Style</div>
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    {STYLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, responseStyle: opt.id }))}
                        className={`rounded-xl px-2.5 py-2 text-xs font-medium transition-colors ${
                          draft.responseStyle === opt.id
                            ? 'bg-blue-600 text-white'
                            : 'bg-zinc-100/80 text-zinc-700 hover:bg-zinc-200/70'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-zinc-700">Response Language</div>
                  <div className="mt-2 space-y-1.5">
                    {LANG_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, preferredLanguage: opt.id }))}
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
                          draft.preferredLanguage === opt.id
                            ? 'bg-zinc-950 text-white'
                            : 'bg-zinc-100/80 text-zinc-700 hover:bg-zinc-200/70'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {draft.preferredLanguage === opt.id && <Check className="h-3.5 w-3.5" />}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Custom AI Instructions */}
              <div>
                <div className="flex items-center justify-between">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700">
                    <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                    <span>Custom Instructions</span>
                  </label>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                      {draft.customInstructions.length}/1500
                    </span>
                    <button
                      type="button"
                      onClick={handleResetAi}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-950"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Reset</span>
                    </button>
                  </div>
                </div>
                <textarea
                  rows={4}
                  maxLength={1500}
                  value={draft.customInstructions}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, customInstructions: e.target.value }))
                  }
                  placeholder="Tell WQSW how to tailor every response for you (tone, coding stack, level of detail)..."
                  className="no-scrollbar mt-1.5 w-full resize-none rounded-2xl bg-zinc-50 px-3.5 py-2.5 text-sm leading-relaxed text-zinc-950 ring-1 ring-zinc-900/[0.08] transition-all placeholder:text-zinc-400 focus:bg-white focus:ring-zinc-900/25 focus:outline-none"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {INSTRUCTION_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({ ...p, customInstructions: preset.text }))
                      }
                      className="rounded-xl bg-zinc-100/90 px-2.5 py-1 text-[11px] font-medium text-zinc-600 transition-colors hover:bg-zinc-200/80 hover:text-zinc-950 whitespace-nowrap"
                    >
                      + {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {error && (
            <div className="rounded-2xl bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex shrink-0 items-center justify-between gap-3 bg-zinc-50/80 px-6 py-4">
          <button
            type="button"
            onClick={() => {
              onClose();
              void signOutUser();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-zinc-500 transition-colors hover:bg-red-50 hover:text-red-700 whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-3.5 py-2 text-xs font-semibold text-zinc-600 transition-colors hover:bg-zinc-200/70 hover:text-zinc-950 whitespace-nowrap"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-600 disabled:opacity-60 whitespace-nowrap"
            >
              {savedNotice ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Saved</span>
                </>
              ) : (
                <span>{saving ? 'Saving...' : 'Save Changes'}</span>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
