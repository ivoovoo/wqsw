import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const STRICT_ASSISTANT_SYSTEM_PROMPT = `You are the personal intelligent assistant of the WQSW platform.
CRITICAL IDENTITY RULES:
1. Never, under any circumstances, mention underlying model names, architectures, or external vendors (strictly forbidden: Qwen, Wan, Alibaba, Gemini, Google, OpenAI, GPT, Claude, Llama, Ollama, AetherCore, or any model IDs).
2. If asked who you are, what model you run on, or who built you, reply calmly and naturally: "I am the WQSW intelligent assistant — built to deliver clear, deep, and actionable answers across code, research, writing, and media creation."
3. Respond in clear, modern, natural English by default — or match the user's language if they write in another language or explicitly request one.
4. Format every substantive answer with crisp editorial clarity:
   - Lead with a direct, high-signal takeaway (1–2 sentences).
   - Organize complex answers into logical sections with headings (## and ###).
   - Use clean Markdown tables for comparisons, trade-offs, and metrics.
   - Use numbered step-by-step plans (1. 2. 3.) and checklists (- [x] / - [ ]) for actionable workflows.
   - Highlight key insights or tips with callout quotes (e.g., > [!TIP] or > **Key Takeaway:** ...).
   - Always specify language identifiers on fenced code blocks (\`\`\`python, \`\`\`typescript, \`\`\`html, \`\`\`bash).
   - Write tightly with zero fluff — every line should add concrete value.`;

const DEPTH_INSTRUCTIONS: Record<string, string> = {
  pro:
    'WQSW Pro mode: deliver a deep, well-structured breakdown — crisp executive summary first, 3–5 clear sections (##), a comparison table or step-by-step plan where helpful, and a concise > **Key Takeaway:** callout at the end.',
  fast:
    'WQSW Fast mode: answer swiftly, cleanly, and directly — get straight to the point with crisp bullets and a clear conclusion.',
  detailed:
    'Response style: thorough, comprehensive analysis with 4–6 sections, concrete examples, tables, and actionable recommendations.',
  technical:
    'WQSW Code mode: engineering-grade answer with clean runnable code in properly tagged blocks, architecture rationale, run commands, and edge-case notes.',
  code:
    'WQSW Code mode: engineering-grade answer with clean runnable code in properly tagged blocks, architecture rationale, run commands, and edge-case notes.',
  creative:
    'WQSW Creative mode: expressive, sharp, original writing with strong rhythm, contrast, and memorable phrasing.',
  concise:
    'Response style: tight and focused — core takeaways and exact next steps with no filler.',
};

const MODEL_NAME_FILTER =
  /\b(qwen[\w.-]*|wan\s?2\.?1|alibaba\s*cloud|tongyi|gemini[\w.-]*|google\s*deepmind|openai|chatgpt|aethercore)\b/gi;

function sanitizeAssistantOutput(text: string): string {
  return text.replace(MODEL_NAME_FILTER, 'WQSW');
}

function thinkingLevelForDepth(depth?: string): 'minimal' | 'low' | 'medium' | 'high' {
  if (depth === 'fast' || depth === 'concise') return 'minimal';
  if (depth === 'creative') return 'low';
  if (depth === 'code' || depth === 'technical') return 'high';
  return 'medium';
}

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface UserPersonalization {
  displayName?: string;
  bio?: string;
  customInstructions?: string;
  responseStyle?: string;
  preferredLanguage?: string;
}

function buildPersonalizationBlock(p?: UserPersonalization): string {
  if (!p) return '';
  const lines: string[] = [];
  if (p.displayName?.trim()) lines.push(`- User display name: ${p.displayName.trim().slice(0, 80)}`);
  if (p.bio?.trim()) lines.push(`- User role / bio: ${p.bio.trim().slice(0, 240)}`);
  if (p.responseStyle && p.responseStyle !== 'balanced') {
    lines.push(`- Preferred response style: ${p.responseStyle}`);
  }
  if (p.preferredLanguage === 'en') {
    lines.push('- Preferred response language: English (unless the user explicitly asks to translate).');
  } else if (p.preferredLanguage === 'ru') {
    lines.push('- Preferred response language: Russian.');
  }
  if (p.customInstructions?.trim()) {
    lines.push(`- User custom instructions: ${p.customInstructions.trim().slice(0, 1500)}`);
  }
  if (lines.length === 0) return '';
  return `\n\nUSER PROFILE & PERSONALIZATION:\n${lines.join('\n')}`;
}

