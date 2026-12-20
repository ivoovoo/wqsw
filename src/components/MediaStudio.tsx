import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Film, Image as ImageIcon, Music, Play, Square } from 'lucide-react';
import type {
  ImageSpecResult,
  MusicCompositionResult,
  VideoStoryboardResult,
} from '../types';
import { renderCompositionToWavBlob } from '../utils/audioSynth';

type MediaTab = 'image' | 'music' | 'video';

export function MediaStudio() {
  const [tab, setTab] = useState<MediaTab>('image');
  const [prompt, setPrompt] = useState('');
  const [imageStyle, setImageStyle] = useState('Фотореализм');
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [musicGenre, setMusicGenre] = useState('Атмосферная электроника');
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

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = prompt.trim();
    if (!cleaned || loading) return;

    setLoading(true);
    setError(null);

    try {
      if (tab === 'image') {
        const res = await fetch('/api/v1/media/image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: cleaned,
            style: imageStyle,
            aspectRatio,
            channel: 'web',
            userId: 'web_operator',
            username: 'Оператор медиа-студии',
          }),
        });
        const data = (await res.json()) as { result?: ImageSpecResult; error?: string };
        if (!res.ok || !data.result) throw new Error(data.error || 'Ошибка генерации изображения.');
        setImageResult(data.result);
      } else if (tab === 'music') {
        const res = await fetch('/api/v1/media/music', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: cleaned,
            genre: musicGenre,
            bpm,
            channel: 'web',
            userId: 'web_operator',
            username: 'Оператор медиа-студии',
          }),
        });
        const data = (await res.json()) as { result?: MusicCompositionResult; error?: string };
        if (!res.ok || !data.result) throw new Error(data.error || 'Ошибка генерации музыки.');
        setMusicResult(data.result);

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
            channel: 'web',
            userId: 'web_operator',
            username: 'Оператор медиа-студии',
          }),
        });
        const data = (await res.json()) as { result?: VideoStoryboardResult; error?: string };
        if (!res.ok || !data.result) throw new Error(data.error || 'Ошибка генерации видео.');
        setVideoResult(data.result);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Сбой обращения к серверу.');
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
    image: 'Например: футуристический застеклённый павильон в сосновом лесу на рассвете, мягкий туман, architectural photography',
    music: 'Например: глубокий кинематографичный синтвейв для ночной поездки по городу с мягким басом',
    video: 'Например: плавный пролёт дрона над горным озером на закате, отражение облаков в воде',
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Медиа-студия WQSW</h1>
          <p className="mt-1 text-sm text-slate-600">
            Генерация фото, музыки (WAV) и видео через локальные модели на мощностях вашего сервера
            без внешних API (<span className="font-mono text-xs">wqsw_media_worker</span>: SDXL-Turbo / Flux, MusicGen, Wan 2.1).
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setTab('image');
              setError(null);
            }}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              tab === 'image' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span>Фото</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('music');
              setError(null);
            }}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              tab === 'music' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Music className="h-3.5 w-3.5" />
            <span>Музыка</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('video');
              setError(null);
            }}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              tab === 'video' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Film className="h-3.5 w-3.5" />
            <span>Видео</span>
          </button>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Controls Column */}
        <form onSubmit={handleGenerate} className="space-y-5 lg:col-span-5">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Описание ({tab === 'image' ? 'изображения' : tab === 'music' ? 'музыкального трека' : 'видеоролика'})
            </label>
            <textarea
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={placeholders[tab]}
              className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          {tab === 'image' && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Стиль</label>
                <select
                  value={imageStyle}
                  onChange={(e) => setImageStyle(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="Фотореализм">Фотореализм</option>
                  <option value="Кинематографический кадр">Кинематографический кадр</option>
                  <option value="Предметная студийная съёмка">Предметная съёмка</option>
                  <option value="Архитектурная визуализация">Архитектура</option>
                  <option value="Цифровая иллюстрация">Иллюстрация</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Соотношение сторон</label>
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="16:9">16:9 (Широкий)</option>
                  <option value="1:1">1:1 (Квадрат)</option>
                  <option value="9:16">9:16 (Вертикальный)</option>
                </select>
              </div>
            </div>
          )}

          {tab === 'music' && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Жанр</label>
                <select
                  value={musicGenre}
                  onChange={(e) => setMusicGenre(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="Атмосферная электроника">Атмосферная электроника</option>
                  <option value="Кинематографический саундтрек">Саундтрек</option>
                  <option value="Lo-Fi Hip-Hop">Lo-Fi Hip-Hop</option>
                  <option value="Динамичный синтвейв">Синтвейв</option>
                  <option value="Минимал техно">Минимал техно</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Темп: <span className="font-mono tabular-nums">{bpm} BPM</span>
                </label>
                <input
                  type="range"
                  min={70}
                  max={160}
                  value={bpm}
                  onChange={(e) => setBpm(Number(e.target.value))}
                  className="mt-3 w-full accent-blue-600"
                />
              </div>
            </div>
          )}

          {tab === 'video' && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Длительность: <span className="font-mono tabular-nums">{durationSec} сек</span>
                </label>
                <input
                  type="range"
                  min={4}
                  max={12}
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value))}
                  className="mt-3 w-full accent-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Формат кадра</label>
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="16:9">16:9 (1280×720)</option>
                  <option value="9:16">9:16 (720×1280)</option>
                </select>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !prompt.trim()}
            className="w-full rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {loading
              ? 'Выполняю запрос на сервере...'
              : tab === 'image'
                ? 'Сформировать фото-сцену'
                : tab === 'music'
                  ? 'Сгенерировать и синтезировать трек'
                  : 'Создать видео-раскадровку'}
          </button>
        </form>

        {/* Output Preview Column */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-6 lg:col-span-7">
          {tab === 'image' && (
            imageResult ? (
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="text-base font-semibold text-slate-900">{imageResult.title}</h2>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {imageResult.cameraSpecs.aspectRatio} · {imageResult.cameraSpecs.steps} шагов · CFG{' '}
                    {imageResult.cameraSpecs.cfgScale}
                  </span>
                </div>

                <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-900">
                  <img
                    src={
                      imageResult.imageUrl ||
                      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(imageResult.svgPreview)}`
                    }
                    alt={imageResult.title}
                    referrerPolicy="no-referrer"
                    className="max-h-72 w-full object-cover"
                  />
                </div>

                <p className="text-sm leading-relaxed text-slate-700">
                  {imageResult.compositionSummaryRu}
                </p>

                <div className="grid grid-cols-2 gap-4 border-t border-slate-200 pt-4 text-xs">
                  <div>
                    <span className="text-slate-500">Оптика:</span>{' '}
                    <span className="font-medium text-slate-900">{imageResult.cameraSpecs.lens}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Освещение:</span>{' '}
                    <span className="font-medium text-slate-900">{imageResult.cameraSpecs.lighting}</span>
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-200 pt-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">Промпт для локального рендера (EN)</span>
                    <button
                      type="button"
                      onClick={() => copyText('img-en', imageResult.refinedPromptEn)}
                      className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-700"
                    >
                      {copiedKey === 'img-en' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedKey === 'img-en' ? 'Скопировано' : 'Копировать'}</span>
                    </button>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs leading-relaxed text-slate-800">
                    {imageResult.refinedPromptEn}
                  </div>
                  <div className="text-xs text-slate-500">
                    Негативный промпт: <span className="font-mono">{imageResult.negativePromptEn}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex h-full min-h-[300px] flex-col items-center justify-center text-center">
                <ImageIcon className="h-8 w-8 text-slate-400" />
                <p className="mt-3 text-sm font-medium text-slate-700">
                  Опишите нужную фотографию слева
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500">
                  Сервер сформирует цветовую композицию, оптические параметры и готовый промпт для
                  высококачественного рендера на вашем сервере.
                </p>
              </div>
            )
          )}

          {tab === 'music' && (
            musicResult ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">{musicResult.title}</h2>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {musicResult.genre} · <span className="font-mono tabular-nums">{musicResult.bpm} BPM</span> ·{' '}
                      {musicResult.musicalKey}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={togglePlayback}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      {isPlaying ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      <span>{isPlaying ? 'Стоп' : 'Слушать'}</span>
                    </button>
                    {audioUrl && (
                      <a
                        href={audioUrl}
                        download={`${musicResult.title.slice(0, 32).replace(/\s+/g, '_')}.wav`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Скачать WAV</span>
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

                <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-700">Прогрессия аккордов</div>
                    <div className="mt-1.5 font-mono text-sm font-medium text-slate-900">
                      {musicResult.chords.join('  →  ')}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-700">Настроение</div>
                    <div className="mt-1.5 text-sm text-slate-700">{musicResult.moodRu}</div>
                  </div>
                </div>

                <p className="text-sm leading-relaxed text-slate-700">{musicResult.arrangementNotesRu}</p>

                <div className="border-t border-slate-200 pt-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">Промпт для серверного MusicGen</span>
                    <button
                      type="button"
                      onClick={() => copyText('music-en', musicResult.musicGenPromptEn)}
                      className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-700"
                    >
                      {copiedKey === 'music-en' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedKey === 'music-en' ? 'Скопировано' : 'Копировать'}</span>
                    </button>
                  </div>
                  <div className="mt-2 rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs text-slate-800">
                    {musicResult.musicGenPromptEn}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex h-full min-h-[300px] flex-col items-center justify-center text-center">
                <Music className="h-8 w-8 text-slate-400" />
                <p className="mt-3 text-sm font-medium text-slate-700">
                  Опишите настроение и жанр трека
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500">
                  Сервер составит партитуру, прогрессию аккордов и ритм-секцию, а встроенный синтезатор
                  сразу соберёт готовый WAV-файл для прослушивания и скачивания.
                </p>
              </div>
            )
          )}

          {tab === 'video' && (
            videoResult ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-900">{videoResult.title}</h2>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {videoResult.durationSec}s · {videoResult.fps} fps · {videoResult.resolution}
                  </span>
                </div>

                {videoResult.videoUrl && (
                  <video src={videoResult.videoUrl} controls className="w-full rounded-lg border border-slate-200" />
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {videoResult.scenes.map((scene, idx) => (
                    <div key={idx} className="rounded-lg border border-slate-200 bg-white p-3.5">
                      <div className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                        {scene.timeRange}
                      </div>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-800">{scene.visualRu}</p>
                      <div className="mt-2 text-xs text-slate-500">Камера: {scene.cameraActionRu}</div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2 border-t border-slate-200 pt-4 text-xs">
                  <div>
                    <span className="text-slate-500">Движение камеры:</span>{' '}
                    <span className="font-medium text-slate-900">{videoResult.cameraMovementRu}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Свет и цвет:</span>{' '}
                    <span className="font-medium text-slate-900">{videoResult.lightingNotesRu}</span>
                  </div>
                </div>

                <div className="border-t border-slate-200 pt-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">Промпт для локального видео-воркера (EN)</span>
                    <button
                      type="button"
                      onClick={() => copyText('vid-en', videoResult.wanPromptEn)}
                      className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-700"
                    >
                      {copiedKey === 'vid-en' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedKey === 'vid-en' ? 'Скопировано' : 'Копировать'}</span>
                    </button>
                  </div>
                  <div className="mt-2 rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs text-slate-800">
                    {videoResult.wanPromptEn}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex h-full min-h-[300px] flex-col items-center justify-center text-center">
                <Film className="h-8 w-8 text-slate-400" />
                <p className="mt-3 text-sm font-medium text-slate-700">
                  Опишите сюжет будущего видеоролика
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500">
                  Сервер подготовит покадровую раскадровку, траекторию камеры и оптимизированный промпт
                  для локального видео-движка на вашем Ubuntu-сервере.
                </p>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
