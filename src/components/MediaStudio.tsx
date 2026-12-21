import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Music,
  Play,
  Square,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { recordCloudRequest } from '../services/cloudStore';
import type {
  ImageSpecResult,
  MusicCompositionResult,
  VideoStoryboardResult,
} from '../types';
import { renderCompositionToWavBlob } from '../utils/audioSynth';

type MediaTab = 'image' | 'music' | 'video';

const QUICK_MEDIA_TESTS: Record<MediaTab, string[]> = {
  image: [
    'Nordic glass cabin in a pine forest at dawn, light morning mist, architectural photography',
    'Minimalist studio product shot of matte wireless headphones resting on dark basalt stone',
  ],
  music: [
    'Deep cinematic synthwave for a late-night drive with warm analog bass and airy pads',
    'Calm warm lo-fi track for deep focus and coding, soft Rhodes electric piano',
  ],
  video: [
    'Smooth drone flyover above an alpine mirror lake at sunset reflecting golden clouds',
    'Slow cinematic push-in on a rain-slicked Tokyo street at night with glowing storefront reflections',
  ],
};

export function MediaStudio() {
  const { user, profile } = useAuth();
  const [tab, setTab] = useState<MediaTab>('image');
  const [prompt, setPrompt] = useState('');
  const [imageStyle, setImageStyle] = useState('Photorealism');
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [musicGenre, setMusicGenre] = useState('Atmospheric Electronic');
  const [bpm, setBpm] = useState(112);
  const [durationSec, setDurationSec] = useState(6);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imageResult, setImageResult] = useState<ImageSpecResult | null>(null);
  const [musicResult, setMusicResult] = useState<MusicCompositionResult | null>(null);
  const [videoResult, setVideoResult] = useState<VideoStoryboardResult | null>(null);

  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = '0px';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 44), 128);
    el.style.height = `${nextHeight}px`;
  }, [prompt]);

  useEffect(() => {
    return () => {
      if (audioUrl && audioUrl.startsWith('blob:')) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => undefined);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const runGenerate = async (promptOverride?: string) => {
    const cleaned = (promptOverride ?? prompt).trim();
    if (!cleaned || loading) return;

    setLoading(true);
    setError(null);
    if (!promptOverride) setPrompt('');
    const started = Date.now();
    const resolvedName =
      profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'WQSW User';
    const userPayload = {
      channel: 'web',
      userId: user?.uid || 'web_guest',
      username: resolvedName,
      email: user?.email || undefined,
    };

    try {
      if (tab === 'image') {
        const res = await fetch('/api/v1/media/image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: cleaned,
            style: imageStyle,
            aspectRatio,
            ...userPayload,
          }),
        });
        const data = (await res.json()) as { result?: ImageSpecResult; latencyMs?: number; error?: string };
        if (!res.ok || !data.result) throw new Error(data.error || 'Image generation failed.');
        setImageResult(data.result);
        void recordCloudRequest(user, {
          channel: 'web',
          type: 'image',
          prompt: cleaned,
          responsePreview: `${data.result.title} — ${data.result.refinedPromptEn}`,
          latencyMs: data.latencyMs ?? Date.now() - started,
          status: 'ok',
          displayNameOverride: resolvedName,
        }).catch(() => undefined);
      } else if (tab === 'music') {
        const res = await fetch('/api/v1/media/music', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: cleaned,
            genre: musicGenre,
            bpm,
            ...userPayload,
          }),
        });
        const data = (await res.json()) as { result?: MusicCompositionResult; latencyMs?: number; error?: string };
        if (!res.ok || !data.result) throw new Error(data.error || 'Music generation failed.');
        setMusicResult(data.result);
        void recordCloudRequest(user, {
          channel: 'web',
          type: 'music',
          prompt: cleaned,
          responsePreview: `${data.result.title} (${data.result.genre}, ${data.result.bpm} BPM)`,
          latencyMs: data.latencyMs ?? Date.now() - started,
          status: 'ok',
          displayNameOverride: resolvedName,
        }).catch(() => undefined);

        if (audioUrl && audioUrl.startsWith('blob:')) {
          URL.revokeObjectURL(audioUrl);
        }
        if (data.result.audioUrl) {
          setAudioUrl(data.result.audioUrl);
        } else {
          const blob = renderCompositionToWavBlob(data.result);
          setAudioUrl(URL.createObjectURL(blob));
        }
        setIsPlaying(false);
      } else {
        const res = await fetch('/api/v1/media/video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: cleaned,
            durationSec,
            aspectRatio,
            ...userPayload,
          }),
        });
        const data = (await res.json()) as { result?: VideoStoryboardResult; latencyMs?: number; error?: string };
        if (!res.ok || !data.result) throw new Error(data.error || 'Video generation failed.');
        setVideoResult(data.result);
        void recordCloudRequest(user, {
          channel: 'web',
          type: 'video',
          prompt: cleaned,
          responsePreview: `${data.result.title} (${data.result.durationSec}s · ${data.result.resolution})`,
          latencyMs: data.latencyMs ?? Date.now() - started,
          status: 'ok',
          displayNameOverride: resolvedName,
        }).catch(() => undefined);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach server.';
      setError(msg);
      void recordCloudRequest(user, {
        channel: 'web',
        type: tab,
        prompt: cleaned,
        responsePreview: msg,
        latencyMs: Date.now() - started,
        status: 'error',
        displayNameOverride: resolvedName,
      }).catch(() => undefined);
    } finally {
      setLoading(false);
    }
  };

  const togglePlayback = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const placeholders: Record<MediaTab, string> = {
    image: 'Describe the photo, lighting, and visual style...',
    music: 'Describe the mood, instruments, and rhythm of the track...',
    video: 'Describe the video scene and camera motion...',
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-white">
      {/* Soft Glass Studio Mode Switcher */}
      <div className="z-10 flex shrink-0 flex-wrap items-center justify-between gap-4 bg-white/80 px-6 py-3 backdrop-blur-xl">
        <div className="flex items-center gap-1 rounded-xl bg-zinc-100/90 p-1">
          <button
            type="button"
            onClick={() => {
              setTab('image');
              setError(null);
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              tab === 'image' ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-600 hover:text-zinc-950'
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span>Photo</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('music');
              setError(null);
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              tab === 'music' ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-600 hover:text-zinc-950'
            }`}
          >
            <Music className="h-3.5 w-3.5" />
            <span>Music</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('video');
              setError(null);
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              tab === 'video' ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-600 hover:text-zinc-950'
            }`}
          >
            <Film className="h-3.5 w-3.5" />
            <span>Video</span>
          </button>
        </div>

        <span className="hidden text-xs text-zinc-500 sm:inline">
          WQSW Media Engine · Photos, WAV Audio &amp; Video
        </span>
      </div>

      {/* Scrollable Output Canvas */}
      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-36 sm:px-6">
        <div className="mx-auto max-w-4xl">
          {error && (
            <div className="mb-5 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}

          {loading && (
            <div className="mb-6 rounded-2xl bg-zinc-50 p-6">
              <div className="text-sm font-medium text-zinc-700">
                WQSW is generating your {tab === 'image' ? 'image' : tab === 'music' ? 'audio track' : 'video scene'}...
              </div>
              <div className="wqsw-shimmer mt-4 h-48 w-full rounded-xl bg-zinc-200/70" />
            </div>
          )}

          {tab === 'image' && (
            imageResult ? (
              <div className="space-y-6 rounded-2xl bg-zinc-50/70 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold text-zinc-950">{imageResult.title}</h2>
                  <span className="font-mono text-xs text-zinc-500 tabular-nums">
                    {imageResult.cameraSpecs.aspectRatio} · {imageResult.cameraSpecs.steps} steps · CFG{' '}
                    {imageResult.cameraSpecs.cfgScale}
                  </span>
                </div>

                <div className="overflow-hidden rounded-2xl bg-zinc-950">
                  <img
                    src={
                      imageResult.imageUrl ||
                      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(imageResult.svgPreview)}`
                    }
                    alt={imageResult.title}
                    referrerPolicy="no-referrer"
                    className="max-h-[420px] w-full object-cover"
                  />
                </div>

                <p className="text-sm leading-relaxed text-zinc-700">
                  {imageResult.compositionSummaryRu}
                </p>

                <div className="grid grid-cols-1 gap-4 pt-2 text-xs sm:grid-cols-2">
                  <div>
                    <span className="text-zinc-400">Optics:</span>{' '}
                    <span className="font-medium text-zinc-900">{imageResult.cameraSpecs.lens}</span>
                  </div>
                  <div>
                    <span className="text-zinc-400">Lighting:</span>{' '}
                    <span className="font-medium text-zinc-900">{imageResult.cameraSpecs.lighting}</span>
                  </div>
                </div>

                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-700">Render Prompt</span>
                    <button
                      type="button"
                      onClick={() => copyText('img-en', imageResult.refinedPromptEn)}
                      className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-700"
                    >
                      {copiedKey === 'img-en' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedKey === 'img-en' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <div className="rounded-xl bg-white p-3.5 font-mono text-xs leading-relaxed text-zinc-800">
                    {imageResult.refinedPromptEn}
                  </div>
                </div>
              </div>
            ) : (
              !loading && (
                <div className="pt-10 text-center">
                  <h2 className="text-2xl font-bold tracking-tight text-zinc-950">WQSW Photo Studio</h2>
                  <p className="mx-auto mt-2 max-w-lg text-sm text-zinc-500">
                    Describe your scene below or try one of the starter prompts.
                  </p>
                  <div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {QUICK_MEDIA_TESTS.image.map((sample, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => runGenerate(sample)}
                        className="rounded-2xl bg-zinc-50/90 p-5 text-left text-sm leading-relaxed text-zinc-700 transition-colors hover:bg-zinc-100"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                </div>
              )
            )
          )}

          {tab === 'music' && (
            musicResult ? (
              <div className="space-y-5 rounded-2xl bg-zinc-50/70 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-zinc-950">{musicResult.title}</h2>
                    <div className="mt-0.5 text-xs text-zinc-500">
                      {musicResult.genre} · <span className="font-mono tabular-nums">{musicResult.bpm} BPM</span> ·{' '}
                      {musicResult.musicalKey}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={togglePlayback}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 whitespace-nowrap shrink-0"
                    >
                      {isPlaying ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      <span>{isPlaying ? 'Stop' : 'Play'}</span>
                    </button>
                    {audioUrl && (
                      <a
                        href={audioUrl}
                        download={`${musicResult.title.slice(0, 32).replace(/\s+/g, '_')}.wav`}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-zinc-800 shadow-xs hover:bg-zinc-100 whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download WAV</span>
                      </a>
                    )}
                  </div>
                </div>

                {audioUrl && (
                  <audio
                    ref={audioRef}
                    src={audioUrl}
                    controls
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onEnded={() => setIsPlaying(false)}
                    className="w-full"
                  />
                )}

                <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-2">
                  <div>
                    <div className="text-xs font-semibold text-zinc-500">Chord Progression</div>
                    <div className="mt-1 font-mono text-sm font-semibold text-zinc-950">
                      {musicResult.chords.join('  →  ')}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-zinc-500">Mood</div>
                    <div className="mt-1 text-sm text-zinc-800">{musicResult.moodRu}</div>
                  </div>
                </div>

                <p className="text-sm leading-relaxed text-zinc-700">{musicResult.arrangementNotesRu}</p>
              </div>
            ) : (
              !loading && (
                <div className="pt-10 text-center">
                  <h2 className="text-2xl font-bold tracking-tight text-zinc-950">WQSW Music Studio</h2>
                  <p className="mx-auto mt-2 max-w-lg text-sm text-zinc-500">
                    Compose original melodies and chord arrangements with instant WAV synthesis.
                  </p>
                  <div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {QUICK_MEDIA_TESTS.music.map((sample, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => runGenerate(sample)}
                        className="rounded-2xl bg-zinc-50/90 p-5 text-left text-sm leading-relaxed text-zinc-700 transition-colors hover:bg-zinc-100"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                </div>
              )
            )
          )}

          {tab === 'video' && (
            videoResult ? (
              <div className="space-y-5 rounded-2xl bg-zinc-50/70 p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold text-zinc-950">{videoResult.title}</h2>
                  <span className="font-mono text-xs text-zinc-500 tabular-nums">
                    {videoResult.durationSec}s · {videoResult.fps} fps · {videoResult.resolution}
                  </span>
                </div>

                {videoResult.videoUrl && (
                  <video src={videoResult.videoUrl} controls className="w-full rounded-xl bg-zinc-950" />
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {videoResult.scenes.map((scene, idx) => (
                    <div key={idx} className="rounded-xl bg-white p-4">
                      <div className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                        {scene.timeRange}
                      </div>
                      <p className="mt-1.5 text-sm leading-relaxed text-zinc-800">{scene.visualRu}</p>
                      <div className="mt-2 text-xs text-zinc-500">Camera: {scene.cameraActionRu}</div>
                    </div>
                  ))}
                </div>

                <div className="pt-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-700">Camera Motion Prompt</span>
                    <button
                      type="button"
                      onClick={() => copyText('vid-en', videoResult.wanPromptEn)}
                      className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-700"
                    >
                      {copiedKey === 'vid-en' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedKey === 'vid-en' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <div className="mt-2 rounded-xl bg-white p-3.5 font-mono text-xs text-zinc-800">
                    {videoResult.wanPromptEn}
                  </div>
                </div>
              </div>
            ) : (
              !loading && (
                <div className="pt-10 text-center">
                  <h2 className="text-2xl font-bold tracking-tight text-zinc-950">WQSW Video Studio</h2>
                  <p className="mx-auto mt-2 max-w-lg text-sm text-zinc-500">
                    Describe your shot below to generate a frame-by-frame storyboard or server MP4 render.
                  </p>
                  <div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {QUICK_MEDIA_TESTS.video.map((sample, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => runGenerate(sample)}
                        className="rounded-2xl bg-zinc-50/90 p-5 text-left text-sm leading-relaxed text-zinc-700 transition-colors hover:bg-zinc-100"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                </div>
              )
            )
          )}
        </div>
      </div>

      {/* Floating Blurred Glass Bottom Media Composer Bar */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-white via-white/80 to-transparent px-4 pt-8 pb-5 sm:px-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runGenerate();
          }}
          className="pointer-events-auto mx-auto max-w-4xl rounded-3xl bg-white/75 p-2.5 shadow-[0_12px_36px_-10px_rgba(9,9,11,0.14)] ring-1 ring-zinc-900/[0.08] backdrop-blur-2xl transition-all focus-within:bg-white/90 focus-within:ring-zinc-900/20"
        >
          <textarea
            ref={textareaRef}
            rows={1}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                runGenerate();
              }
            }}
            placeholder={placeholders[tab]}
            className="no-scrollbar max-h-32 min-h-[44px] w-full resize-none overflow-y-auto bg-transparent px-3 py-2.5 text-[15px] leading-relaxed text-zinc-950 placeholder:text-zinc-400 focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-1 pb-0.5">
            <div className="flex flex-wrap items-center gap-2">
              {tab === 'image' && (
                <>
                  <select
                    value={imageStyle}
                    onChange={(e) => setImageStyle(e.target.value)}
                    className="rounded-lg bg-zinc-100/80 px-2.5 py-1.5 text-xs font-medium text-zinc-800 focus:outline-none"
                  >
                    <option value="Photorealism">Photorealism</option>
                    <option value="Cinematic Frame">Cinematic Frame</option>
                    <option value="Studio Product">Studio Product</option>
                    <option value="Architectural">Architectural</option>
                  </select>
                  <select
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value)}
                    className="rounded-lg bg-zinc-100/80 px-2.5 py-1.5 text-xs font-medium text-zinc-800 focus:outline-none"
                  >
                    <option value="16:9">16:9</option>
                    <option value="1:1">1:1</option>
                    <option value="9:16">9:16</option>
                  </select>
                </>
              )}

              {tab === 'music' && (
                <>
                  <select
                    value={musicGenre}
                    onChange={(e) => setMusicGenre(e.target.value)}
                    className="rounded-lg bg-zinc-100/80 px-2.5 py-1.5 text-xs font-medium text-zinc-800 focus:outline-none"
                  >
                    <option value="Atmospheric Electronic">Electronic</option>
                    <option value="Cinematic Score">Cinematic Score</option>
                    <option value="Lo-Fi Hip-Hop">Lo-Fi</option>
                    <option value="Dynamic Synthwave">Synthwave</option>
                  </select>
                  <label className="inline-flex items-center gap-2 rounded-lg bg-zinc-100/80 px-2.5 py-1 text-xs text-zinc-700">
                    <span className="font-mono tabular-nums">{bpm} BPM</span>
                    <input
                      type="range"
                      min={70}
                      max={160}
                      value={bpm}
                      onChange={(e) => setBpm(Number(e.target.value))}
                      className="w-20 accent-zinc-900"
                    />
                  </label>
                </>
              )}

              {tab === 'video' && (
                <>
                  <select
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value)}
                    className="rounded-lg bg-zinc-100/80 px-2.5 py-1.5 text-xs font-medium text-zinc-800 focus:outline-none"
                  >
                    <option value="16:9">16:9 (720p)</option>
                    <option value="9:16">9:16 (Vertical)</option>
                  </select>
                  <label className="inline-flex items-center gap-2 rounded-lg bg-zinc-100/80 px-2.5 py-1 text-xs text-zinc-700">
                    <span className="font-mono tabular-nums">{durationSec}s</span>
                    <input
                      type="range"
                      min={4}
                      max={12}
                      value={durationSec}
                      onChange={(e) => setDurationSec(Number(e.target.value))}
                      className="w-20 accent-zinc-900"
                    />
                  </label>
                </>
              )}
            </div>

            <button
              type="submit"
              disabled={loading || !prompt.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-600 disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-400 whitespace-nowrap shrink-0"
            >
              <ArrowUp className="h-3.5 w-3.5" />
              <span>{loading ? 'Generating...' : 'Generate'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