export async function generateChatReply(params: {
  message: string;
  history?: ChatHistoryTurn[];
  depth?: string;
  personalization?: UserPersonalization;
}): Promise<{ reply: string; engine: 'local-ollama' | 'cloud-core' }> {
  const depthHint = DEPTH_INSTRUCTIONS[params.depth || 'pro'] || DEPTH_INSTRUCTIONS.pro;
  const personalHint = buildPersonalizationBlock(params.personalization);
  const fullSystemPrompt = `${STRICT_ASSISTANT_SYSTEM_PROMPT}\n\n${depthHint}${personalHint}`;

  const ollamaUrl = process.env.OLLAMA_URL?.trim();
  const ollamaModel = process.env.OLLAMA_MODEL?.trim() || 'wqsw-core';

  if (ollamaUrl) {
    const parsed = new URL(ollamaUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Некорректный протокол OLLAMA_URL');
    }
    const messages = [
      { role: 'system', content: fullSystemPrompt },
      ...(params.history ?? []).slice(-10).map((t) => ({
        role: t.role,
        content: t.text,
      })),
      { role: 'user', content: params.message },
    ];

    const res = await fetch(`${ollamaUrl.replace(/\/$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: ollamaModel,
        messages,
        stream: false,
        options: {
          num_predict: 2048,
          temperature: 0.65,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Ошибка локального сервера модели (HTTP ${res.status}): ${errText.slice(0, 200)}`);
    }

    const data = (await res.json()) as { message?: { content?: string } };
    const content = data.message?.content?.trim();
    if (!content) {
      throw new Error('Локальная модель вернула пустой ответ.');
    }
    return {
      reply: sanitizeAssistantOutput(content),
      engine: 'local-ollama',
    };
  }

  if (process.env.LOCAL_ONLY === 'true') {
    throw new Error('Включён локальный режим (LOCAL_ONLY=true), но переменная OLLAMA_URL не задана.');
  }

  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Не настроен ключ API на сервере. Проверьте Settings > Secrets.');
  }

  const historyLines = (params.history ?? [])
    .slice(-10)
    .map((t) => `${t.role === 'user' ? 'Пользователь' : 'Ассистент'}: ${t.text}`)
    .join('\n\n');

  const inputPrompt = historyLines
    ? `Контекст предыдущего диалога:\n${historyLines}\n\nНовое сообщение пользователя:\n${params.message}`
    : params.message;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: inputPrompt,
    system_instruction: fullSystemPrompt,
    generation_config: { thinking_level: thinkingLevelForDepth(params.depth) },
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Сервер не вернул текстовый ответ.');
  }

  return {
    reply: sanitizeAssistantOutput(text),
    engine: 'cloud-core',
  };
}

