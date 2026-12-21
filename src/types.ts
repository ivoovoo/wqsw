export type WorkspaceSection =
  | 'chat'
  | 'media'
  | 'telegram'
  | 'admin'
  | 'api';

export type ChatDepth = 'pro' | 'fast' | 'code' | 'creative';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  thought?: string;
  thinkingMs?: number;
  modelLabel?: string;
  latencyMs?: number;
  ttftMs?: number;
  createdAt: string;
}

export interface ChatThread {
  id: string;
  title: string;
  updatedAt: string;
  messages: ChatMessage[];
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

export interface DashboardStats {
  totalUsers: number;
  activeToday: number;
  totalRequests: number;
  avgLatencyMs: number;
  byChannel: { web: number; telegram: number; api: number };
  byType: { chat: number; image: number; music: number; video: number };
  storageMode: 'postgresql' | 'local-store';
}

export interface RequestLog {
  id: string;
  userId: string;
  username: string;
  email?: string;
  channel: 'web' | 'telegram' | 'api';
  type: 'chat' | 'image' | 'music' | 'video';
  prompt: string;
  responsePreview: string;
  latencyMs: number;
  status: 'ok' | 'error';
  createdAt: string;
}

export interface UserRecord {
  id: string;
  username: string;
  email?: string;
  photoURL?: string;
  channel: 'web' | 'telegram' | 'api';
  firstSeen: string;
  lastActive: string;
  requestCount: number;
}

export type ResponseStyle = 'balanced' | 'concise' | 'detailed' | 'technical';
export type PreferredLanguage = 'en' | 'ru' | 'auto';
export type ProfileAccent = 'zinc' | 'blue' | 'emerald' | 'violet' | 'amber';

export interface UserProfileData {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  bio: string;
  customInstructions: string;
  defaultModel: ChatDepth;
  responseStyle: ResponseStyle;
  preferredLanguage: PreferredLanguage;
  accentColor: ProfileAccent;
  requestCount: number;
  createdAt: string;
  lastActiveAt: string;
}

export interface EditableUserProfile {
  displayName: string;
  bio: string;
  customInstructions: string;
  defaultModel: ChatDepth;
  responseStyle: ResponseStyle;
  preferredLanguage: PreferredLanguage;
  accentColor: ProfileAccent;
}