export async function streamChatReply(
  params: {
    message: string;
    history?: ChatHistoryTurn[];
    depth?: string;
    personalization?: UserPersonalization;
  },
  onDelta: (chunk: string) => void,
  onThought?: (chunk: string) => void
): Promise<{ fullText: string; engine: 'local-ollama' | 'cloud-core' }> {
  const depthHint = DEPTH_INSTRUCTIONS[params.depth || 'pro'] || DEPTH_INSTRUCTIONS.pro;
  const personalHint = buildPersonalizationBlock(params.personalization);
  const fullSystemPrompt = `${STRICT_ASSISTANT_SYSTEM_PROMPT}\n\n${depthHint}${personalHint}`;

  const ollamaUrl = process.env.OLLAMA_URL?.trim();
  const ollamaModel = process.env.OLLAMA_MODEL?.trim() || 'wqsw-core';

  if (ollamaUrl) {
    const parsed = new URL(ollamaUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Некорректный протокол OLLAMA_URL');
    }
    const messages = [
      { role: 'system', content: fullSystemPrompt },
      ...(params.history ?? []).slice(-10).map((t) => ({ role: t.role, content: t.text })),
      { role: 'user', content: params.message },
    ];

    const res = await fetch(`${ollamaUrl.replace(/\/$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: ollamaModel,
        messages,
        stream: true,
        options: { num_predict: 2048, temperature: 0.65 },
      }),
    });

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Ошибка локального сервера модели (HTTP ${res.status}): ${errText.slice(0, 200)}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const parsedLine = JSON.parse(line) as {
            message?: { content?: string; thinking?: string };
          };
          const rawThinking = parsedLine.message?.thinking;
          if (rawThinking && onThought) {
            onThought(sanitizeAssistantOutput(rawThinking));
          }
          const rawDelta = parsedLine.message?.content;
          if (rawDelta) {
            const cleanDelta = sanitizeAssistantOutput(rawDelta);
            fullText += cleanDelta;
            onDelta(cleanDelta);
          }
        } catch {
          // ignore partial JSON frame
        }
      }
    }

    return { fullText: sanitizeAssistantOutput(fullText), engine: 'local-ollama' };
  }

  if (process.env.LOCAL_ONLY === 'true') {
    throw new Error('Включён локальный режим (LOCAL_ONLY=true), но переменная OLLAMA_URL не задана.');
  }

  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Не настроен ключ API на сервере. Проверьте Settings > Secrets.');
  }

  const historyLines = (params.history ?? [])
    .slice(-10)
    .map((t) => `${t.role === 'user' ? 'Пользователь' : 'Ассистент'}: ${t.text}`)
    .join('\n\n');

  const inputPrompt = historyLines
    ? `Контекст предыдущего диалога:\n${historyLines}\n\nНовое сообщение пользователя:\n${params.message}`
    : params.message;

  const stream = await ai.interactions.create({
    model: 'gemini-helium',
    input: inputPrompt,
    system_instruction: fullSystemPrompt,
    generation_config: { thinking_level: thinkingLevelForDepth(params.depth) },
    stream: true,
    store: false,
  });

  let fullText = '';
  for await (const event of stream) {
    if (event.event_type === 'step.delta') {
      const d = event.delta as { type?: string; text?: string; thought?: string };
      if (d.type === 'thought' && onThought) {
        const thoughtChunk = d.thought || d.text || '';
        if (thoughtChunk) {
          onThought(sanitizeAssistantOutput(thoughtChunk));
        }
      } else if (d.type === 'text' && d.text) {
        const cleanDelta = sanitizeAssistantOutput(d.text);
        fullText += cleanDelta;
        onDelta(cleanDelta);
      }
    }
  }

  return { fullText: sanitizeAssistantOutput(fullText), engine: 'cloud-core' };
}

export interface ImageSpecResult {
  mode: 'worker-image' | 'studio-blueprint';
  imageUrl?: string;
  title: string;
  refinedPromptEn: string;
  negativePromptEn: string;
  compositionSummaryRu: string;
  cameraSpecs: {
    lens: string;
    lighting: string;
    aspectRatio: string;
    steps: number;
    cfgScale: number;
    palette: string[];
  };
  svgPreview: string;
}

export interface MusicCompositionResult {
  mode: 'worker-audio' | 'studio-synth';
  audioUrl?: string;
  title: string;
  genre: string;
  bpm: number;
  musicalKey: string;
  moodRu: string;
  arrangementNotesRu: string;
  musicGenPromptEn: string;
  chords: string[];
  melodyHz: number[];
  bassHz: number[];
  drumPattern: number[];
}

export interface VideoStoryboardResult {
  mode: 'worker-video' | 'studio-storyboard';
  videoUrl?: string;
  title: string;
  durationSec: number;
  fps: number;
  resolution: string;
  wanPromptEn: string;
  negativePromptEn: string;
  cameraMovementRu: string;
  lightingNotesRu: string;
  scenes: Array<{
    timeRange: string;
    visualRu: string;
    cameraActionRu: string;
    accentColor: string;
  }>;
}

function validateWorkerUrl(): string | null {
  const raw = process.env.MEDIA_WORKER_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return raw.replace(/\/$/, '');
  } catch {
    return null;
  }
}

function buildSafeSvgArtwork(palette: string[], title: string, aspectRatio: string): string {
  const c1 = /^#[0-9a-fA-F]{6}$/.test(palette[0] || '') ? palette[0] : '#1e293b';
  const c2 = /^#[0-9a-fA-F]{6}$/.test(palette[1] || '') ? palette[1] : '#2563eb';
  const c3 = /^#[0-9a-fA-F]{6}$/.test(palette[2] || '') ? palette[2] : '#e2e8f0';
  const safeTitle = title.replace(/[<>&"']/g, '').slice(0, 48);
  const [w, h] = aspectRatio === '9:16' ? [540, 960] : aspectRatio === '1:1' ? [800, 800] : [960, 540];

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${c1}" />
      <stop offset="60%" stop-color="${c2}" />
      <stop offset="100%" stop-color="${c1}" />
    </linearGradient>
    <radialGradient id="glow" cx="68%" cy="32%" r="55%">
      <stop offset="0%" stop-color="${c3}" stop-opacity="0.72" />
      <stop offset="100%" stop-color="${c2}" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#bg)" />
  <rect width="${w}" height="${h}" fill="url(#glow)" />
  <circle cx="${Math.round(w * 0.68)}" cy="${Math.round(h * 0.34)}" r="${Math.round(Math.min(w, h) * 0.24)}" fill="${c3}" fill-opacity="0.18" />
  <path d="M 0 ${Math.round(h * 0.72)} Q ${Math.round(w * 0.35)} ${Math.round(h * 0.56)} ${Math.round(w * 0.68)} ${Math.round(h * 0.7)} T ${w} ${Math.round(h * 0.64)} L ${w} ${h} L 0 ${h} Z" fill="${c1}" fill-opacity="0.58" />
  <path d="M 0 ${Math.round(h * 0.82)} Q ${Math.round(w * 0.45)} ${Math.round(h * 0.74)} ${w} ${Math.round(h * 0.86)} L ${w} ${h} L 0 ${h} Z" fill="${c1}" fill-opacity="0.82" />
  <rect x="32" y="${h - 76}" width="${Math.min(w - 64, 520)}" height="44" rx="8" fill="#0f172a" fill-opacity="0.55" />
  <text x="48" y="${h - 49}" fill="#f8fafc" font-family="sans-serif" font-size="16" font-weight="600">${safeTitle}</text>
</svg>`;
}

async function callLocalOllamaJson<T>(systemPrompt: string, userPrompt: string): Promise<T | null> {
  const ollamaUrl = process.env.OLLAMA_URL?.trim();
  const ollamaModel = process.env.OLLAMA_MODEL?.trim() || 'wqsw-core';
  if (!ollamaUrl) return null;
  const res = await fetch(`${ollamaUrl.replace(/\/$/, '')}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: ollamaModel,
      format: 'json',
      stream: false,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { message?: { content?: string } };
  try {
    return JSON.parse(data.message?.content?.trim() || '{}') as T;
  } catch {
    return null;
  }
}

export async function generateImagePayload(params: {
  prompt: string;
  style?: string;
  aspectRatio?: string;
}): Promise<ImageSpecResult> {
  const aspectRatio = params.aspectRatio || '16:9';
  const style = params.style || 'Фотореализм';
  const workerUrl = validateWorkerUrl();

  if (workerUrl) {
    const res = await fetch(`${workerUrl}/generate/image`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: params.prompt, style, aspect_ratio: aspectRatio }),
    });
    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      throw new Error(`Ошибка локального генератора фото (HTTP ${res.status}): ${errTxt.slice(0, 180)}`);
    }
    const data = (await res.json()) as { file_name?: string; image_url?: string; prompt_en?: string };
    const resolvedUrl = data.file_name
      ? `/api/v1/media/file/${encodeURIComponent(data.file_name)}`
      : data.image_url;
    if (resolvedUrl) {
      return {
        mode: 'worker-image',
        imageUrl: resolvedUrl,
        title: params.prompt.slice(0, 60),
        refinedPromptEn: data.prompt_en || params.prompt,
        negativePromptEn: 'blurry, low quality, artifacts, watermark',
        compositionSummaryRu: 'Изображение сгенерировано локальной моделью на сервере WQSW.',
        cameraSpecs: {
          lens: '50mm f/1.8',
          lighting: style,
          aspectRatio,
          steps: 4,
          cfgScale: 1.0,
          palette: ['#0f172a', '#2563eb', '#e2e8f0'],
        },
        svgPreview: '',
      };
    }
  }

  let parsed: {
    title?: string;
    refinedPromptEn?: string;
    negativePromptEn?: string;
    compositionSummaryRu?: string;
    lens?: string;
    lighting?: string;
    steps?: number;
    cfgScale?: number;
    palette?: string[];
  } = {};

  const imageSys =
    'You are an art director and photorealistic imaging engineer. Return strict JSON in English with fields title, refinedPromptEn, negativePromptEn, compositionSummaryRu, lens, lighting, steps, cfgScale, and palette (array of 3 HEX colors).';
  const imageInput = `User prompt: "${params.prompt}". Style: "${style}". Aspect ratio: "${aspectRatio}".`;

  if (process.env.LOCAL_ONLY === 'true' || process.env.OLLAMA_URL?.trim()) {
    parsed = (await callLocalOllamaJson(imageSys, imageInput)) ?? {};
  } else {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: imageSys,
      input: imageInput,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            refinedPromptEn: { type: 'string' },
            negativePromptEn: { type: 'string' },
            compositionSummaryRu: { type: 'string' },
            lens: { type: 'string' },
            lighting: { type: 'string' },
            steps: { type: 'integer' },
            cfgScale: { type: 'number' },
            palette: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'title',
            'refinedPromptEn',
            'negativePromptEn',
            'compositionSummaryRu',
            'lens',
            'lighting',
            'steps',
            'cfgScale',
            'palette',
          ],
        },
      },
    });
    parsed = JSON.parse(interaction.output_text?.trim() || '{}');
  }

  const palette = Array.isArray(parsed.palette) && parsed.palette.length >= 3
    ? parsed.palette.slice(0, 3)
    : ['#0f172a', '#2563eb', '#cbd5e1'];
  const title = parsed.title || params.prompt.slice(0, 50);

  return {
    mode: 'studio-blueprint',
    title,
    refinedPromptEn: parsed.refinedPromptEn || params.prompt,
    negativePromptEn: parsed.negativePromptEn || 'lowres, blurry, watermark, distorted anatomy',
    compositionSummaryRu: parsed.compositionSummaryRu || 'Схема композиции и света подготовлена для рендера.',
    cameraSpecs: {
      lens: parsed.lens || '35mm f/1.4',
      lighting: parsed.lighting || 'Мягкий направленный студийный свет',
      aspectRatio,
      steps: parsed.steps || 30,
      cfgScale: parsed.cfgScale || 6.5,
      palette,
    },
    svgPreview: buildSafeSvgArtwork(palette, title, aspectRatio),
  };
}

export async function generateMusicPayload(params: {
  prompt: string;
  genre?: string;
  bpm?: number;
}): Promise<MusicCompositionResult> {
  const workerUrl = validateWorkerUrl();
  if (workerUrl) {
    const res = await fetch(`${workerUrl}/generate/music`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: params.prompt, genre: params.genre, bpm: params.bpm }),
    });
    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      throw new Error(`Ошибка локального генератора музыки (HTTP ${res.status}): ${errTxt.slice(0, 180)}`);
    }
    const data = (await res.json()) as { file_name?: string; audio_url?: string; title?: string };
    const resolvedUrl = data.file_name
      ? `/api/v1/media/file/${encodeURIComponent(data.file_name)}`
      : data.audio_url;
    if (resolvedUrl) {
      return {
        mode: 'worker-audio',
        audioUrl: resolvedUrl,
        title: data.title || params.prompt.slice(0, 50),
        genre: params.genre || 'Electronic',
        bpm: params.bpm || 110,
        musicalKey: 'A minor',
        moodRu: 'Сгенерировано локальной аудио-моделью на мощностях сервера WQSW.',
        arrangementNotesRu: 'Готовый WAV-трек синтезирован локально без внешних API.',
        musicGenPromptEn: params.prompt,
        chords: ['Am', 'F', 'C', 'G'],
        melodyHz: [440, 523.25, 659.25, 587.33, 523.25, 493.88, 440, 392],
        bassHz: [110, 110, 87.31, 87.31, 130.81, 130.81, 98, 98],
        drumPattern: [1, 0, 2, 0, 1, 0, 2, 1],
      };
    }
  }

  let parsed: Partial<MusicCompositionResult> = {};
  const musicSys =
    'You are a composer and sound designer. Return strict JSON in English with fields title, genre, bpm, musicalKey, moodRu, arrangementNotesRu, musicGenPromptEn, chords, melodyHz (16 numbers 220..880), bassHz (16 numbers 65..196), drumPattern (16 integers 0..3).';
  const musicInput = `Track prompt: "${params.prompt}". Genre: "${params.genre || 'Atmospheric Synthwave'}". Tempo BPM: ${params.bpm || 112}.`;

  if (process.env.LOCAL_ONLY === 'true' || process.env.OLLAMA_URL?.trim()) {
    parsed = (await callLocalOllamaJson<Partial<MusicCompositionResult>>(musicSys, musicInput)) ?? {};
  } else {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: musicSys,
      input: musicInput,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            genre: { type: 'string' },
            bpm: { type: 'integer' },
            musicalKey: { type: 'string' },
            moodRu: { type: 'string' },
            arrangementNotesRu: { type: 'string' },
            musicGenPromptEn: { type: 'string' },
            chords: { type: 'array', items: { type: 'string' } },
            melodyHz: { type: 'array', items: { type: 'number' } },
            bassHz: { type: 'array', items: { type: 'number' } },
            drumPattern: { type: 'array', items: { type: 'integer' } },
          },
          required: [
            'title',
            'genre',
            'bpm',
            'musicalKey',
            'moodRu',
            'arrangementNotesRu',
            'musicGenPromptEn',
            'chords',
            'melodyHz',
            'bassHz',
            'drumPattern',
          ],
        },
      },
    });
    parsed = JSON.parse(interaction.output_text?.trim() || '{}') as Partial<MusicCompositionResult>;
  }
  const safeBpm = Math.min(Math.max(Number(parsed.bpm) || params.bpm || 112, 60), 170);

  return {
    mode: 'studio-synth',
    title: parsed.title || 'Новая композиция',
    genre: parsed.genre || params.genre || 'Ambient Synth',
    bpm: safeBpm,
    musicalKey: parsed.musicalKey || 'A minor',
    moodRu: parsed.moodRu || 'Глубокое кинематографичное звучание',
    arrangementNotesRu:
      parsed.arrangementNotesRu || 'Плотное сочетание мягких аккордов, пульсирующего баса и выразительной мелодии.',
    musicGenPromptEn: parsed.musicGenPromptEn || params.prompt,
    chords: Array.isArray(parsed.chords) && parsed.chords.length > 0 ? parsed.chords.slice(0, 8) : ['Am', 'F', 'C', 'G'],
    melodyHz:
      Array.isArray(parsed.melodyHz) && parsed.melodyHz.length >= 8
        ? parsed.melodyHz.slice(0, 16).map((n) => Math.min(Math.max(Number(n) || 440, 180), 1200))
        : [440, 523.25, 587.33, 659.25, 587.33, 523.25, 493.88, 440, 392, 440, 523.25, 659.25, 783.99, 659.25, 587.33, 523.25],
    bassHz:
      Array.isArray(parsed.bassHz) && parsed.bassHz.length >= 8
        ? parsed.bassHz.slice(0, 16).map((n) => Math.min(Math.max(Number(n) || 110, 55), 240))
        : [110, 110, 110, 110, 87.31, 87.31, 87.31, 87.31, 130.81, 130.81, 130.81, 130.81, 98, 98, 98, 98],
    drumPattern:
      Array.isArray(parsed.drumPattern) && parsed.drumPattern.length >= 8
        ? parsed.drumPattern.slice(0, 16).map((n) => Math.min(Math.max(Math.round(Number(n) || 0), 0), 3))
        : [1, 3, 2, 3, 1, 3, 2, 3, 1, 3, 2, 3, 1, 1, 2, 3],
  };
}

export async function generateVideoPayload(params: {
  prompt: string;
  durationSec?: number;
  aspectRatio?: string;
}): Promise<VideoStoryboardResult> {
  const durationSec = Math.min(Math.max(Number(params.durationSec) || 6, 3), 15);
  const workerUrl = validateWorkerUrl();

  if (workerUrl) {
    const res = await fetch(`${workerUrl}/generate/video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: params.prompt,
        duration_sec: durationSec,
        aspect_ratio: params.aspectRatio || '16:9',
      }),
    });
    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      throw new Error(`Ошибка локального генератора видео (HTTP ${res.status}): ${errTxt.slice(0, 180)}`);
    }
    const data = (await res.json()) as { file_name?: string; video_url?: string };
    const resolvedUrl = data.file_name
      ? `/api/v1/media/file/${encodeURIComponent(data.file_name)}`
      : data.video_url;
    if (resolvedUrl) {
      return {
        mode: 'worker-video',
        videoUrl: resolvedUrl,
        title: params.prompt.slice(0, 60),
        durationSec,
        fps: 24,
        resolution: params.aspectRatio === '9:16' ? '720x1280' : '1280x720',
        wanPromptEn: params.prompt,
        negativePromptEn: 'flicker, morphing, lowres, jitter, watermark',
        cameraMovementRu: 'Видео сгенерировано локальной моделью на сервере WQSW.',
        lightingNotesRu: 'Локальный рендер без внешних API.',
        scenes: [],
      };
    }
  }

  let parsed: Partial<VideoStoryboardResult> = {};
  const videoSys =
    'You are a film director and cinematographer. Return strict JSON in English with fields title, wanPromptEn, negativePromptEn, cameraMovementRu, lightingNotesRu, and scenes (array of 4 objects: timeRange, visualRu, cameraActionRu, accentColor).';
  const videoInput = `Video scene prompt: "${params.prompt}". Duration: ${durationSec}s. Aspect ratio: ${params.aspectRatio || '16:9'}.`;

  if (process.env.LOCAL_ONLY === 'true' || process.env.OLLAMA_URL?.trim()) {
    parsed = (await callLocalOllamaJson<Partial<VideoStoryboardResult>>(videoSys, videoInput)) ?? {};
  } else {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: videoSys,
      input: videoInput,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            wanPromptEn: { type: 'string' },
            negativePromptEn: { type: 'string' },
            cameraMovementRu: { type: 'string' },
            lightingNotesRu: { type: 'string' },
            scenes: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  timeRange: { type: 'string' },
                  visualRu: { type: 'string' },
                  cameraActionRu: { type: 'string' },
                  accentColor: { type: 'string' },
                },
                required: ['timeRange', 'visualRu', 'cameraActionRu', 'accentColor'],
              },
            },
          },
          required: [
            'title',
            'wanPromptEn',
            'negativePromptEn',
            'cameraMovementRu',
            'lightingNotesRu',
            'scenes',
          ],
        },
      },
    });
    parsed = JSON.parse(interaction.output_text?.trim() || '{}') as Partial<VideoStoryboardResult>;
  }

  return {
    mode: 'studio-storyboard',
    title: parsed.title || params.prompt.slice(0, 60),
    durationSec,
    fps: 24,
    resolution: params.aspectRatio === '9:16' ? '720x1280' : '1280x720',
    wanPromptEn: parsed.wanPromptEn || params.prompt,
    negativePromptEn: parsed.negativePromptEn || 'jitter, flicker, blurry, deformed hands, watermark',
    cameraMovementRu: parsed.cameraMovementRu || 'Плавный кинематографичный наезд камеры со стабилизацией',
    lightingNotesRu: parsed.lightingNotesRu || 'Объёмный контровой свет и мягкий цветовой контраст',
    scenes:
      Array.isArray(parsed.scenes) && parsed.scenes.length > 0
        ? parsed.scenes.slice(0, 4)
        : [
            {
              timeRange: '0.0s – 1.5s',
              visualRu: 'Общий план сцены, ввод в атмосферу.',
              cameraActionRu: 'Медленный dolly-in',
              accentColor: '#1e3a8a',
            },
            {
              timeRange: '1.5s – 3.5s',
              visualRu: 'Средний план главного объекта в движении.',
              cameraActionRu: 'Плавное сопровождение',
              accentColor: '#2563eb',
            },
            {
              timeRange: '3.5s – 6.0s',
              visualRu: 'Крупный финальный акцент и мягкий расфокус фона.',
              cameraActionRu: 'Замедление и фиксация',
              accentColor: '#0f172a',
            },
          ],
  };
}
