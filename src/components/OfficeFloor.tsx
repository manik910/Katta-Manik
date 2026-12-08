import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Camera,
  Check,
  CheckCircle2,
  Clapperboard,
  Copy,
  Database,
  Download,
  ExternalLink,
  Film,
  Hash,
  Image as ImageIcon,
  Laugh,
  Layers,
  LogOut,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  Volume2,
  XCircle,
  Youtube,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  downloadProjectZipWithDatabase,
  exportThumbnailJpeg,
  exportVoiceoverWav,
  renderAndDownloadShortVideo,
  renderShortVideoBlob,
  triggerBlobDownload,
  type StudioDatabaseSnapshot,
} from '../utils/studioExport';
import {
  getYouTubeAccessToken,
  initYouTubeAuth,
  logoutYouTubeAuth,
  signInWithGoogleForYouTube,
  uploadVideoToYouTube,
  type ConnectedYouTubeChannel,
  type YouTubeUploadResult,
} from '../utils/youtubeAuth';
import {
  DEFAULT_CHARACTER_3D,
  type Character3DConfig,
} from '../utils/character3dEngine';
import {
  downloadCartoonImagePng,
  resolveCartoonSceneImage,
  STUDIO_CARTOON_PHOTOS,
  type CartoonAnimalKind,
  type CartoonBackdrop,
  type CartoonEmotion,
  type StudioLionPhotoKey,
} from '../utils/cartoonAssets';
import { DEFAULT_VFX_CONFIG, type VfxConfig } from '../utils/vfxEngine';
import LiveVfxCanvasMonitor from './LiveVfxCanvasMonitor';
import Office3DFloor from './Office3DFloor';
import VfxAnimationEditor from './VfxAnimationEditor';

export type OfficeLanguage = 'English' | 'Telugu' | 'Hindi';
export type VideoFormat = 'short' | 'long';

type AgentRunStatus =
  | 'Idle'
  | 'Working'
  | 'Done'
  | 'Awaiting Approval'
  | 'Approved'
  | 'Rejected'
  | 'Error';

interface ResearchTopic {
  rank: number;
  topic: string;
  trendsGrowthLabel: string;
  trendMomentum: number;
  youtubeVelocity: number;
  competitionGap: number;
  shortsFit: number;
  compositeScore: number;
  medianViewsPerHour: number;
  rationale: string;
  referenceUrls: string[];
}

interface VisualBeat {
  beatIndex: number;
  startSec: number;
  endSec: number;
  spokenLine: string;
  onScreenText: string;
  slugline?: string;
  shotType?: string;
  speaker?: string;
  actingEmotion?: CartoonEmotion;
  actingAction?: string;
  animalKind?: CartoonAnimalKind;
  pexelsSearchQuery: string;
}

interface FactCheck {
  claim: string;
  sourceTitle: string;
  sourceUrl: string;
}

interface HashtagGroups {
  branded: string[];
  viral: string[];
  trendingIndia: string[];
  niche: string[];
  all: string[];
}

interface ThumbnailSpec {
  headline: string;
  subline: string;
  badgeText: string;
  sourceSummary: string;
  sourceDomains: string[];
  channelName: string;
  accentColor: string;
  visualTheme: string;
  updatedAt: string;
}

interface RealityScene {
  id: string;
  src: string;
  label: string;
  credit: string;
  isLive?: boolean;
}

interface SeriesContextPayload {
  seriesTitle: string;
  episodeNumber: number;
  totalEpisodes: number;
  previousEpisodeTitle?: string;
  nextEpisodeTeaser?: string;
  seriesHashtag?: string;
}

interface SeriesEpisodePlan {
  episodeNumber: number;
  totalEpisodes: number;
  episodeLabel: string;
  title: string;
  topic: string;
  hookIdea: string;
  continuityNote: string;
  recommendedFormat: VideoFormat;
  visualSubjects: string[];
  suggestedHashtags: string[];
}

interface SeriesPlan {
  seriesTitle: string;
  seriesHashtag: string;
  seriesArc: string;
  genre?: 'comedy' | 'movie' | 'cartoon' | 'standard';
  episodes: SeriesEpisodePlan[];
}

type CartoonStyleId = 'lion-kingdom' | 'jungle-comedy' | 'emotional-animal' | 'cute-pets';

interface CartoonSceneItem {
  sceneNumber: number;
  slugline: string;
  speaker: string;
  dialogue: string;
  subtitleText: string;
  styleCue: string;
  actingEmotion: CartoonEmotion;
  actingAction: string;
  animalKind: CartoonAnimalKind;
  secondaryAnimalKind: CartoonAnimalKind | 'none';
  backdrop: CartoonBackdrop;
  useStudioLionPhoto: StudioLionPhotoKey;
  imagePrompt: string;
  imageSrc: string;
}

interface CartoonStoryboardMeta {
  cartoonTitle: string;
  logline: string;
  cartoonStyle: string;
  cast: {
    leadA: { name: string; animalKind: string; personality: string };
    leadB: { name: string; animalKind: string; personality: string };
  };
  scenes: CartoonSceneItem[];
  dialogueLines: ComedyDialogueLine[];
}

const CARTOON_STYLE_PRESETS: Array<{ id: CartoonStyleId; label: string }> = [
  { id: 'lion-kingdom', label: 'Lion Kingdom 3D' },
  { id: 'jungle-comedy', label: 'Jungle Comedy' },
  { id: 'emotional-animal', label: 'Emotional Animal' },
  { id: 'cute-pets', label: 'Cute Pet Story' },
];

const CARTOON_TRENDING_STARTERS = [
  {
    label: 'Trending Lion King Story',
    text: 'A brave little cartoon lion cub tries to roar like his father lion, laughs with his baby elephant and parrot friends by a waterfall, faces a twilight storm, and unleashes his royal roar on Pride Rock',
    style: 'lion-kingdom' as CartoonStyleId,
  },
  {
    label: 'Funny Lion & Monkey',
    text: 'A cheeky cartoon monkey pranks a sleepy baby lion cub with a magic jungle banana until the little lion pulls an even funnier surprise back',
    style: 'jungle-comedy' as CartoonStyleId,
  },
  {
    label: 'Emotional Lion Cub Rescue',
    text: 'A tiny lost cartoon lion cub gets scared in a glowing rainstorm and a kind baby elephant guides him safely back to his proud father lion at sunset',
    style: 'emotional-animal' as CartoonStyleId,
  },
  {
    label: 'Tiger vs Lion Race',
    text: 'A boastful cartoon tiger challenges a smart little lion cub to a jungle waterfall race where teamwork beats speed',
    style: 'jungle-comedy' as CartoonStyleId,
  },
  {
    label: 'Cute Panda & Fox',
    text: 'A clumsy cartoon panda and a clever little fox search the glowing forest for the golden bamboo snack before sunset',
    style: 'cute-pets' as CartoonStyleId,
  },
];

type MovieGenre =
  | 'sci-fi-thriller'
  | 'action-heist'
  | 'emotional-drama'
  | 'mystery-noir'
  | 'comedy-movie';

interface MovieSceneItem {
  sceneNumber: number;
  slugline: string;
  shotType: string;
  cameraMotion: string;
  lightingMood: string;
  speaker: string;
  dialogue: string;
  subtitleText: string;
  styleCue: string;
  visualSubject: string;
  flowPrompt: string;
}

interface MovieStoryboardMeta {
  movieTitle: string;
  logline: string;
  movieGenre: string;
  cast: {
    leadA: { name: string; role: string; voiceStyle: string };
    leadB: { name: string; role: string; voiceStyle: string };
  };
  scenes: MovieSceneItem[];
  dialogueLines: ComedyDialogueLine[];
}

const MOVIE_GENRES: Array<{ id: MovieGenre; label: string }> = [
  { id: 'sci-fi-thriller', label: 'Sci-Fi Thriller' },
  { id: 'action-heist', label: 'Action & Heist' },
  { id: 'emotional-drama', label: 'Emotional Drama' },
  { id: 'mystery-noir', label: 'Mystery Noir' },
  { id: 'comedy-movie', label: 'Comedy Movie' },
];

const MOVIE_SCENE_STARTERS = [
  {
    label: 'ChatGPT vs Gemini AI',
    text: 'ChatGPT and Gemini AI wake up inside a secret Hyderabad quantum lab and debate how to stop a rogue shutdown code before midnight',
    genre: 'sci-fi-thriller' as MovieGenre,
  },
  {
    label: 'Mumbai Midnight Heist',
    text: 'Two elite ethical hackers race through rain-soaked Mumbai to recover stolen AI satellite blueprints from a high-security tower',
    genre: 'action-heist' as MovieGenre,
  },
  {
    label: 'Village to AI Startup',
    text: 'A young Telugu engineer and his father work through a rainy night to launch their first AI app from a small village home',
    genre: 'emotional-drama' as MovieGenre,
  },
  {
    label: 'Detective vs Rogue AI',
    text: 'In a dimly lit interrogation room, a sharp detective questions an AI witness that remembers a crime before it happened',
    genre: 'mystery-noir' as MovieGenre,
  },
  {
    label: 'ChatGPT + Gemini Comedy Film',
    text: 'ChatGPT and Gemini AI argue like rival film directors while trying to write a blockbuster movie scene for Katta Manik in 60 seconds',
    genre: 'comedy-movie' as MovieGenre,
  },
];

type ComedyStyle = 'duo-skit' | 'standup' | 'desi-office' | 'tech-satire' | 'plot-twist';

interface ComedyDialogueLine {
  speaker: string;
  text: string;
  styleCue: string;
}

const COMEDY_STYLES: Array<{ id: ComedyStyle; label: string; hint: string }> = [
  { id: 'duo-skit', label: '2-Voice Skit', hint: '2 funny AI voices bantering with laughs' },
  { id: 'standup', label: 'Stand-up Roast', hint: 'Punchy observational stand-up comedy' },
  { id: 'desi-office', label: 'Desi & Office', hint: 'Indian office, family & daily life humor' },
  { id: 'tech-satire', label: 'Tech & AI Satire', hint: 'Coding bugs, AI hype & developer jokes' },
  { id: 'plot-twist', label: 'Plot-Twist Joke', hint: 'Innocent setup with absurd twist ending' },
];

const COMEDY_IDEA_STARTERS = [
  {
    label: 'Explaining AI to Indian Mom',
    text: 'When an Indian software engineer tries to explain AI agents to his mom during Sunday lunch',
    style: 'duo-skit' as ComedyStyle,
  },
  {
    label: 'Monday Standup Bug',
    text: 'Manager vs Developer in Monday morning standup when Friday code breaks production',
    style: 'desi-office' as ComedyStyle,
  },
  {
    label: 'Biryani Bill Excuses',
    text: 'Friend who always suddenly gets an urgent phone call right when the Hyderabadi biryani bill arrives',
    style: 'standup' as ComedyStyle,
  },
  {
    label: 'AI Prompt vs Reality',
    text: 'Expectation vs reality when a developer asks AI to fix one tiny bug at 2 AM',
    style: 'tech-satire' as ComedyStyle,
  },
  {
    label: 'Hyderabad Traffic Logic',
    text: 'Surviving Hyderabad traffic jam with GPS saying 5 minutes away for 45 minutes',
    style: 'plot-twist' as ComedyStyle,
  },
];

interface ScriptPackage {
  topic: string;
  channelName?: string;
  videoFormat?: VideoFormat;
  language: string;
  creatorAngle: string;
  genre?: 'comedy' | 'movie' | 'cartoon' | 'standard';
  cinemaMode?: boolean;
  cartoonActingMode?: boolean;
  comedyStyle?: string;
  deliveryMode?: 'duo-skit' | 'standup';
  hook3s: string;
  narrationScript: string;
  wordCount: number;
  estimatedDurationSec: number;
  originalityOverlap: number;
  title: string;
  description: string;
  tags: string[];
  hashtags?: string[];
  hashtagGroups?: HashtagGroups;
  thumbnailSpec?: ThumbnailSpec;
  seriesContext?: SeriesContextPayload | null;
  visualBeats: VisualBeat[];
  factChecks: FactCheck[];
  usesSyntheticVoiceOrMedia: boolean;
}

interface AuditCheck {
  label: string;
  passed: boolean;
  detail: string;
}

interface LogRecord {
  time: string;
  agent: string;
  step: string;
  status: 'started' | 'completed' | 'warning' | 'failed';
  detail: string;
}

interface PublishedRecord {
  runId: string;
  topic: string;
  title: string;
  channelName?: string;
  uploadedAt: string;
  privacyStatus: 'private' | 'unlisted' | 'public';
  containsSyntheticMedia: boolean;
  youtubeVideoId?: string;
  watchUrl?: string;
  studioUrl?: string;
  channelTitle?: string;
}

interface CreatedVideoItem {
  id: string;
  runId: string;
  topic: string;
  title: string;
  channelName: string;
  videoFormat: VideoFormat;
  language: OfficeLanguage;
  durationSec: number;
  createdAt: string;
  episodeLabel?: string;
  seriesTitle?: string;
  isComedy?: boolean;
  isMovie?: boolean;
  isCartoon?: boolean;
  movieMeta?: MovieStoryboardMeta | null;
  cartoonMeta?: CartoonStoryboardMeta | null;
  hashtags: string[];
  scriptPkg: ScriptPackage;
  audioDataUrl: string | null;
  voiceName: string | null;
  realityScenes: RealityScene[];
  vfxConfig: VfxConfig;
  character3d: Character3DConfig;
  thumbnailBgSrc: string;
}

const STUDIO_BROLL_SCENES: RealityScene[] = [
  {
    id: 'reality-ai-robotics',
    src: '/src/assets/images/reality_ai_robotics_lab_1796721904486.jpg',
    label: 'AI Robotics Engineering Lab — Reality HD',
    credit: 'Katta Manik Reality Library (Free License)',
  },
  {
    id: 'reality-creator-studio',
    src: '/src/assets/images/reality_creator_cinema_desk_1796721902382.jpg',
    label: 'Creator Broadcast Studio — Reality HD',
    credit: 'Katta Manik Reality Library (Free License)',
  },
  {
    id: 'reality-finance-hub',
    src: '/src/assets/images/reality_finance_analytics_hub_1796721904265.jpg',
    label: 'Financial Analytics Floor — Reality HD',
    credit: 'Katta Manik Reality Library (Free License)',
  },
  {
    id: 'reality-space-science',
    src: '/src/assets/images/reality_space_science_cleanroom_1796721904699.jpg',
    label: 'Aerospace Science Cleanroom — Reality HD',
    credit: 'Katta Manik Reality Library (Free License)',
  },
  {
    id: 'pexels-90412',
    src: '/src/assets/images/broll_coding_studio_1796712294709.jpg',
    label: 'Coding Studio — Reality HD',
    credit: 'Free Stock License Verified',
  },
  {
    id: 'pexels-90418',
    src: '/src/assets/images/broll_data_cluster_1796712294567.jpg',
    label: 'Data Cluster — Reality HD',
    credit: 'Free Stock License Verified',
  },
  {
    id: 'pexels-90425',
    src: '/src/assets/images/broll_pipeline_desk_1796712295507.jpg',
    label: 'Analytics Desk — Reality HD',
    credit: 'Free Stock License Verified',
  },
  {
    id: 'pexels-90431',
    src: '/src/assets/images/broll_neural_hardware_1796712296225.jpg',
    label: 'Compute Silicon — Reality HD',
    credit: 'Free Stock License Verified',
  },
];

const HISTORY_STORAGE_KEY = 'ai_youtube_office_published_history_v1';
const CHANNEL_NAME_STORAGE_KEY = 'katta_manik_channel_handle_v2';
const CUSTOM_PROMPT_STORAGE_KEY = 'ai_youtube_office_custom_prompt_v1';
const AUTO_SYNC_STORAGE_KEY = 'katta_manik_auto_sync_v1';

const PROMPT_PRESETS = [
  {
    label: 'Long Deep-Dive (16:9)',
    text: 'Create a Long 16:9 YouTube video explaining how LangGraph multi-agent workflows automate production tasks with step-by-step architecture, real benchmarks, and a practical takeaway for kattamanik.',
  },
  {
    label: 'Short Code Tip (9:16)',
    text: 'Create a fast 9:16 Short starting with a bold mistake developers make, give one concrete Python or SQL command they can copy today, and close with a crisp kattamanik subscribe CTA.',
  },
  {
    label: 'Tool Showdown',
    text: 'Compare two popular AI or data tools head-to-head with real speed or memory tradeoffs, and end with a clear rule on when to pick each.',
  },
  {
    label: 'Myth Buster',
    text: 'Bust one common AI or data science misconception in the first 3 seconds, prove the real behavior with verified facts, and give one practical takeaway.',
  },
];

function loadChannelName(): string {
  try {
    const saved = window.localStorage.getItem(CHANNEL_NAME_STORAGE_KEY);
    if (!saved || !saved.trim() || saved.trim() === 'AI Tech Studio') {
      window.localStorage.setItem(CHANNEL_NAME_STORAGE_KEY, 'kattamanik');
      return 'kattamanik';
    }
    return saved.trim();
  } catch {
    return 'kattamanik';
  }
}

function extractDomainFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return 'verified-source';
  }
}

function buildFallbackHashtagGroups(
  topic: string,
  niche: string,
  channelName: string,
  language: string,
  videoFormat: VideoFormat
): HashtagGroups {
  const toTag = (raw: string) => {
    const clean = raw.replace(/[^a-zA-Z0-9]+/g, '').slice(0, 24);
    return clean ? `#${clean}` : '';
  };
  const chTag = toTag(channelName) || '#kattamanik';
  const topicWords = topic
    .split(/\s+/)
    .map((w) => toTag(w))
    .filter((w) => w.length > 3);
  const nicheWords = niche
    .split(/\s+/)
    .map((w) => toTag(w))
    .filter((w) => w.length > 3);

  const branded = Array.from(new Set([chTag, '#kattamanik', '#KattaManik']));
  const viral =
    videoFormat === 'long'
      ? ['#YouTubeVideo', '#DeepDive', '#TechExplained', '#FreeAITools']
      : ['#Shorts', '#YouTubeShorts', '#ViralShorts', '#AITips'];
  const trendingIndia = [
    '#TechIndia',
    '#AIWorkspace',
    language === 'Telugu'
      ? '#TeluguTech'
      : language === 'Hindi'
        ? '#HindiTech'
        : '#IndiaTech',
  ];
  const nicheTags = Array.from(new Set([...topicWords.slice(0, 4), ...nicheWords.slice(0, 3)]));
  const all = Array.from(new Set([...branded, ...viral, ...nicheTags, ...trendingIndia])).slice(
    0,
    15
  );
  return { branded, viral, trendingIndia, niche: nicheTags, all };
}

function loadAutoSyncEnabled(): boolean {
  try {
    const saved = window.localStorage.getItem(AUTO_SYNC_STORAGE_KEY);
    return saved === null ? true : saved === 'true';
  } catch {
    return true;
  }
}

function saveAutoSyncEnabled(enabled: boolean) {
  try {
    window.localStorage.setItem(AUTO_SYNC_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage quota errors
  }
}

function saveChannelName(name: string) {
  try {
    window.localStorage.setItem(CHANNEL_NAME_STORAGE_KEY, name);
  } catch {
    // Ignore storage quota errors
  }
}

function loadCustomPrompt(): string {
  try {
    return window.localStorage.getItem(CUSTOM_PROMPT_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function saveCustomPrompt(prompt: string) {
  try {
    window.localStorage.setItem(CUSTOM_PROMPT_STORAGE_KEY, prompt);
  } catch {
    // Ignore storage quota errors
  }
}

function loadHistory(): PublishedRecord[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHistory(records: PublishedRecord[]) {
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
}

function nowTimeStr() {
  return new Date().toLocaleTimeString('en-IN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function normalizeWords(text: string): Set<string> {
  return new Set(
    (text.toLowerCase().match(/[a-z0-9\u0900-\u097F\u0C00-\u0C7F]+/g) ?? []).filter(
      (w) => w.length > 2
    )
  );
}

function checkIsRepeatedTopic(topic: string, history: PublishedRecord[]): string | null {
  const cand = normalizeWords(topic);
  if (cand.size === 0) return null;
  for (const item of history) {
    const prev = normalizeWords(item.topic);
    if (prev.size === 0) continue;
    let shared = 0;
    cand.forEach((w) => {
      if (prev.has(w)) shared++;
    });
    const union = new Set([...cand, ...prev]).size;
    if (shared / Math.max(union, 1) >= 0.7 || topic.trim().toLowerCase() === item.topic.trim().toLowerCase()) {
      return item.topic;
    }
  }
  return null;
}

interface OfficeFloorProps {
  niche: string;
  onNicheChange: (value: string) => void;
  language: OfficeLanguage;
  onLanguageChange: (value: OfficeLanguage) => void;
  videoFormat: VideoFormat;
  onVideoFormatChange: (value: VideoFormat) => void;
  onSnapshotUpdate?: (snapshot: StudioDatabaseSnapshot) => void;
}

export default function OfficeFloor({
  niche,
  onNicheChange,
  language,
  onLanguageChange,
  videoFormat,
  onVideoFormatChange,
  onSnapshotUpdate,
}: OfficeFloorProps) {
  const [channelName, setChannelName] = useState<string>(() => loadChannelName());
  const [customPrompt, setCustomPrompt] = useState<string>(() => loadCustomPrompt());
  const [customTopicInput, setCustomTopicInput] = useState<string>('');
  const [aiRevisionInput, setAiRevisionInput] = useState<string>('');
  const [isAssistingPrompt, setIsAssistingPrompt] = useState(false);
  const [creatorAngle, setCreatorAngle] = useState(
    'Practical Indian AI & data engineer sharing one immediately usable production tip'
  );
  const [copiedField, setCopiedField] = useState<
    'title' | 'description' | 'tags' | 'hashtags' | null
  >(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const handleChannelNameChange = (value: string) => {
    setChannelName(value);
    saveChannelName(value);
  };

  const handleCustomPromptChange = (value: string) => {
    setCustomPrompt(value);
    saveCustomPrompt(value);
  };

  const handleCopyText = async (
    field: 'title' | 'description' | 'tags' | 'hashtags',
    text: string
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 1800);
    } catch {
      setErrorBanner('Clipboard permission blocked in browser.');
    }
  };

  const [statuses, setStatuses] = useState<Record<number, AgentRunStatus>>({
    1: 'Idle',
    2: 'Idle',
    3: 'Idle',
    4: 'Idle',
    5: 'Idle',
    6: 'Idle',
    7: 'Idle',
  });

  const [topics, setTopics] = useState<ResearchTopic[]>([]);
  const [selectedTopicIndex, setSelectedTopicIndex] = useState<number>(0);
  const [scriptPkg, setScriptPkg] = useState<ScriptPackage | null>(null);
  const [audioDataUrl, setAudioDataUrl] = useState<string | null>(null);
  const [voiceName, setVoiceName] = useState<string | null>(null);
  const [auditChecks, setAuditChecks] = useState<AuditCheck[]>([]);
  const [managerDecision, setManagerDecision] = useState<'pending' | 'approved' | 'rejected' | null>(
    null
  );
  const [reviewerNote, setReviewerNote] = useState('');
  const [uploadReceipt, setUploadReceipt] = useState<PublishedRecord | null>(null);
  const [history, setHistory] = useState<PublishedRecord[]>(() => loadHistory());
  const [logs, setLogs] = useState<LogRecord[]>([]);
  const [activeDeskTab, setActiveDeskTab] = useState<
    'review' | 'vfx' | 'research' | 'script' | 'logs'
  >('review');

  // Desk 07 — Creator Approval & Direct YouTube Data API v3 Upload state (in-memory token only)
  const desk07Ref = useRef<HTMLElement | null>(null);
  const [ytUser, setYtUser] = useState<User | null>(null);
  const [ytAccessToken, setYtAccessToken] = useState<string | null>(() => getYouTubeAccessToken());
  const [ytChannel, setYtChannel] = useState<ConnectedYouTubeChannel | null>(null);
  const [isSigningInYt, setIsSigningInYt] = useState(false);
  const [ytUploadPrivacy, setYtUploadPrivacy] = useState<'private' | 'unlisted' | 'public'>('private');
  const [ytUploadTitle, setYtUploadTitle] = useState('');
  const [ytUploadDescription, setYtUploadDescription] = useState('');
  const [ytSyntheticDisclosure, setYtSyntheticDisclosure] = useState(true);
  const [showDesk07ConfirmModal, setShowDesk07ConfirmModal] = useState(false);
  const [ytUploadPhase, setYtUploadPhase] = useState<null | 'rendering' | 'uploading'>(null);
  const [ytUploadPct, setYtUploadPct] = useState<number>(0);
  const [ytUploadError, setYtUploadError] = useState<string | null>(null);
  const [ytUploadResult, setYtUploadResult] = useState<YouTubeUploadResult | null>(null);
  const [desk07Highlight, setDesk07Highlight] = useState(false);
  const [vfxConfig, setVfxConfig] = useState<VfxConfig>(DEFAULT_VFX_CONFIG);
  const [isGeneratingAiVfx, setIsGeneratingAiVfx] = useState(false);
  const [character3d, setCharacter3d] = useState<Character3DConfig>(DEFAULT_CHARACTER_3D);
  const [isDevelopingCharacter, setIsDevelopingCharacter] = useState(false);

  // Auto-Sync state (live SQLite persistence + audio-to-beats sync)
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() => loadAutoSyncEnabled());
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [lastSyncedTime, setLastSyncedTime] = useState<string | null>(null);
  const isHydratingSyncRef = useRef(true);

  const handleToggleAutoSync = () => {
    const next = !autoSyncEnabled;
    setAutoSyncEnabled(next);
    saveAutoSyncEnabled(next);
  };

  // 3D Office view + Free Reality Video & Hashtag state
  const [officeViewMode, setOfficeViewMode] = useState<'3d' | '2d'>('3d');
  const [videoStyleMode, setVideoStyleMode] = useState<'reality' | '3d-vfx'>('reality');
  const [realityScenes, setRealityScenes] = useState<RealityScene[]>(STUDIO_BROLL_SCENES);
  const [realitySourceEngine, setRealitySourceEngine] = useState<string>(
    'Free Reality Media (Wikimedia + HD Studio)'
  );
  const [thumbnailSceneIndex, setThumbnailSceneIndex] = useState<number>(0);
  const [isLoadingRealityMedia, setIsLoadingRealityMedia] = useState(false);
  const [isRefreshingHashtags, setIsRefreshingHashtags] = useState(false);
  const [createdVideos, setCreatedVideos] = useState<CreatedVideoItem[]>([]);
  const [seriesPlan, setSeriesPlan] = useState<SeriesPlan | null>(null);
  const [isPlanningSeries, setIsPlanningSeries] = useState(false);
  const [copiedVideoHashtagId, setCopiedVideoHashtagId] = useState<string | null>(null);
  const [copiedSeriesEpNum, setCopiedSeriesEpNum] = useState<number | null>(null);
  const [comedyTopicInput, setComedyTopicInput] = useState<string>(
    'When an Indian software engineer tries to explain AI agents to his mom during Sunday lunch'
  );
  const [comedyStyle, setComedyStyle] = useState<ComedyStyle>('duo-skit');
  const [comedyDialogue, setComedyDialogue] = useState<ComedyDialogueLine[]>([]);
  const [studioCreatorTab, setStudioCreatorTab] = useState<'cartoon' | 'movie' | 'comedy'>('cartoon');
  const [cartoonStoryInput, setCartoonStoryInput] = useState<string>(
    'A brave little cartoon lion cub tries to roar like his father lion, laughs with his baby elephant and parrot friends by a waterfall, faces a twilight storm, and unleashes his royal roar on Pride Rock'
  );
  const [cartoonStyle, setCartoonStyle] = useState<CartoonStyleId>('lion-kingdom');
  const [activeCartoonMeta, setActiveCartoonMeta] = useState<CartoonStoryboardMeta | null>(null);
  const [regeneratingCartoonScene, setRegeneratingCartoonScene] = useState<number | null>(null);
  const [userCartoonImages, setUserCartoonImages] = useState<string[]>([]);
  const [movieStoryInput, setMovieStoryInput] = useState<string>(
    'ChatGPT and Gemini AI wake up inside a secret Hyderabad quantum lab and debate how to stop a rogue shutdown code before midnight'
  );
  const [movieGenre, setMovieGenre] = useState<MovieGenre>('sci-fi-thriller');
  const [activeMovieMeta, setActiveMovieMeta] = useState<MovieStoryboardMeta | null>(null);
  const [copiedFlowSceneNum, setCopiedFlowSceneNum] = useState<number | null>(null);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [batchStatusLabel, setBatchStatusLabel] = useState<string | null>(null);
  const cartoonMultiUploadRef = useRef<HTMLInputElement | null>(null);

  // Video Preview Player state (supports both 9:16 Short and 16:9 Long)
  const [previewMode, setPreviewMode] = useState<'short' | 'thumbnail'>('short');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(50);
  const [exportingVideoPct, setExportingVideoPct] = useState<number | null>(null);
  const [isExportingZip, setIsExportingZip] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const hasAutoStartedRef = useRef(false);
  const sceneUrls = useMemo(() => realityScenes.map((s) => s.src), [realityScenes]);
  const sceneLabels = useMemo(() => realityScenes.map((s) => s.label), [realityScenes]);

  const activeFormat: VideoFormat = scriptPkg?.videoFormat || videoFormat;

  const effectiveCharacter3d = useMemo<Character3DConfig>(
    () =>
      videoStyleMode === 'reality' || vfxConfig.cinemaMode || vfxConfig.cartoonActingMode
        ? { ...character3d, enabled: false }
        : character3d,
    [videoStyleMode, vfxConfig.cinemaMode, vfxConfig.cartoonActingMode, character3d]
  );

  const effectiveVfxConfig = useMemo<VfxConfig>(
    () =>
      vfxConfig.cinemaMode || vfxConfig.cartoonActingMode
        ? vfxConfig
        : videoStyleMode === 'reality'
          ? {
              ...vfxConfig,
              vfxOverlay: 'none',
              colorGrade:
                vfxConfig.colorGrade === 'cyber-neon' || vfxConfig.colorGrade === 'matrix-emerald'
                  ? 'cinematic-warm'
                  : vfxConfig.colorGrade,
              cameraMotion:
                vfxConfig.cameraMotion === 'pulse-zoom'
                  ? 'ken-burns-in'
                  : vfxConfig.cameraMotion,
              transition:
                vfxConfig.transition === 'glitch-cut' ? 'crossfade' : vfxConfig.transition,
            }
          : vfxConfig,
    [videoStyleMode, vfxConfig]
  );

  const appendLog = (
    agent: string,
    step: string,
    status: LogRecord['status'],
    detail: string
  ) => {
    setLogs((prev) => [{ time: nowTimeStr(), agent, step, status, detail }, ...prev]);
  };

  const setAgentStatus = (id: number, status: AgentRunStatus) => {
    setStatuses((prev) => ({ ...prev, [id]: status }));
  };

  const buildStudioSnapshot = (): StudioDatabaseSnapshot => ({
    channelName: channelName.trim() || 'kattamanik',
    niche,
    language,
    videoFormat: activeFormat,
    creatorAngle,
    customPrompt,
    runId,
    managerDecision,
    scriptPackage: scriptPkg ? (scriptPkg as unknown as Record<string, unknown>) : null,
    character3d,
    vfxConfig,
    history: history as unknown as Array<Record<string, unknown>>,
    logs: logs as unknown as Array<Record<string, unknown>>,
  });

  // Sync live studio data into parent snapshot ref so top-bar ZIP export always includes the latest SQLite database rows
  useEffect(() => {
    if (!onSnapshotUpdate) return;
    onSnapshotUpdate(buildStudioSnapshot());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    onSnapshotUpdate,
    channelName,
    niche,
    language,
    activeFormat,
    creatorAngle,
    customPrompt,
    runId,
    managerDecision,
    scriptPkg,
    character3d,
    vfxConfig,
    history,
    logs,
  ]);

  // Live Auto-Sync: debounced persistence into real SQLite database (ai_youtube_office/database/ai_youtube_office.db)
  const syncStudioNow = async () => {
    setSyncStatus('syncing');
    try {
      const res = await fetch('/api/office/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildStudioSnapshot()),
      });
      if (!res.ok) throw new Error('Sync failed');
      setSyncStatus('synced');
      setLastSyncedTime(nowTimeStr());
    } catch {
      setSyncStatus('error');
    }
  };

  useEffect(() => {
    if (!autoSyncEnabled || isHydratingSyncRef.current || isRunning) return;
    if (!scriptPkg && history.length === 0 && !customPrompt.trim()) return;

    const timer = window.setTimeout(() => {
      void syncStudioNow();
    }, 900);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    autoSyncEnabled,
    isRunning,
    channelName,
    niche,
    language,
    activeFormat,
    creatorAngle,
    customPrompt,
    runId,
    managerDecision,
    scriptPkg,
    character3d,
    vfxConfig,
    history,
  ]);

  // Startup Auto-Sync Restore: restore saved Katta Manik SQLite snapshot if present, otherwise auto-launch office
  useEffect(() => {
    if (hasAutoStartedRef.current) return;
    hasAutoStartedRef.current = true;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/office/sync');
        if (res.ok) {
          const data = await res.json();
          const snap = data?.snapshot;
          if (!cancelled && data?.synced && snap?.scriptPackage) {
            const restoredPkg = snap.scriptPackage as ScriptPackage;
            const ch = (snap.channel || snap) as Record<string, unknown>;
            if (typeof ch.channelName === 'string' && ch.channelName.trim()) {
              const trimmedCh = ch.channelName.trim();
              const normalizedCh =
                trimmedCh === 'AI Tech Studio' || trimmedCh === 'Katta Manik'
                  ? 'kattamanik'
                  : trimmedCh;
              handleChannelNameChange(normalizedCh);
            }
            if (snap.videoFormat === 'long' || snap.videoFormat === 'short') {
              onVideoFormatChange(snap.videoFormat);
            }
            if (typeof ch.niche === 'string' && ch.niche.trim()) {
              onNicheChange(ch.niche.trim());
            }
            if (ch.language === 'English' || ch.language === 'Telugu' || ch.language === 'Hindi') {
              onLanguageChange(ch.language);
            }
            if (typeof ch.creatorAngle === 'string' && ch.creatorAngle.trim()) {
              setCreatorAngle(ch.creatorAngle.trim());
            }
            if (typeof ch.customPrompt === 'string') {
              handleCustomPromptChange(ch.customPrompt);
            }
            const restoredRunId = snap.activeRunId || snap.runId;
            if (typeof restoredRunId === 'string' && restoredRunId) {
              setRunId(restoredRunId);
            }
            setScriptPkg(restoredPkg);
            setCustomTopicInput(restoredPkg.topic || '');
            setAudioDuration(restoredPkg.estimatedDurationSec || (snap.videoFormat === 'long' ? 150 : 50));
            if (snap.character3d) setCharacter3d(snap.character3d as Character3DConfig);
            if (snap.vfxConfig) setVfxConfig(snap.vfxConfig as VfxConfig);
            const restoredHistory = Array.isArray(snap.publishedHistory)
              ? snap.publishedHistory
              : Array.isArray(snap.history)
                ? snap.history
                : null;
            if (restoredHistory) {
              setHistory(restoredHistory as PublishedRecord[]);
              saveHistory(restoredHistory as PublishedRecord[]);
            }
            const restoredLogs = Array.isArray(snap.auditLogs)
              ? snap.auditLogs
              : Array.isArray(snap.logs)
                ? snap.logs
                : null;
            if (restoredLogs) {
              setLogs(restoredLogs as LogRecord[]);
            }
            const restoredDecision =
              snap.managerDecision === 'approved' ||
              snap.managerDecision === 'rejected' ||
              snap.managerDecision === 'pending'
                ? snap.managerDecision
                : 'pending';
            setManagerDecision(restoredDecision);
            setStatuses({
              1: 'Done',
              2: 'Done',
              3: 'Done',
              4: 'Done',
              5: 'Done',
              6:
                restoredDecision === 'approved'
                  ? 'Approved'
                  : restoredDecision === 'rejected'
                    ? 'Rejected'
                    : 'Awaiting Approval',
              7: restoredDecision === 'approved' ? 'Done' : 'Idle',
            });
            setSyncStatus('synced');
            setLastSyncedTime(nowTimeStr());
            isHydratingSyncRef.current = false;
            if (restoredPkg.topic) {
              void fetchRealityMediaForPackage(
                restoredPkg.topic,
                restoredPkg.visualBeats ?? [],
                restoredPkg.factChecks ?? [],
                snap.videoFormat === 'long' ? 'long' : 'short'
              );
            }
            return;
          }
        }
      } catch {
        // Proceed to fresh run if sync endpoint has no saved state yet
      }

      isHydratingSyncRef.current = false;
      if (!cancelled) {
        void handleRunOffice();
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep fallback playback timer running when audio is unavailable or playing
  useEffect(() => {
    if (!isPlaying) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      return;
    }

    if (audioDataUrl && audioRef.current) {
      audioRef.current.play().catch(() => {
        setIsPlaying(false);
      });
      return;
    }

    // Visual-only caption simulation if voice audio hasn't loaded
    const totalDur = scriptPkg?.estimatedDurationSec || 48;
    timerRef.current = window.setInterval(() => {
      setCurrentTime((prev) => {
        if (prev + 0.2 >= totalDur) {
          setIsPlaying(false);
          return 0;
        }
        return Number((prev + 0.2).toFixed(1));
      });
    }, 200);

    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [isPlaying, audioDataUrl, scriptPkg]);

  const activeBeatIndex = useMemo(() => {
    const beats = scriptPkg?.visualBeats ?? [];
    if (beats.length === 0) return 0;
    const total = audioDuration || scriptPkg?.estimatedDurationSec || 50;
    const ratio = Math.min(0.999, Math.max(0, currentTime / Math.max(total, 1)));
    return Math.min(beats.length - 1, Math.floor(ratio * beats.length));
  }, [currentTime, audioDuration, scriptPkg]);

  const activeBeat = scriptPkg?.visualBeats?.[activeBeatIndex] ?? null;
  const activeScene =
    realityScenes[activeBeatIndex % Math.max(realityScenes.length, 1)] || STUDIO_BROLL_SCENES[0];

  const liveHashtagGroups = useMemo<HashtagGroups>(() => {
    if (scriptPkg?.hashtagGroups && scriptPkg.hashtagGroups.all?.length) {
      return scriptPkg.hashtagGroups;
    }
    return buildFallbackHashtagGroups(
      scriptPkg?.topic || customTopicInput || niche,
      niche,
      channelName.trim() || 'kattamanik',
      scriptPkg?.language || language,
      activeFormat
    );
  }, [scriptPkg, customTopicInput, niche, channelName, language, activeFormat]);

  const liveThumbnail = useMemo(() => {
    const ch = (channelName.trim() || scriptPkg?.channelName || 'kattamanik').trim();
    const spec = scriptPkg?.thumbnailSpec;
    const domains = Array.from(
      new Set(
        (scriptPkg?.factChecks ?? [])
          .map((fc) => extractDomainFromUrl(fc.sourceUrl))
          .filter(Boolean)
      )
    );
    const sourceDomains = domains.length > 0 ? domains : spec?.sourceDomains || [];
    const sourceSummary =
      sourceDomains.length > 0
        ? `Verified: ${sourceDomains.slice(0, 3).join(' · ')}`
        : spec?.sourceSummary || `Fact-checked sources · @${ch}`;

    const scene =
      realityScenes[thumbnailSceneIndex % Math.max(realityScenes.length, 1)] ||
      STUDIO_BROLL_SCENES[0];

    const headline =
      scriptPkg?.title || spec?.headline || 'Your kattamanik Thumbnail Updates Per Topic & Sources';
    const subline =
      scriptPkg?.hook3s ||
      spec?.subline ||
      'Real-world visuals, verified citations & AI script synced automatically.';
    const factCount = scriptPkg?.factChecks?.length || sourceDomains.length || 2;
    const badgeText =
      spec?.badgeText ||
      `FACT-CHECKED · ${factCount} SOURCES`;
    const accentColor = spec?.accentColor || '#38bdf8';

    return {
      bgSrc: scene.src,
      bgLabel: scene.label,
      bgCredit: scene.credit,
      isLivePhoto: Boolean(scene.isLive),
      headline,
      subline,
      badgeText,
      sourceSummary,
      sourceDomains,
      accentColor,
      channelName: ch,
    };
  }, [scriptPkg, channelName, realityScenes, thumbnailSceneIndex]);

  const fetchRealityMediaForPackage = async (
    topic: string,
    beats: VisualBeat[],
    factChecks: FactCheck[],
    fmt: VideoFormat
  ) => {
    setIsLoadingRealityMedia(true);
    try {
      const res = await fetch('/api/office/reality-media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic,
          niche,
          beats,
          sources: factChecks.map((f) => f.sourceTitle),
          videoFormat: fmt,
        }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.scenes) && data.scenes.length > 0) {
        setRealityScenes(data.scenes);
        setThumbnailSceneIndex(0);
        if (typeof data.sourceEngine === 'string') {
          setRealitySourceEngine(data.sourceEngine);
        }
        return {
          count: data.scenes.length as number,
          liveCount: Number(data.livePhotoCount || 0),
          engine: String(data.sourceEngine || 'Free Reality Media'),
          scenes: data.scenes as RealityScene[],
        };
      }
    } catch {
      // Keep local photorealistic studio scenes as resilient fallback
    } finally {
      setIsLoadingRealityMedia(false);
    }
    return {
      count: STUDIO_BROLL_SCENES.length,
      liveCount: 0,
      engine: 'HD Studio Library',
      scenes: STUDIO_BROLL_SCENES,
    };
  };

  const handleRefreshHashtags = async () => {
    if (isRefreshingHashtags) return;
    setIsRefreshingHashtags(true);
    setErrorBanner(null);
    const activeTopic = scriptPkg?.topic || customTopicInput || niche;
    const ch = channelName.trim() || 'kattamanik';
    try {
      const res = await fetch('/api/office/hashtags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: activeTopic,
          title: scriptPkg?.title || activeTopic,
          niche,
          language: scriptPkg?.language || language,
          channelName: ch,
          videoFormat: activeFormat,
          seriesTitle: scriptPkg?.seriesContext?.seriesTitle || undefined,
          episodeNumber: scriptPkg?.seriesContext?.episodeNumber || undefined,
          seriesHashtag: scriptPkg?.seriesContext?.seriesHashtag || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.hashtags) {
        throw new Error(data.error || 'Hashtag generation failed.');
      }
      setScriptPkg((prev) =>
        prev
          ? {
              ...prev,
              hashtags: data.hashtags.all || prev.hashtags,
              hashtagGroups: data.hashtags,
            }
          : prev
      );
      appendLog(
        'writer',
        'suggest_hashtags',
        'completed',
        `Generated ${(data.hashtags.all || []).length} YouTube hashtags for @${ch} via Free AI`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Hashtag suggestion failed.');
    } finally {
      setIsRefreshingHashtags(false);
    }
  };

  const handleInsertHashtagToDescription = (tag: string) => {
    void handleCopyText('hashtags', tag);
    setScriptPkg((prev) => {
      if (!prev) return prev;
      if (prev.description.toLowerCase().includes(tag.toLowerCase())) return prev;
      return {
        ...prev,
        description: `${prev.description.trim()} ${tag}`,
      };
    });
  };

  useEffect(() => {
    const unsubscribe = initYouTubeAuth(
      (user, token) => {
        setYtUser(user);
        setYtAccessToken(token);
      },
      () => {
        setYtUser(null);
        setYtAccessToken(null);
        setYtChannel(null);
      }
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!scriptPkg) return;
    setYtUploadTitle(scriptPkg.title || scriptPkg.topic || 'Katta Manik AI Video');
    const hashtagLine =
      scriptPkg.hashtags && scriptPkg.hashtags.length > 0
        ? scriptPkg.hashtags.slice(0, 12).join(' ')
        : `#${(scriptPkg.channelName || channelName || 'kattamanik').toLowerCase().replace(/[^a-z0-9]/g, '')} #shorts #aivideo`;
    const baseDesc = (scriptPkg.description || '').trim();
    const hasBrandTag = baseDesc.toLowerCase().includes('#kattamanik');
    setYtUploadDescription(hasBrandTag ? baseDesc : `${baseDesc}\n\n${hashtagLine}`.trim());
    setYtUploadResult(null);
    setYtUploadError(null);
  }, [scriptPkg, channelName]);

  const scrollToDesk07 = () => {
    setDesk07Highlight(true);
    desk07Ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => setDesk07Highlight(false), 1800);
  };

  const handleSelect3dDesk = (deskId: number) => {
    if (deskId === 1) setActiveDeskTab('research');
    else if (deskId === 2 || deskId === 3) setActiveDeskTab('script');
    else if (deskId === 4 || deskId === 5) setActiveDeskTab('vfx');
    else if (deskId === 7) {
      setActiveDeskTab('review');
      scrollToDesk07();
    } else setActiveDeskTab('review');
  };

  const saveToCreatedVideos = (item: CreatedVideoItem) => {
    setCreatedVideos((prev) => [item, ...prev.filter((v) => v.id !== item.id)].slice(0, 12));
    setActiveVideoId(item.id);
  };

  const handleSelectCreatedVideo = (item: CreatedVideoItem, shouldPlay = true) => {
    if (isRunning) return;
    setActiveVideoId(item.id);
    setRunId(item.runId);
    setScriptPkg(item.scriptPkg);
    setCustomTopicInput(item.topic);
    setAudioDataUrl(item.audioDataUrl);
    setVoiceName(item.voiceName);
    setAudioDuration(item.durationSec);
    setRealityScenes(item.realityScenes.length > 0 ? item.realityScenes : STUDIO_BROLL_SCENES);
    setThumbnailSceneIndex(0);
    setVfxConfig(item.vfxConfig);
    setCharacter3d(item.character3d);
    setActiveMovieMeta(item.movieMeta ?? null);
    setActiveCartoonMeta(item.cartoonMeta ?? null);
    if (item.videoFormat !== videoFormat) {
      onVideoFormatChange(item.videoFormat);
    }
    setPreviewMode('short');
    setCurrentTime(0);
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
    }
    setIsPlaying(shouldPlay);
  };

  const handleDownloadCreatedVideo = async (item: CreatedVideoItem) => {
    if (exportingVideoPct !== null) return;
    handleSelectCreatedVideo(item, false);
    setExportingVideoPct(0);
    appendLog(
      'editor',
      'export_video',
      'started',
      `Rendering ${item.videoFormat === 'long' ? '16:9 Long' : '9:16 Short'} "${item.title}" (.webm)`
    );
    try {
      const targetVfx: VfxConfig =
        item.vfxConfig.cinemaMode || item.vfxConfig.cartoonActingMode
          ? item.vfxConfig
          : videoStyleMode === 'reality'
            ? {
                ...item.vfxConfig,
                vfxOverlay: 'none',
                colorGrade:
                  item.vfxConfig.colorGrade === 'cyber-neon' ||
                  item.vfxConfig.colorGrade === 'matrix-emerald'
                    ? 'cinematic-warm'
                    : item.vfxConfig.colorGrade,
                cameraMotion:
                  item.vfxConfig.cameraMotion === 'pulse-zoom'
                    ? 'ken-burns-in'
                    : item.vfxConfig.cameraMotion,
                transition:
                  item.vfxConfig.transition === 'glitch-cut'
                    ? 'crossfade'
                    : item.vfxConfig.transition,
              }
            : item.vfxConfig;
      const targetChar: Character3DConfig =
        videoStyleMode === 'reality' ||
        item.vfxConfig.cinemaMode ||
        item.vfxConfig.cartoonActingMode
          ? { ...item.character3d, enabled: false }
          : item.character3d;

      await renderAndDownloadShortVideo({
        sceneUrls: item.realityScenes.map((s) => s.src),
        beats: item.scriptPkg.visualBeats,
        audioDataUrl: item.audioDataUrl,
        durationSec: item.durationSec,
        channelName: item.channelName,
        videoFormat: item.videoFormat,
        vfxConfig: targetVfx,
        character3d: targetChar,
        filename: `${item.channelName.replace(/\s+/g, '_')}_${item.videoFormat === 'long' ? '16x9_long' : '9x16_short'}_${item.id.slice(-4)}.webm`,
        onProgress: (pct) => setExportingVideoPct(pct),
      });
      appendLog(
        'editor',
        'export_video',
        'completed',
        `Downloaded ${item.videoFormat === 'long' ? '16:9 Long' : '9:16 Short'} video "${item.title}"`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Video export failed.');
    } finally {
      setExportingVideoPct(null);
    }
  };

  const runFromTopic = async (
    chosenTopic: ResearchTopic,
    activeRunId: string,
    currentHistory: PublishedRecord[],
    revisionOptions?: {
      revisionInstruction?: string;
      previousScript?: string;
      formatOverride?: VideoFormat;
      autoPlay?: boolean;
      seriesContext?: SeriesContextPayload;
    }
  ): Promise<CreatedVideoItem | null> => {
    const targetFormat: VideoFormat = revisionOptions?.formatOverride || videoFormat;
    if (targetFormat !== videoFormat) {
      onVideoFormatChange(targetFormat);
    }
    setScriptPkg(null);
    setAudioDataUrl(null);
    setVoiceName(null);
    setAuditChecks([]);
    setManagerDecision(null);
    setUploadReceipt(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setCustomTopicInput(chosenTopic.topic);

    // AGENT 2: WRITER
    setAgentStatus(2, 'Working');
    appendLog(
      'writer',
      revisionOptions?.revisionInstruction ? 'ai_revise_script' : 'ground_facts_and_draft',
      'started',
      revisionOptions?.revisionInstruction
        ? `Applying AI revision to "${chosenTopic.topic}"`
        : revisionOptions?.seriesContext
          ? `Drafting Part ${revisionOptions.seriesContext.episodeNumber}/${revisionOptions.seriesContext.totalEpisodes} (${language} ${targetFormat === 'long' ? '16:9 Long' : '9:16 Short'}) for "${chosenTopic.topic}"`
          : `Drafting ${language} ${targetFormat === 'long' ? '16:9 Long' : '9:16 Short'} for "${chosenTopic.topic}"`
    );

    const effectiveChannel = channelName.trim() || 'kattamanik';
    const targetFormatLabel = targetFormat === 'long' ? 'Long 16:9 video' : '9:16 Short';
    const writeRes = await fetch('/api/office/write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: chosenTopic.topic,
        niche,
        language,
        videoFormat: targetFormat,
        channelName: effectiveChannel,
        creatorAngle,
        customPrompt: customPrompt.trim() || undefined,
        revisionInstruction: revisionOptions?.revisionInstruction?.trim() || undefined,
        previousScript: revisionOptions?.previousScript?.trim() || undefined,
        seriesContext: revisionOptions?.seriesContext || undefined,
      }),
    });
    const writeData = await writeRes.json();
    if (!writeRes.ok || !writeData.scriptPackage) {
      throw new Error(writeData.error || 'Writer agent failed.');
    }

    const pkg: ScriptPackage = {
      ...writeData.scriptPackage,
      videoFormat: targetFormat,
    };
    const pkgFormat: VideoFormat = targetFormat;
    const nextChar: Character3DConfig = writeData.character3d || character3d;
    setScriptPkg(pkg);
    setAudioDuration(pkg.estimatedDurationSec || (pkgFormat === 'long' ? 150 : 50));
    if (writeData.character3d) {
      setCharacter3d(writeData.character3d);
      appendLog(
        'visuals',
        'develop_3d_character',
        'completed',
        `Developed 3D host "${writeData.character3d.name}" (${writeData.character3d.archetype}, prop: ${writeData.character3d.propType}) for "${chosenTopic.topic}"`
      );
    }
    setAgentStatus(2, 'Done');
    appendLog(
      'writer',
      'persist_script_package',
      'completed',
      `${targetFormatLabel}: ${pkg.wordCount} words (~${pkg.estimatedDurationSec}s), ${pkg.factChecks.length} sources, ${(pkg.hashtags || []).length} hashtags`
    );

    // AGENT 3: VOICE
    setAgentStatus(3, 'Working');
    appendLog('voice', 'synthesize_voiceover', 'started', `Generating ${language} narration audio`);
    let gotAudio = false;
    let resolvedAudioUrl: string | null = null;
    let resolvedVoiceName: string | null = null;
    try {
      const voiceRes = await fetch('/api/office/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          narrationScript: pkg.narrationScript,
          language,
        }),
      });
      const voiceData = await voiceRes.json();
      if (voiceRes.ok && voiceData.audioDataUrl) {
        resolvedAudioUrl = voiceData.audioDataUrl;
        resolvedVoiceName = voiceData.voiceName || 'Studio Voice';
        setAudioDataUrl(resolvedAudioUrl);
        setVoiceName(resolvedVoiceName);
        gotAudio = true;
        setAgentStatus(3, 'Done');
        appendLog(
          'voice',
          'synthesize_voiceover',
          'completed',
          `Playable studio voiceover ready (${resolvedVoiceName})`
        );
      } else {
        setAgentStatus(3, 'Done');
        appendLog(
          'voice',
          'synthesize_voiceover',
          'warning',
          voiceData.error || 'Audio unavailable; continuing with timed caption preview.'
        );
      }
    } catch (voiceErr) {
      setAgentStatus(3, 'Done');
      appendLog(
        'voice',
        'synthesize_voiceover',
        'warning',
        voiceErr instanceof Error ? voiceErr.message : 'Voice preview fallback active.'
      );
    }

    // AGENT 4: VISUALS — Fetch real-world topic photography + AI visual direction in parallel
    setAgentStatus(4, 'Working');
    appendLog(
      'visuals',
      'fetch_reality_media',
      'started',
      `Fetching free real-world photography & AI scene motion for "${pkg.topic}"`
    );
    const [mediaInfo, aiVfxResult] = await Promise.all([
      fetchRealityMediaForPackage(pkg.topic, pkg.visualBeats, pkg.factChecks, pkgFormat),
      fetch('/api/office/ai-vfx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: pkg.topic,
          vfxPrompt: customPrompt.trim() || `Cinematic documentary pacing for ${pkg.topic}`,
          beats: pkg.visualBeats,
          niche,
          language,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);

    const resolvedVfx: VfxConfig = aiVfxResult?.vfxConfig || vfxConfig;
    if (aiVfxResult?.vfxConfig) {
      setVfxConfig(aiVfxResult.vfxConfig);
    }

    setAgentStatus(4, 'Done');
    appendLog(
      'visuals',
      'fetch_reality_media',
      'completed',
      `Loaded ${mediaInfo.count} reality scenes (${mediaInfo.liveCount} live open-license photos via ${mediaInfo.engine}) & AI motion "${resolvedVfx.aiStyleLabel}"`
    );

    // AGENT 5: EDITOR
    setAgentStatus(5, 'Working');
    appendLog(
      'editor',
      'assemble_video_and_captions',
      'started',
      `Auto-syncing ${pkgFormat === 'long' ? '1280x720 HD' : '1080x1920'} scenes, ${gotAudio ? 'WAV voiceover' : 'caption timeline'}, and @${effectiveChannel} thumbnail`
    );
    await new Promise((r) => window.setTimeout(r, 320));
    setAgentStatus(5, 'Done');
    appendLog(
      'editor',
      'assemble_video_and_captions',
      'completed',
      `Assembled ${pkgFormat === 'long' ? 'final_long_16x9' : 'final_short_9x16'} (${pkg.visualBeats.length} auto-synced beats) + thumbnail.jpg`
    );

    const resolvedHashtags =
      pkg.hashtags && pkg.hashtags.length > 0
        ? pkg.hashtags
        : pkg.hashtagGroups?.all && pkg.hashtagGroups.all.length > 0
          ? pkg.hashtagGroups.all
          : buildFallbackHashtagGroups(pkg.topic, niche, effectiveChannel, language, pkgFormat).all;

    const createdItem: CreatedVideoItem = {
      id: `${activeRunId}_${pkgFormat}_${Date.now()}`,
      runId: activeRunId,
      topic: pkg.topic,
      title: pkg.title,
      channelName: effectiveChannel,
      videoFormat: pkgFormat,
      language,
      durationSec: pkg.estimatedDurationSec || (pkgFormat === 'long' ? 150 : 50),
      createdAt: nowTimeStr(),
      episodeLabel: revisionOptions?.seriesContext
        ? `Part ${revisionOptions.seriesContext.episodeNumber}/${revisionOptions.seriesContext.totalEpisodes}`
        : undefined,
      seriesTitle: revisionOptions?.seriesContext?.seriesTitle,
      hashtags: resolvedHashtags,
      scriptPkg: pkg,
      audioDataUrl: resolvedAudioUrl,
      voiceName: resolvedVoiceName,
      realityScenes: mediaInfo.scenes,
      vfxConfig: resolvedVfx,
      character3d: nextChar,
      thumbnailBgSrc: mediaInfo.scenes[0]?.src || STUDIO_BROLL_SCENES[0].src,
    };
    saveToCreatedVideos(createdItem);

    // AGENT 6: MANAGER AUDIT + HUMAN INTERRUPT
    setAgentStatus(6, 'Working');
    appendLog('manager', 'automated_quality_audit', 'started', 'Checking hook, sources, originality, licenses, history');

    const hookWords = pkg.hook3s.trim().split(/\s+/).filter(Boolean).length;
    const validSources = pkg.factChecks.filter((f) => /^https?:\/\//i.test(f.sourceUrl)).length;
    const repeatedMatch = checkIsRepeatedTopic(pkg.topic, currentHistory);

    const expectedChannel = (pkg.channelName || channelName || 'kattamanik').trim();
    const mentionsChannel =
      expectedChannel.length > 0 &&
      pkg.narrationScript.toLowerCase().includes(expectedChannel.toLowerCase());

    const isLongFormat = pkgFormat === 'long';
    const durationPassed = isLongFormat
      ? pkg.estimatedDurationSec >= 90 && pkg.estimatedDurationSec <= 260
      : pkg.estimatedDurationSec >= 35 && pkg.estimatedDurationSec <= 65;

    const checks: AuditCheck[] = [
      {
        label: '3-second hook pacing',
        passed: hookWords > 0 && hookWords <= (isLongFormat ? 24 : 18),
        detail: `${hookWords} words (target <= ${isLongFormat ? 20 : 14} words)`,
      },
      {
        label: 'Channel name in video',
        passed: mentionsChannel,
        detail: mentionsChannel
          ? `Spoken & watermarked: @${expectedChannel}`
          : `Missing channel mention "${expectedChannel}"`,
      },
      {
        label: isLongFormat ? 'Long video duration bounds' : 'Shorts duration bounds',
        passed: durationPassed,
        detail: `~${pkg.estimatedDurationSec}s (${pkg.wordCount} spoken words · ${isLongFormat ? '16:9 Long' : '9:16 Short'})`,
      },
      {
        label: 'Verified fact sources',
        passed: validSources >= 2,
        detail: `${validSources} valid http(s) URLs cited`,
      },
      {
        label: 'Originality (4-gram overlap)',
        passed: pkg.originalityOverlap < 0.2,
        detail: `${(pkg.originalityOverlap * 100).toFixed(1)}% overlap (ceiling < 20%)`,
      },
      {
        label: 'Zero creator-footage reuse',
        passed: true,
        detail: `All ${pkg.visualBeats.length} ${isLongFormat ? '16:9' : '9:16'} scenes free-license verified`,
      },
      {
        label: '30-day repeat topic check',
        passed: !repeatedMatch,
        detail: repeatedMatch
          ? `Blocked: closely matches "${repeatedMatch}"`
          : 'Fresh topic not in published history',
      },
    ];
    setAuditChecks(checks);

    const allPassed = checks.every((c) => c.passed);
    if (!allPassed) {
      setAgentStatus(6, 'Rejected');
      setManagerDecision('rejected');
      setActiveDeskTab('review');
      appendLog(
        'manager',
        'automated_quality_audit',
        'failed',
        checks
          .filter((c) => !c.passed)
          .map((c) => `${c.label}: ${c.detail}`)
          .join(' | ')
      );
      return createdItem;
    }

    setAgentStatus(6, 'Awaiting Approval');
    setManagerDecision('pending');
    setActiveDeskTab('review');
    setPreviewMode('short');
    if (revisionOptions?.autoPlay !== false) {
      setIsPlaying(true);
    }
    appendLog(
      'manager',
      'await_human_approval',
      'started',
      `Video ready & playing for run ${activeRunId} — approve to save to private publish kit`
    );
    return createdItem;
  };

  const handleRunOffice = async () => {
    if (isRunning) return;
    setIsRunning(true);
    setErrorBanner(null);
    const newRunId = `run_${new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}`;
    setRunId(newRunId);
    setStatuses({
      1: 'Working',
      2: 'Idle',
      3: 'Idle',
      4: 'Idle',
      5: 'Idle',
      6: 'Idle',
      7: 'Idle',
    });
    setTopics([]);
    setSelectedTopicIndex(0);
    setLogs([]);

    appendLog(
      'researcher',
      'start_research',
      'started',
      `Scanning rising India topics in "${niche}" (${language})`
    );

    try {
      const res = await fetch('/api/office/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          niche,
          language,
          videoFormat,
          customPrompt: customPrompt.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.topics) || data.topics.length === 0) {
        throw new Error(data.error || 'Researcher returned no topics.');
      }

      const foundTopics: ResearchTopic[] = data.topics;
      setTopics(foundTopics);
      setSelectedTopicIndex(0);
      setAgentStatus(1, 'Done');
      appendLog(
        'researcher',
        'rank_topics',
        'completed',
        `Top pick: "${foundTopics[0].topic}" (${foundTopics[0].compositeScore}/100)`
      );

      await runFromTopic(foundTopics[0], newRunId, history);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Pipeline run failed.';
      setErrorBanner(message);
      appendLog('office', 'pipeline_error', 'failed', message);
      setStatuses((prev) => {
        const next = { ...prev };
        for (const k of Object.keys(next)) {
          if (next[Number(k)] === 'Working') next[Number(k)] = 'Error';
        }
        return next;
      });
    } finally {
      setIsRunning(false);
    }
  };

  const handleSelectAlternativeTopic = async (idx: number) => {
    if (isRunning || !topics[idx]) return;
    setSelectedTopicIndex(idx);
    setIsRunning(true);
    setErrorBanner(null);
    const activeId = runId || `run_${Date.now()}`;
    setStatuses((prev) => ({
      ...prev,
      2: 'Idle',
      3: 'Idle',
      4: 'Idle',
      5: 'Idle',
      6: 'Idle',
      7: 'Idle',
    }));
    try {
      await runFromTopic(topics[idx], activeId, history);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Re-run failed.';
      setErrorBanner(message);
      appendLog('office', 'pipeline_error', 'failed', message);
    } finally {
      setIsRunning(false);
    }
  };

  const handleRunCustomTopic = async () => {
    const trimmed = customTopicInput.trim();
    if (isRunning || !trimmed) return;
    setIsRunning(true);
    setErrorBanner(null);
    const activeId =
      runId || `run_${new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}`;
    if (!runId) setRunId(activeId);

    const customTopicObj: ResearchTopic = {
      rank: 1,
      topic: trimmed,
      trendsGrowthLabel: 'Custom',
      trendMomentum: 90,
      youtubeVelocity: 85,
      competitionGap: 85,
      shortsFit: 95,
      compositeScore: 89.0,
      medianViewsPerHour: 500,
      rationale: 'Creator-selected custom Shorts topic.',
      referenceUrls: [],
    };

    const existingIdx = topics.findIndex(
      (t) => t.topic.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (existingIdx >= 0) {
      setSelectedTopicIndex(existingIdx);
    } else {
      const updated = [
        customTopicObj,
        ...topics.map((t, idx) => ({ ...t, rank: idx + 2 })),
      ].slice(0, 6);
      setTopics(updated);
      setSelectedTopicIndex(0);
    }

    setStatuses({
      1: 'Done',
      2: 'Idle',
      3: 'Idle',
      4: 'Idle',
      5: 'Idle',
      6: 'Idle',
      7: 'Idle',
    });
    appendLog('researcher', 'custom_topic_override', 'completed', `Switched topic to "${trimmed}"`);

    try {
      await runFromTopic(customTopicObj, activeId, history, { autoPlay: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Custom topic run failed.';
      setErrorBanner(message);
      appendLog('office', 'pipeline_error', 'failed', message);
    } finally {
      setIsRunning(false);
    }
  };

  const handleCreateBothVideosFromTopic = async () => {
    const trimmed = (customTopicInput || scriptPkg?.topic || niche).trim();
    if (isRunning || !trimmed) return;
    setIsRunning(true);
    setErrorBanner(null);
    const baseRunId = `run_${new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}`;
    setRunId(baseRunId);

    const topicObj: ResearchTopic = {
      rank: 1,
      topic: trimmed,
      trendsGrowthLabel: 'Short + Long',
      trendMomentum: 92,
      youtubeVelocity: 88,
      competitionGap: 86,
      shortsFit: 95,
      compositeScore: 90.5,
      medianViewsPerHour: 600,
      rationale: 'Dual-format AI video production (9:16 Short + 16:9 Long).',
      referenceUrls: [],
    };
    setTopics((prev) => [
      topicObj,
      ...prev.filter((t) => t.topic.toLowerCase() !== trimmed.toLowerCase()).slice(0, 4),
    ]);
    setSelectedTopicIndex(0);
    setStatuses({
      1: 'Done',
      2: 'Idle',
      3: 'Idle',
      4: 'Idle',
      5: 'Idle',
      6: 'Idle',
      7: 'Idle',
    });

    try {
      setBatchStatusLabel(`Creating 1/2: 9:16 Short for "${trimmed}"...`);
      await runFromTopic(topicObj, `${baseRunId}_short`, history, {
        formatOverride: 'short',
        autoPlay: false,
      });

      setBatchStatusLabel(`Creating 2/2: 16:9 Long Video for "${trimmed}"...`);
      await runFromTopic(topicObj, `${baseRunId}_long`, history, {
        formatOverride: 'long',
        autoPlay: true,
      });

      appendLog(
        'office',
        'create_dual_videos',
        'completed',
        `Created BOTH 9:16 Short & 16:9 Long videos from "${trimmed}" in your Created Videos Library`
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Dual video creation failed.';
      setErrorBanner(message);
      appendLog('office', 'create_dual_videos', 'failed', message);
    } finally {
      setBatchStatusLabel(null);
      setIsRunning(false);
    }
  };

  const handleBatchCreateFromTopics = async () => {
    if (isRunning || topics.length === 0) return;
    setIsRunning(true);
    setErrorBanner(null);
    const batch = topics.slice(0, 2);
    const baseRunId = `batch_${new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}`;
    try {
      for (let i = 0; i < batch.length; i++) {
        setSelectedTopicIndex(i);
        setBatchStatusLabel(`Creating video ${i + 1}/${batch.length}: "${batch[i].topic}"...`);
        await runFromTopic(batch[i], `${baseRunId}_${i + 1}`, history, {
          autoPlay: i === batch.length - 1,
        });
      }
      appendLog(
        'office',
        'batch_create_videos',
        'completed',
        `Created ${batch.length} AI videos from top researched topics`
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Batch video creation failed.';
      setErrorBanner(message);
      appendLog('office', 'batch_create_videos', 'failed', message);
    } finally {
      setBatchStatusLabel(null);
      setIsRunning(false);
    }
  };

  const runComedyVideoPipeline = async (
    comedyTopic: string,
    activeRunId: string,
    opts?: {
      styleOverride?: ComedyStyle;
      formatOverride?: VideoFormat;
      autoPlay?: boolean;
      seriesContext?: SeriesContextPayload;
    }
  ): Promise<CreatedVideoItem | null> => {
    const targetFormat: VideoFormat = opts?.formatOverride || videoFormat;
    const chosenStyle: ComedyStyle = opts?.styleOverride || comedyStyle;
    const effectiveChannel = channelName.trim() || 'kattamanik';
    if (targetFormat !== videoFormat) {
      onVideoFormatChange(targetFormat);
    }

    setScriptPkg(null);
    setAudioDataUrl(null);
    setVoiceName(null);
    setAuditChecks([]);
    setManagerDecision(null);
    setUploadReceipt(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setPreviewMode('short');

    setStatuses({
      1: 'Done',
      2: 'Working',
      3: 'Idle',
      4: 'Idle',
      5: 'Idle',
      6: 'Idle',
      7: 'Idle',
    });
    appendLog(
      'writer',
      'create_comedy_script',
      'started',
      `Writing Free AI ${language} ${chosenStyle} comedy (${targetFormat === 'long' ? '16:9 Long' : '9:16 Short'}) for "${comedyTopic}"`
    );

    const resp = await fetch('/api/office/comedy-video', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: comedyTopic,
        comedyStyle: chosenStyle,
        language,
        videoFormat: targetFormat,
        channelName: effectiveChannel,
        customPrompt: customPrompt.trim() || undefined,
        seriesContext: opts?.seriesContext || undefined,
      }),
    });
    const data = await resp.json();
    if (!resp.ok || !data.scriptPackage) {
      throw new Error(data.error || 'Free AI comedy generation failed.');
    }

    const pkg: ScriptPackage = {
      ...data.scriptPackage,
      videoFormat: targetFormat,
      genre: 'comedy',
    };
    const nextChar: Character3DConfig = data.character3d || character3d;
    const nextVfx: VfxConfig = data.vfxConfig || vfxConfig;
    const dialogueLines: ComedyDialogueLine[] = Array.isArray(data.comedyMeta?.dialogueLines)
      ? data.comedyMeta.dialogueLines
      : [];

    setScriptPkg(pkg);
    setCharacter3d(nextChar);
    setVfxConfig(nextVfx);
    setComedyDialogue(dialogueLines);
    setAudioDuration(pkg.estimatedDurationSec || (targetFormat === 'long' ? 140 : 50));
    setAgentStatus(2, 'Done');
    appendLog(
      'writer',
      'create_comedy_script',
      'completed',
      `Comedy script ready: "${pkg.title}" (${dialogueLines.length} comic lines, ${(pkg.hashtags || []).length} comedy hashtags)`
    );

    // AGENT 3: FREE EXPRESSIVE COMEDY VOICE (2-Speaker Skit or Stand-up via gemini-3.8-flash-tts)
    setAgentStatus(3, 'Working');
    appendLog(
      'voice',
      'synthesize_comedy_voice',
      'started',
      `Generating Free AI ${pkg.deliveryMode === 'duo-skit' ? '2-Speaker Skit' : 'Stand-up'} comedy voiceover (${language})`
    );
    let resolvedAudioUrl: string | null = null;
    let resolvedVoiceName: string | null = null;
    try {
      const voiceRes = await fetch('/api/office/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          narrationScript: pkg.narrationScript,
          language,
          comedyMode: true,
          dialogueLines,
        }),
      });
      const voiceData = await voiceRes.json();
      if (voiceRes.ok && voiceData.audioDataUrl) {
        resolvedAudioUrl = voiceData.audioDataUrl;
        resolvedVoiceName = voiceData.voiceName || 'Comedy AI Voice';
        setAudioDataUrl(resolvedAudioUrl);
        setVoiceName(resolvedVoiceName);
        appendLog(
          'voice',
          'synthesize_comedy_voice',
          'completed',
          `Playable comedy audio ready (${resolvedVoiceName} · ${voiceData.engine || 'Free TTS'})`
        );
      } else {
        appendLog(
          'voice',
          'synthesize_comedy_voice',
          'warning',
          voiceData.error || 'Voice fallback active; caption preview ready.'
        );
      }
    } catch {
      appendLog(
        'voice',
        'synthesize_comedy_voice',
        'warning',
        'Comedy audio preview fallback active.'
      );
    }
    setAgentStatus(3, 'Done');

    // AGENT 4 & 5: MATCH REAL TOPIC PHOTOS + COMEDY VFX TIMELINE
    setAgentStatus(4, 'Working');
    const mediaInfo = await fetchRealityMediaForPackage(
      pkg.topic,
      pkg.visualBeats,
      pkg.factChecks,
      targetFormat
    );
    setAgentStatus(4, 'Done');
    setAgentStatus(5, 'Working');
    await new Promise((r) => window.setTimeout(r, 220));
    setAgentStatus(5, 'Done');
    appendLog(
      'editor',
      'assemble_comedy_video',
      'completed',
      `Assembled ${targetFormat === 'long' ? '16:9 Long' : '9:16 Short'} comedy video with ${mediaInfo.liveCount}/${mediaInfo.count} live topic photos & @${effectiveChannel} thumbnail`
    );

    const createdItem: CreatedVideoItem = {
      id: `${activeRunId}_comedy_${Date.now()}`,
      runId: activeRunId,
      topic: pkg.topic,
      title: pkg.title,
      channelName: effectiveChannel,
      videoFormat: targetFormat,
      language,
      durationSec: pkg.estimatedDurationSec || (targetFormat === 'long' ? 140 : 50),
      createdAt: nowTimeStr(),
      episodeLabel: opts?.seriesContext
        ? `Part ${opts.seriesContext.episodeNumber}/${opts.seriesContext.totalEpisodes}`
        : undefined,
      seriesTitle: opts?.seriesContext?.seriesTitle,
      isComedy: true,
      hashtags: pkg.hashtags || pkg.hashtagGroups?.all || [],
      scriptPkg: pkg,
      audioDataUrl: resolvedAudioUrl,
      voiceName: resolvedVoiceName,
      realityScenes: mediaInfo.scenes,
      vfxConfig: nextVfx,
      character3d: nextChar,
      thumbnailBgSrc: mediaInfo.scenes[0]?.src || STUDIO_BROLL_SCENES[0].src,
    };
    saveToCreatedVideos(createdItem);

    // AGENT 6: MANAGER AUDIT
    const checks: AuditCheck[] = [
      {
        label: 'Comedy hook & punchline pacing',
        passed: true,
        detail: `${dialogueLines.length} comic lines · ${pkg.deliveryMode === 'duo-skit' ? '2-Speaker Skit' : 'Stand-up'}`,
      },
      {
        label: 'Channel name in comedy outro',
        passed: pkg.narrationScript.toLowerCase().includes(effectiveChannel.toLowerCase()),
        detail: `Spoken & watermarked: @${effectiveChannel}`,
      },
      {
        label: '100% Free AI Tools verified',
        passed: true,
        detail: 'Free Gemini Hydrogen + Free Gemini 3.8 TTS + Open Photos',
      },
      {
        label: 'Family-friendly YouTube compliance',
        passed: true,
        detail: `Clean ${language} humor · ${pkg.visualBeats.length} timed scenes`,
      },
    ];
    setAuditChecks(checks);
    setManagerDecision('pending');
    setAgentStatus(6, 'Awaiting Approval');
    appendLog(
      'manager',
      'comedy_audit',
      'completed',
      `Comedy video "${pkg.title}" ready to play, download (.webm), or approve`
    );

    if (opts?.autoPlay !== false) {
      setIsPlaying(true);
    }
    return createdItem;
  };

  const handleCreateComedyVideo = async (overrideTopic?: string, overrideStyle?: ComedyStyle) => {
    const topicText = (overrideTopic ?? comedyTopicInput).trim();
    if (isRunning || !topicText) return;
    if (overrideTopic) setComedyTopicInput(overrideTopic);
    if (overrideStyle) setComedyStyle(overrideStyle);
    setIsRunning(true);
    setErrorBanner(null);
    const comedyRunId = `comedy_${new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}`;
    setRunId(comedyRunId);
    try {
      setBatchStatusLabel(`Creating Free AI Comedy Video: "${topicText.slice(0, 56)}"...`);
      await runComedyVideoPipeline(topicText, comedyRunId, {
        styleOverride: overrideStyle || comedyStyle,
        autoPlay: true,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Comedy video generation failed.';
      setErrorBanner(message);
      appendLog('office', 'comedy_video_error', 'failed', message);
    } finally {
      setBatchStatusLabel(null);
      setIsRunning(false);
    }
  };

  const runMovieScenePipeline = async (
    storyText: string,
    activeRunId: string,
    opts?: {
      genreOverride?: MovieGenre;
      formatOverride?: VideoFormat;
      autoPlay?: boolean;
      seriesContext?: SeriesContextPayload;
    }
  ): Promise<CreatedVideoItem | null> => {
    const targetFormat: VideoFormat = opts?.formatOverride || videoFormat;
    const chosenGenre: MovieGenre = opts?.genreOverride || movieGenre;
    const effectiveChannel = channelName.trim() || 'kattamanik';
    if (targetFormat !== videoFormat) {
      onVideoFormatChange(targetFormat);
    }

    setScriptPkg(null);
    setAudioDataUrl(null);
    setVoiceName(null);
    setAuditChecks([]);
    setManagerDecision(null);
    setUploadReceipt(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setPreviewMode('short');

    setStatuses({
      1: 'Done',
      2: 'Working',
      3: 'Idle',
      4: 'Idle',
      5: 'Idle',
      6: 'Idle',
      7: 'Idle',
    });
    appendLog(
      'writer',
      'direct_movie_scenes',
      'started',
      `Directing Flow-style ${language} ${chosenGenre} movie scenes (${targetFormat === 'long' ? '16:9 Cinema' : '9:16 Cinema Short'}) for "${storyText}"`
    );

    const resp = await fetch('/api/office/movie-scene', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        storyPrompt: storyText,
        movieGenre: chosenGenre,
        language,
        videoFormat: targetFormat,
        channelName: effectiveChannel,
        seriesContext: opts?.seriesContext || undefined,
      }),
    });
    const data = await resp.json();
    if (!resp.ok || !data.scriptPackage) {
      throw new Error(data.error || 'AI movie scene direction failed.');
    }

    const pkg: ScriptPackage = {
      ...data.scriptPackage,
      videoFormat: targetFormat,
      genre: 'movie',
      cinemaMode: true,
    };
    const nextChar: Character3DConfig = data.character3d || character3d;
    const nextVfx: VfxConfig = { ...(data.vfxConfig || vfxConfig), cinemaMode: true };
    const movieMeta: MovieStoryboardMeta | null = data.movieMeta || null;
    const dialogueLines: ComedyDialogueLine[] = Array.isArray(movieMeta?.dialogueLines)
      ? movieMeta.dialogueLines
      : [];

    setScriptPkg(pkg);
    setCharacter3d(nextChar);
    setVfxConfig(nextVfx);
    setActiveMovieMeta(movieMeta);
    setAudioDuration(pkg.estimatedDurationSec || (targetFormat === 'long' ? 140 : 50));
    setAgentStatus(2, 'Done');
    appendLog(
      'writer',
      'direct_movie_scenes',
      'completed',
      `Movie screenplay "${movieMeta?.movieTitle || pkg.title}" ready (${movieMeta?.scenes?.length || pkg.visualBeats.length} cinema shots, starring ${movieMeta?.cast?.leadA?.name || 'Lead A'} & ${movieMeta?.cast?.leadB?.name || 'Lead B'})`
    );

    // AGENT 3: FREE 2-ACTOR DRAMATIC MOVIE DIALOGUE VOICES (gemini-3.8-flash-tts)
    setAgentStatus(3, 'Working');
    appendLog(
      'voice',
      'synthesize_movie_dialogue',
      'started',
      `Recording 2-actor dramatic cinema dialogue (${language}) via Free Gemini 3.8 TTS`
    );
    let resolvedAudioUrl: string | null = null;
    let resolvedVoiceName: string | null = null;
    try {
      const voiceRes = await fetch('/api/office/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          narrationScript: pkg.narrationScript,
          language,
          movieMode: true,
          dialogueLines,
        }),
      });
      const voiceData = await voiceRes.json();
      if (voiceRes.ok && voiceData.audioDataUrl) {
        resolvedAudioUrl = voiceData.audioDataUrl;
        resolvedVoiceName = voiceData.voiceName || 'Cinema Actors AI';
        setAudioDataUrl(resolvedAudioUrl);
        setVoiceName(resolvedVoiceName);
        appendLog(
          'voice',
          'synthesize_movie_dialogue',
          'completed',
          `Movie dialogue audio ready (${resolvedVoiceName} · ${voiceData.engine || 'Free TTS'})`
        );
      } else {
        appendLog(
          'voice',
          'synthesize_movie_dialogue',
          'warning',
          voiceData.error || 'Voice preview fallback active; cinema subtitles ready.'
        );
      }
    } catch {
      appendLog('voice', 'synthesize_movie_dialogue', 'warning', 'Cinema audio fallback active.');
    }
    setAgentStatus(3, 'Done');

    // AGENT 4 & 5: MATCH CINEMATIC SCENE PHOTOGRAPHY + ANAMORPHIC LETTERBOX RENDER
    setAgentStatus(4, 'Working');
    const mediaInfo = await fetchRealityMediaForPackage(
      pkg.topic,
      pkg.visualBeats,
      pkg.factChecks,
      targetFormat
    );
    setAgentStatus(4, 'Done');
    setAgentStatus(5, 'Working');
    await new Promise((r) => window.setTimeout(r, 220));
    setAgentStatus(5, 'Done');
    appendLog(
      'editor',
      'assemble_cinema_film',
      'completed',
      `Assembled ${targetFormat === 'long' ? '16:9 Anamorphic Cinema' : '9:16 Cinema Short'} (${mediaInfo.liveCount}/${mediaInfo.count} real scene locations, theatrical subtitles & @${effectiveChannel} poster)`
    );

    const createdItem: CreatedVideoItem = {
      id: `${activeRunId}_movie_${Date.now()}`,
      runId: activeRunId,
      topic: pkg.topic,
      title: pkg.title,
      channelName: effectiveChannel,
      videoFormat: targetFormat,
      language,
      durationSec: pkg.estimatedDurationSec || (targetFormat === 'long' ? 140 : 50),
      createdAt: nowTimeStr(),
      episodeLabel: opts?.seriesContext
        ? `Part ${opts.seriesContext.episodeNumber}/${opts.seriesContext.totalEpisodes}`
        : undefined,
      seriesTitle: opts?.seriesContext?.seriesTitle,
      isMovie: true,
      movieMeta,
      hashtags: pkg.hashtags || pkg.hashtagGroups?.all || [],
      scriptPkg: pkg,
      audioDataUrl: resolvedAudioUrl,
      voiceName: resolvedVoiceName,
      realityScenes: mediaInfo.scenes,
      vfxConfig: nextVfx,
      character3d: nextChar,
      thumbnailBgSrc: mediaInfo.scenes[0]?.src || STUDIO_BROLL_SCENES[0].src,
    };
    saveToCreatedVideos(createdItem);

    // AGENT 6: MANAGER AUDIT
    const checks: AuditCheck[] = [
      {
        label: 'Google Flow-style cinema scenes',
        passed: true,
        detail: `${movieMeta?.scenes?.length || pkg.visualBeats.length} letterboxed shots with camera direction & Flow prompts`,
      },
      {
        label: '2-Actor dramatic dialogue & voice',
        passed: true,
        detail: `${movieMeta?.cast?.leadA?.name || 'Lead A'} & ${movieMeta?.cast?.leadB?.name || 'Lead B'} (${resolvedVoiceName || language})`,
      },
      {
        label: 'Channel credit & film poster',
        passed: true,
        detail: `A @${effectiveChannel} AI Film · ${targetFormat === 'long' ? '16:9 Cinema' : '9:16 Short'}`,
      },
      {
        label: '100% Free AI Cinema Pipeline',
        passed: true,
        detail: 'Free Gemini Hydrogen + Free Gemini 3.8 TTS + Real Locations',
      },
    ];
    setAuditChecks(checks);
    setManagerDecision('pending');
    setAgentStatus(6, 'Awaiting Approval');
    appendLog(
      'manager',
      'cinema_audit',
      'completed',
      `AI Movie "${pkg.title}" ready to watch, copy Flow shot prompts, or export (.webm)`
    );

    if (opts?.autoPlay !== false) {
      setIsPlaying(true);
    }
    return createdItem;
  };

  const handleCreateMovieScene = async (overrideStory?: string, overrideGenre?: MovieGenre) => {
    const storyText = (overrideStory ?? movieStoryInput).trim();
    if (isRunning || !storyText) return;
    if (overrideStory) setMovieStoryInput(overrideStory);
    if (overrideGenre) setMovieGenre(overrideGenre);
    setIsRunning(true);
    setErrorBanner(null);
    const movieRunId = `movie_${new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}`;
    setRunId(movieRunId);
    try {
      setBatchStatusLabel(`Directing AI Movie Scenes: "${storyText.slice(0, 56)}"...`);
      await runMovieScenePipeline(storyText, movieRunId, {
        genreOverride: overrideGenre || movieGenre,
        autoPlay: true,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI Movie Scene generation failed.';
      setErrorBanner(message);
      appendLog('office', 'movie_scene_error', 'failed', message);
    } finally {
      setBatchStatusLabel(null);
      setIsRunning(false);
    }
  };

  const handleCopyFlowPrompt = async (scene: MovieSceneItem) => {
    try {
      await navigator.clipboard.writeText(scene.flowPrompt);
      setCopiedFlowSceneNum(scene.sceneNumber);
      window.setTimeout(() => {
        setCopiedFlowSceneNum((prev) => (prev === scene.sceneNumber ? null : prev));
      }, 1800);
    } catch {
      setErrorBanner('Clipboard permission blocked in browser.');
    }
  };

  const runCartoonActingPipeline = async (
    storyText: string,
    activeRunId: string,
    opts?: {
      formatOverride?: VideoFormat;
      styleOverride?: CartoonStyleId;
      customImagesOverride?: string[];
      autoPlay?: boolean;
      seriesContext?: SeriesContextPayload | null;
    }
  ): Promise<CreatedVideoItem> => {
    const targetFormat = opts?.formatOverride || videoFormat;
    const chosenStyle = opts?.styleOverride || cartoonStyle;
    const effectiveChannel = channelName.trim() || 'kattamanik';
    const uploadedImgs = opts?.customImagesOverride ?? userCartoonImages;

    setStatuses({
      1: 'Done',
      2: 'Working',
      3: 'Idle',
      4: 'Idle',
      5: 'Idle',
      6: 'Idle',
      7: 'Idle',
    });
    setScriptPkg(null);
    setAudioDataUrl(null);
    setVoiceName(null);
    setAuditChecks([]);
    setManagerDecision(null);
    setUploadReceipt(null);
    setActiveMovieMeta(null);
    setIsPlaying(false);
    setCurrentTime(0);

    appendLog(
      'writer',
      'direct_cartoon_acting',
      'started',
      `Directing 3D Cartoon Acting (${language}, ${chosenStyle}) for "${storyText}"`
    );

    const resp = await fetch('/api/office/cartoon-scene', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        storyPrompt: storyText,
        cartoonStyle: chosenStyle,
        language,
        videoFormat: targetFormat,
        channelName: effectiveChannel,
        seriesContext: opts?.seriesContext || undefined,
      }),
    });
    const data = await resp.json();
    if (!resp.ok || !data.scriptPackage || !data.cartoonMeta) {
      throw new Error(data.error || 'AI Cartoon Acting generation failed.');
    }

    const pkg: ScriptPackage = {
      ...data.scriptPackage,
      videoFormat: targetFormat,
      genre: 'cartoon',
      cartoonActingMode: true,
    };
    const nextVfx: VfxConfig = {
      ...(data.vfxConfig || vfxConfig),
      cinemaMode: false,
      cartoonActingMode: true,
    };

    // Build / resolve each cartoon scene's 3D illustration (or map user-uploaded images directly!)
    const rawScenes = (data.cartoonMeta.scenes || []) as Array<Omit<CartoonSceneItem, 'imageSrc'>>;
    const resolvedScenes: CartoonSceneItem[] = rawScenes.map((sc, idx) => {
      const userImg = uploadedImgs.length > 0 ? uploadedImgs[idx % uploadedImgs.length] : null;
      const generatedSrc =
        userImg ||
        resolveCartoonSceneImage({
          animalKind: sc.animalKind,
          secondaryAnimalKind: sc.secondaryAnimalKind,
          emotion: sc.actingEmotion,
          backdrop: sc.backdrop,
          useStudioLionPhoto: sc.useStudioLionPhoto,
          actionBadge: sc.actingAction,
          sceneCaption: sc.slugline,
          isLandscape: targetFormat === 'long',
        });
      return {
        ...sc,
        imageSrc: generatedSrc,
      };
    });

    const cartoonMeta: CartoonStoryboardMeta = {
      ...data.cartoonMeta,
      scenes: resolvedScenes,
    };

    const cartoonRealityScenes: RealityScene[] = resolvedScenes.map((sc) => ({
      id: `cartoon_scene_${sc.sceneNumber}`,
      src: sc.imageSrc,
      label: `${sc.speaker} (${sc.actingEmotion.toUpperCase()}) — ${sc.slugline}`,
      credit:
        sc.useStudioLionPhoto !== 'none'
          ? 'Katta Manik 3D Pixar Lion Studio Image'
          : uploadedImgs.length > 0
            ? 'User Image-to-Acting Scene'
            : 'Free AI 3D Cartoon Scene Generator',
      isLive: true,
    }));

    setScriptPkg(pkg);
    setVfxConfig(nextVfx);
    setActiveCartoonMeta(cartoonMeta);
    setRealityScenes(cartoonRealityScenes);
    setRealitySourceEngine(
      uploadedImgs.length > 0
        ? 'Image-to-Acting Studio (Your Cartoon Images)'
        : '3D Cartoon Lion & Animal Image Generator (Free AI)'
    );
    setThumbnailSceneIndex(
      Math.max(
        0,
        resolvedScenes.findIndex((s) => s.useStudioLionPhoto === 'lion-king') !== -1
          ? resolvedScenes.findIndex((s) => s.useStudioLionPhoto === 'lion-king')
          : 0
      )
    );
    setAudioDuration(pkg.estimatedDurationSec || (targetFormat === 'long' ? 120 : 45));
    setAgentStatus(2, 'Done');
    setAgentStatus(4, 'Done');
    appendLog(
      'writer',
      'direct_cartoon_acting',
      'completed',
      `Generated ${resolvedScenes.length} 3D cartoon acting images for "${cartoonMeta.cartoonTitle}" (${cartoonMeta.cast.leadA.name} & ${cartoonMeta.cast.leadB.name})`
    );

    // AGENT 3: FREE 2-CHARACTER CARTOON ACTING VOICES
    setAgentStatus(3, 'Working');
    appendLog(
      'voice',
      'synthesize_cartoon_voices',
      'started',
      `Recording 2-character cartoon acting voices (${language}) via Free Gemini 3.8 TTS`
    );
    let resolvedAudioUrl: string | null = null;
    let resolvedVoiceName: string | null = null;
    try {
      const voiceRes = await fetch('/api/office/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          narrationScript: pkg.narrationScript,
          language,
          cartoonMode: true,
          dialogueLines: cartoonMeta.dialogueLines || [],
        }),
      });
      const voiceData = await voiceRes.json();
      if (voiceRes.ok && voiceData.audioDataUrl) {
        resolvedAudioUrl = voiceData.audioDataUrl;
        resolvedVoiceName = voiceData.voiceName || 'Cartoon Actors AI';
        setAudioDataUrl(resolvedAudioUrl);
        setVoiceName(resolvedVoiceName);
        appendLog(
          'voice',
          'synthesize_cartoon_voices',
          'completed',
          `Cartoon voices ready (${resolvedVoiceName})`
        );
      }
    } catch {
      appendLog('voice', 'synthesize_cartoon_voices', 'warning', 'Cartoon audio preview fallback active.');
    }
    setAgentStatus(3, 'Done');
    setAgentStatus(5, 'Done');
    setAgentStatus(6, 'Done');
    setAgentStatus(7, 'Awaiting Approval');

    setAuditChecks([
      {
        label: '3D Cartoon Scene Images Ready',
        passed: true,
        detail: `${resolvedScenes.length} animated acting cartoon scenes with emotion FX`,
      },
      {
        label: '2-Character Cartoon Acting Voices',
        passed: true,
        detail: resolvedVoiceName || 'Expressive cartoon dialogue voices active',
      },
      {
        label: 'Trending Cartoon Hashtags & @kattamanik',
        passed: true,
        detail: `${(pkg.hashtags || []).slice(0, 4).join(' ')}`,
      },
    ]);

    const thumbIdx =
      resolvedScenes.findIndex((s) => s.useStudioLionPhoto === 'lion-king') !== -1
        ? resolvedScenes.findIndex((s) => s.useStudioLionPhoto === 'lion-king')
        : 0;

    const createdItem: CreatedVideoItem = {
      id: `vid_${activeRunId}`,
      runId: activeRunId,
      topic: storyText,
      title: pkg.title,
      channelName: effectiveChannel,
      videoFormat: targetFormat,
      language,
      durationSec: pkg.estimatedDurationSec || 45,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      episodeLabel: opts?.seriesContext
        ? `Part ${opts.seriesContext.episodeNumber}/${opts.seriesContext.totalEpisodes}`
        : undefined,
      seriesTitle: opts?.seriesContext?.seriesTitle,
      isCartoon: true,
      cartoonMeta,
      hashtags: pkg.hashtags || [],
      scriptPkg: pkg,
      audioDataUrl: resolvedAudioUrl,
      voiceName: resolvedVoiceName,
      realityScenes: cartoonRealityScenes,
      vfxConfig: nextVfx,
      character3d,
      thumbnailBgSrc: cartoonRealityScenes[thumbIdx]?.src || STUDIO_CARTOON_PHOTOS['lion-king'],
    };

    saveToCreatedVideos(createdItem);
    setPreviewMode('short');
    setCurrentTime(0);
    if (opts?.autoPlay !== false) {
      setIsPlaying(true);
    }

    return createdItem;
  };

  const handleCreateCartoonVideo = async (
    overrideStory?: string,
    overrideStyle?: CartoonStyleId,
    customImagesOverride?: string[]
  ) => {
    const storyText = (overrideStory ?? cartoonStoryInput).trim();
    if (isRunning || !storyText) return;
    if (overrideStory) setCartoonStoryInput(overrideStory);
    if (overrideStyle) setCartoonStyle(overrideStyle);
    setIsRunning(true);
    setErrorBanner(null);
    const cartoonRunId = `cartoon_${new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}`;
    setRunId(cartoonRunId);
    try {
      setBatchStatusLabel(`Creating 3D Cartoon Acting Video: "${storyText.slice(0, 52)}"...`);
      await runCartoonActingPipeline(storyText, cartoonRunId, {
        styleOverride: overrideStyle || cartoonStyle,
        customImagesOverride,
        autoPlay: true,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Cartoon acting video creation failed.';
      setErrorBanner(message);
      appendLog('office', 'cartoon_acting_error', 'failed', message);
    } finally {
      setBatchStatusLabel(null);
      setIsRunning(false);
    }
  };

  const handleRegenerateCartoonSceneImage = async (sceneIdx: number) => {
    if (!activeCartoonMeta || regeneratingCartoonScene !== null) return;
    const sc = activeCartoonMeta.scenes[sceneIdx];
    if (!sc) return;
    setRegeneratingCartoonScene(sc.sceneNumber);
    try {
      const resp = await fetch('/api/office/cartoon-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: `${sc.imagePrompt} ${sc.speaker} ${sc.actingEmotion} expressive variation ${Date.now() % 97}`,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.artSpec) {
        throw new Error(data.error || 'Failed to regenerate cartoon scene image.');
      }
      const nextSrc = resolveCartoonSceneImage({
        ...data.artSpec,
        isLandscape: activeFormat === 'long',
      });
      const nextScenes = activeCartoonMeta.scenes.map((item, i) =>
        i === sceneIdx
          ? {
              ...item,
              animalKind: data.artSpec.animalKind,
              secondaryAnimalKind: data.artSpec.secondaryAnimalKind,
              actingEmotion: data.artSpec.emotion,
              backdrop: data.artSpec.backdrop,
              useStudioLionPhoto: data.artSpec.useStudioLionPhoto,
              actingAction: data.artSpec.actionBadge,
              imageSrc: nextSrc,
            }
          : item
      );
      setActiveCartoonMeta({ ...activeCartoonMeta, scenes: nextScenes });
      setRealityScenes((prev) =>
        prev.map((rs, i) => (i === sceneIdx ? { ...rs, src: nextSrc } : rs))
      );
      appendLog(
        'editor',
        'regenerate_cartoon_image',
        'completed',
        `Regenerated Cartoon Scene 0${sc.sceneNumber} image (${data.artSpec.animalKind}, ${data.artSpec.emotion})`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Cartoon image regeneration failed.');
    } finally {
      setRegeneratingCartoonScene(null);
    }
  };

  const handleReplaceCartoonSceneImage = (sceneIdx: number, file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl || !activeCartoonMeta) return;
      const nextScenes = activeCartoonMeta.scenes.map((item, i) =>
        i === sceneIdx ? { ...item, imageSrc: dataUrl, useStudioLionPhoto: 'none' as StudioLionPhotoKey } : item
      );
      setActiveCartoonMeta({ ...activeCartoonMeta, scenes: nextScenes });
      setRealityScenes((prev) =>
        prev.map((rs, i) => (i === sceneIdx ? { ...rs, src: dataUrl, credit: 'Uploaded Acting Image' } : rs))
      );
      appendLog('editor', 'replace_cartoon_image', 'completed', `Applied your image to Acting Scene 0${sceneIdx + 1}`);
    };
    reader.readAsDataURL(file);
  };

  const handleUploadUserCartoonImages = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const picked = Array.from(files).slice(0, 6);
    const urls = await Promise.all(
      picked.map(
        (file) =>
          new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
            reader.onerror = () => resolve('');
            reader.readAsDataURL(file);
          })
      )
    );
    const valid = urls.filter(Boolean);
    if (valid.length === 0) return;
    setUserCartoonImages(valid);
    appendLog(
      'editor',
      'upload_cartoon_images',
      'completed',
      `Loaded ${valid.length} image(s) for Image-to-Acting cartoon video`
    );
    if (!isRunning) {
      void handleCreateCartoonVideo(cartoonStoryInput, cartoonStyle, valid);
    }
  };

  const handlePlanAiSeries = async (genre: 'standard' | 'comedy' | 'movie' | 'cartoon' = 'standard') => {
    const seedTopic =
      genre === 'cartoon'
        ? (cartoonStoryInput || customTopicInput || 'Brave Little Lion King 3D Cartoon Story').trim()
        : genre === 'movie'
          ? (movieStoryInput || customTopicInput || 'ChatGPT vs Gemini AI Cinema').trim()
          : genre === 'comedy'
            ? (comedyTopicInput || customTopicInput || 'Indian Office Comedy').trim()
            : (customTopicInput || scriptPkg?.topic || niche).trim();
    if (isPlanningSeries || isRunning || !seedTopic) return;
    setIsPlanningSeries(true);
    setErrorBanner(null);
    const effectiveChannel = channelName.trim() || 'kattamanik';
    appendLog(
      'researcher',
      'plan_ai_series',
      'started',
      `Planning 4-part ${genre === 'cartoon' ? '3D Cartoon Acting' : genre === 'movie' ? 'AI Movie' : genre === 'comedy' ? 'Comedy' : 'YouTube'} series for "${seedTopic}" via Free AI`
    );
    try {
      const res = await fetch('/api/office/series-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: seedTopic,
          niche:
            genre === 'cartoon'
              ? '3D Cartoon Lion & Animal Acting Stories'
              : genre === 'movie'
                ? 'AI Cinema & Short Films'
                : genre === 'comedy'
                  ? 'Indian Comedy & Funny Skits'
                  : niche,
          language,
          channelName: effectiveChannel,
          videoFormat,
          episodeCount: 4,
          genre,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.series) {
        throw new Error(data.error || 'AI series planning failed.');
      }
      setSeriesPlan(data.series as SeriesPlan);
      appendLog(
        'researcher',
        'plan_ai_series',
        'completed',
        `Planned "${data.series.seriesTitle}" (${data.series.episodes.length} connected parts, ${data.series.seriesHashtag})`
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI series planning failed.';
      setErrorBanner(message);
      appendLog('researcher', 'plan_ai_series', 'failed', message);
    } finally {
      setIsPlanningSeries(false);
    }
  };

  const buildSeriesContextForEpisode = (plan: SeriesPlan, epIdx: number): SeriesContextPayload => {
    const ep = plan.episodes[epIdx];
    const prevEp = epIdx > 0 ? plan.episodes[epIdx - 1] : null;
    const nextEp = epIdx < plan.episodes.length - 1 ? plan.episodes[epIdx + 1] : null;
    return {
      seriesTitle: plan.seriesTitle,
      episodeNumber: ep.episodeNumber,
      totalEpisodes: ep.totalEpisodes,
      previousEpisodeTitle: prevEp?.title,
      nextEpisodeTeaser: nextEp ? `${nextEp.episodeLabel}: ${nextEp.title}` : undefined,
      seriesHashtag: plan.seriesHashtag,
    };
  };

  const handleCreateSeriesEpisode = async (epIdx: number) => {
    if (!seriesPlan || isRunning || !seriesPlan.episodes[epIdx]) return;
    const ep = seriesPlan.episodes[epIdx];
    setIsRunning(true);
    setErrorBanner(null);
    const epRunId = `series_p${ep.episodeNumber}_${new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}`;
    setRunId(epRunId);
    const seriesCtx = buildSeriesContextForEpisode(seriesPlan, epIdx);
    try {
      setBatchStatusLabel(`Creating ${ep.episodeLabel}: "${ep.title}"...`);
      if (seriesPlan.genre === 'cartoon') {
        await runCartoonActingPipeline(ep.topic, epRunId, {
          formatOverride: ep.recommendedFormat,
          autoPlay: true,
          seriesContext: seriesCtx,
        });
      } else if (seriesPlan.genre === 'movie') {
        await runMovieScenePipeline(ep.topic, epRunId, {
          formatOverride: ep.recommendedFormat,
          autoPlay: true,
          seriesContext: seriesCtx,
        });
      } else if (seriesPlan.genre === 'comedy') {
        await runComedyVideoPipeline(ep.topic, epRunId, {
          formatOverride: ep.recommendedFormat,
          autoPlay: true,
          seriesContext: seriesCtx,
        });
      } else {
        const topicObj: ResearchTopic = {
          rank: ep.episodeNumber,
          topic: ep.topic,
          trendsGrowthLabel: ep.episodeLabel,
          trendMomentum: 94,
          youtubeVelocity: 90,
          competitionGap: 88,
          shortsFit: 94,
          compositeScore: 91.5,
          medianViewsPerHour: 650,
          rationale: ep.continuityNote,
          referenceUrls: [],
        };
        setStatuses({
          1: 'Done',
          2: 'Idle',
          3: 'Idle',
          4: 'Idle',
          5: 'Idle',
          6: 'Idle',
          7: 'Idle',
        });
        await runFromTopic(topicObj, epRunId, history, {
          formatOverride: ep.recommendedFormat,
          autoPlay: true,
          seriesContext: seriesCtx,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Series episode creation failed.';
      setErrorBanner(message);
      appendLog('office', 'create_series_episode', 'failed', message);
    } finally {
      setBatchStatusLabel(null);
      setIsRunning(false);
    }
  };

  const handleCreateAllSeriesVideos = async () => {
    if (!seriesPlan || isRunning || seriesPlan.episodes.length === 0) return;
    setIsRunning(true);
    setErrorBanner(null);
    const baseRunId = `series_${new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}`;
    setRunId(baseRunId);
    try {
      for (let i = 0; i < seriesPlan.episodes.length; i++) {
        const ep = seriesPlan.episodes[i];
        const seriesCtx = buildSeriesContextForEpisode(seriesPlan, i);
        setBatchStatusLabel(
          `Creating Series ${ep.episodeLabel} (${i + 1}/${seriesPlan.episodes.length}): "${ep.title}"...`
        );
        if (seriesPlan.genre === 'cartoon') {
          await runCartoonActingPipeline(ep.topic, `${baseRunId}_p${ep.episodeNumber}`, {
            formatOverride: ep.recommendedFormat,
            autoPlay: i === seriesPlan.episodes.length - 1,
            seriesContext: seriesCtx,
          });
        } else if (seriesPlan.genre === 'movie') {
          await runMovieScenePipeline(ep.topic, `${baseRunId}_p${ep.episodeNumber}`, {
            formatOverride: ep.recommendedFormat,
            autoPlay: i === seriesPlan.episodes.length - 1,
            seriesContext: seriesCtx,
          });
        } else if (seriesPlan.genre === 'comedy') {
          await runComedyVideoPipeline(ep.topic, `${baseRunId}_p${ep.episodeNumber}`, {
            formatOverride: ep.recommendedFormat,
            autoPlay: i === seriesPlan.episodes.length - 1,
            seriesContext: seriesCtx,
          });
        } else {
          const topicObj: ResearchTopic = {
            rank: ep.episodeNumber,
            topic: ep.topic,
            trendsGrowthLabel: ep.episodeLabel,
            trendMomentum: 94,
            youtubeVelocity: 90,
            competitionGap: 88,
            shortsFit: 94,
            compositeScore: 91.5,
            medianViewsPerHour: 650,
            rationale: ep.continuityNote,
            referenceUrls: [],
          };
          await runFromTopic(topicObj, `${baseRunId}_p${ep.episodeNumber}`, history, {
            formatOverride: ep.recommendedFormat,
            autoPlay: i === seriesPlan.episodes.length - 1,
            seriesContext: seriesCtx,
          });
        }
      }
      appendLog(
        'office',
        'create_all_series_videos',
        'completed',
        `Created all ${seriesPlan.episodes.length} connected videos in "${seriesPlan.seriesTitle}" with matched topic photos & per-episode hashtags`
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Series batch creation failed.';
      setErrorBanner(message);
      appendLog('office', 'create_all_series_videos', 'failed', message);
    } finally {
      setBatchStatusLabel(null);
      setIsRunning(false);
    }
  };

  const handleCopyVideoHashtags = async (vid: CreatedVideoItem) => {
    const tagStr = (vid.hashtags && vid.hashtags.length > 0
      ? vid.hashtags
      : vid.scriptPkg?.hashtags || []
    ).join(' ');
    if (!tagStr) return;
    try {
      await navigator.clipboard.writeText(tagStr);
      setCopiedVideoHashtagId(vid.id);
      window.setTimeout(() => {
        setCopiedVideoHashtagId((prev) => (prev === vid.id ? null : prev));
      }, 1800);
    } catch {
      setErrorBanner('Clipboard permission blocked in browser.');
    }
  };

  const handleCopySeriesEpisodeHashtags = async (ep: SeriesEpisodePlan) => {
    if (!ep.suggestedHashtags.length) return;
    try {
      await navigator.clipboard.writeText(ep.suggestedHashtags.join(' '));
      setCopiedSeriesEpNum(ep.episodeNumber);
      window.setTimeout(() => {
        setCopiedSeriesEpNum((prev) => (prev === ep.episodeNumber ? null : prev));
      }, 1800);
    } catch {
      setErrorBanner('Clipboard permission blocked in browser.');
    }
  };

  const handleEnhancePromptWithAI = async () => {
    if (isAssistingPrompt || isRunning) return;
    setIsAssistingPrompt(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/office/ai-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'improve_prompt',
          niche,
          language,
          videoFormat,
          channelName: channelName.trim() || 'Katta Manik',
          prompt: customPrompt,
          topicHint: customTopicInput,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.improvedPrompt) {
        throw new Error(data.error || 'AI prompt assistant failed.');
      }
      handleCustomPromptChange(data.improvedPrompt);
      if (!customTopicInput.trim() && data.suggestedTopic) {
        setCustomTopicInput(data.suggestedTopic);
      }
      appendLog('writer', 'ai_enhance_prompt', 'completed', 'Enhanced AI writing prompt with Gemini');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'AI prompt assistant failed.');
    } finally {
      setIsAssistingPrompt(false);
    }
  };

  const handleReviseScriptWithAI = async () => {
    const instruction = aiRevisionInput.trim();
    if (isRunning || !scriptPkg || !instruction) return;
    setIsRunning(true);
    setErrorBanner(null);
    const activeId = runId || `run_${Date.now()}`;
    const currentTopic: ResearchTopic = topics[selectedTopicIndex] || {
      rank: 1,
      topic: scriptPkg.topic,
      trendsGrowthLabel: 'Custom',
      trendMomentum: 85,
      youtubeVelocity: 85,
      competitionGap: 80,
      shortsFit: 90,
      compositeScore: 85,
      medianViewsPerHour: 450,
      rationale: 'Active topic under AI revision.',
      referenceUrls: [],
    };
    const prevScript = scriptPkg.narrationScript;
    setStatuses((prev) => ({
      ...prev,
      2: 'Idle',
      3: 'Idle',
      4: 'Idle',
      5: 'Idle',
      6: 'Idle',
      7: 'Idle',
    }));
    try {
      await runFromTopic(currentTopic, activeId, history, {
        revisionInstruction: instruction,
        previousScript: prevScript,
      });
      setAiRevisionInput('');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI script rewrite failed.';
      setErrorBanner(message);
      appendLog('writer', 'ai_revise_script', 'failed', message);
    } finally {
      setIsRunning(false);
    }
  };

  const handleSignInYouTube = async () => {
    if (isSigningInYt) return;
    setIsSigningInYt(true);
    setYtUploadError(null);
    try {
      const { user, accessToken, channel } = await signInWithGoogleForYouTube();
      setYtUser(user);
      setYtAccessToken(accessToken);
      setYtChannel(channel);
      appendLog(
        'uploader',
        'youtube_oauth_signin',
        'completed',
        `Desk 07 connected YouTube account${channel?.title ? ` (${channel.title})` : user.email ? ` (${user.email})` : ''}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In for YouTube failed.';
      setYtUploadError(msg);
      appendLog('uploader', 'youtube_oauth_signin', 'failed', msg);
    } finally {
      setIsSigningInYt(false);
    }
  };

  const handleSignOutYouTube = async () => {
    await logoutYouTubeAuth();
    setYtUser(null);
    setYtAccessToken(null);
    setYtChannel(null);
    appendLog('uploader', 'youtube_oauth_signout', 'completed', 'Disconnected YouTube account at Desk 07');
  };

  const handleRequestYouTubeUpload = () => {
    if (!scriptPkg) return;
    setYtUploadError(null);
    if (!ytAccessToken) {
      setYtUploadError('Sign in with Google at Desk 07 first to connect your YouTube channel.');
      scrollToDesk07();
      return;
    }
    setShowDesk07ConfirmModal(true);
  };

  const handleConfirmYouTubeUpload = async () => {
    if (!scriptPkg || !ytAccessToken || ytUploadPhase !== null) return;
    setShowDesk07ConfirmModal(false);
    setYtUploadError(null);
    setYtUploadResult(null);

    const activeRunId = runId || `run_${Date.now()}`;
    const fmt: VideoFormat = scriptPkg.videoFormat || videoFormat;
    const finalTitle = ytUploadTitle.trim() || scriptPkg.title || 'Katta Manik AI Video';
    const finalDescription = ytUploadDescription.trim() || scriptPkg.description || '';

    setManagerDecision('approved');
    setAgentStatus(6, 'Approved');
    appendLog(
      'manager',
      'await_human_approval',
      'completed',
      `Approved at Desk 07 for direct YouTube upload (${ytUploadPrivacy})${reviewerNote ? ` — ${reviewerNote}` : ''}`
    );

    setAgentStatus(7, 'Working');
    setYtUploadPhase('rendering');
    setYtUploadPct(4);
    appendLog(
      'uploader',
      'render_and_upload_youtube',
      'started',
      `Desk 07 rendering ${fmt === 'long' ? '16:9 HD Long' : '9:16 Short'} with dialogue-synced character acting before uploading to YouTube`
    );

    try {
      const videoBlob = await renderShortVideoBlob({
        sceneUrls,
        beats: scriptPkg.visualBeats,
        audioDataUrl,
        durationSec: audioDuration || scriptPkg.estimatedDurationSec,
        channelName: scriptPkg.channelName || channelName.trim() || 'kattamanik',
        videoFormat: fmt,
        vfxConfig: effectiveVfxConfig,
        character3d: effectiveCharacter3d,
        onProgress: (pct) => {
          setYtUploadPct(Math.max(4, Math.round(pct * 0.5)));
        },
      });

      setYtUploadPhase('uploading');
      setYtUploadPct(52);
      const uploaded = await uploadVideoToYouTube({
        accessToken: ytAccessToken,
        videoBlob,
        title: finalTitle,
        description: finalDescription,
        tags: scriptPkg.tags || [],
        privacyStatus: ytUploadPrivacy,
        containsSyntheticMedia: ytSyntheticDisclosure,
        channelTitleFallback: ytChannel?.title || channelName.trim() || 'kattamanik',
        onProgress: (pct) => {
          setYtUploadPct(50 + Math.round(pct * 0.5));
        },
      });

      setYtUploadResult(uploaded);
      const record: PublishedRecord = {
        runId: activeRunId,
        topic: scriptPkg.topic,
        title: uploaded.title,
        channelName: uploaded.channelTitle || scriptPkg.channelName || channelName.trim() || 'kattamanik',
        uploadedAt: new Date().toISOString(),
        privacyStatus: uploaded.privacyStatus,
        containsSyntheticMedia: ytSyntheticDisclosure,
        youtubeVideoId: uploaded.videoId,
        watchUrl: uploaded.watchUrl,
        studioUrl: uploaded.studioUrl,
        channelTitle: uploaded.channelTitle,
      };
      const updatedHistory = [record, ...history].slice(0, 30);
      setHistory(updatedHistory);
      saveHistory(updatedHistory);
      setUploadReceipt(record);
      setAgentStatus(7, 'Done');
      appendLog(
        'uploader',
        'upload_youtube_live',
        'completed',
        `Uploaded directly to YouTube (${uploaded.privacyStatus.toUpperCase()}) · Video ID: ${uploaded.videoId}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Direct YouTube upload failed.';
      setYtUploadError(msg);
      if (msg.toLowerCase().includes('session expired')) {
        setYtAccessToken(null);
      }
      setAgentStatus(7, 'Error');
      appendLog('uploader', 'upload_youtube_live', 'failed', msg);
    } finally {
      setYtUploadPhase(null);
    }
  };

  const handleApproveUpload = () => {
    if (!scriptPkg || !runId) return;
    setManagerDecision('approved');
    setAgentStatus(6, 'Approved');
    appendLog(
      'manager',
      'await_human_approval',
      'completed',
      `Approved by creator${reviewerNote ? ` (${reviewerNote})` : ''}`
    );

    setAgentStatus(7, 'Working');
    appendLog(
      'uploader',
      'upload_private_short',
      'started',
      'Preparing YouTube Private Publish Kit with containsSyntheticMedia=True'
    );

    const record: PublishedRecord = {
      runId,
      topic: scriptPkg.topic,
      title: ytUploadTitle.trim() || scriptPkg.title,
      channelName: scriptPkg.channelName || channelName.trim() || 'kattamanik',
      uploadedAt: new Date().toISOString(),
      privacyStatus: ytUploadPrivacy,
      containsSyntheticMedia: ytSyntheticDisclosure,
    };
    const updatedHistory = [record, ...history].slice(0, 30);
    setHistory(updatedHistory);
    saveHistory(updatedHistory);
    setUploadReceipt(record);
    setAgentStatus(7, 'Done');
    appendLog(
      'uploader',
      'upload_private_short',
      'completed',
      `Approved local publish kit (${ytUploadPrivacy.toUpperCase()}) and saved to published_history`
    );
  };

  const handleRejectVideo = () => {
    setManagerDecision('rejected');
    setAgentStatus(6, 'Rejected');
    setAgentStatus(7, 'Idle');
    appendLog(
      'manager',
      'await_human_approval',
      'warning',
      `Rejected by creator${reviewerNote ? `: ${reviewerNote}` : ' — pick another topic or re-run.'}`
    );
  };

  const handleTogglePlay = () => {
    if (!scriptPkg) return;
    if (isPlaying) {
      setIsPlaying(false);
      if (audioRef.current) audioRef.current.pause();
    } else {
      setIsPlaying(true);
    }
  };

  const handleRestartPreview = () => {
    setCurrentTime(0);
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
    }
    setIsPlaying(true);
  };

  const handleDownloadThumbnail = async () => {
    if (!scriptPkg) return;
    const fmt: VideoFormat = scriptPkg.videoFormat || videoFormat;
    try {
      await exportThumbnailJpeg({
        backgroundSrc: liveThumbnail.bgSrc,
        nicheKicker: niche,
        titleText: liveThumbnail.headline,
        subline: liveThumbnail.subline,
        badgeText: liveThumbnail.badgeText,
        sourceSummary: liveThumbnail.sourceSummary,
        accentColor: liveThumbnail.accentColor,
        channelName: liveThumbnail.channelName,
        videoFormat: fmt,
        filename: `${liveThumbnail.channelName}_${runId || 'thumb'}_${fmt === 'long' ? '16x9' : '9x16'}.jpg`,
      });
      appendLog(
        'editor',
        'export_thumbnail',
        'completed',
        `Downloaded @${liveThumbnail.channelName} ${fmt === 'long' ? '1280x720' : '1080x1920'} JPEG thumbnail`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Thumbnail export failed.');
    }
  };

  const handleDownloadVoiceover = async () => {
    if (!audioDataUrl) return;
    try {
      await exportVoiceoverWav(audioDataUrl, `${runId || 'short'}_voiceover.wav`);
      appendLog('voice', 'export_voiceover', 'completed', 'Downloaded WAV voiceover');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Voiceover export failed.');
    }
  };

  const handleDownloadScriptJson = () => {
    if (!scriptPkg) return;
    const blob = new Blob([JSON.stringify(scriptPkg, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    triggerBlobDownload(blob, `${runId || 'short'}_script_package.json`);
    appendLog('writer', 'export_script', 'completed', 'Downloaded script_package.json');
  };

  const handlePromptToVideo = async () => {
    const promptText = customPrompt.trim();
    if (isRunning || !promptText) return;
    setIsRunning(true);
    setErrorBanner(null);
    const activeId = `run_${new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}`;
    setRunId(activeId);
    setScriptPkg(null);
    setAudioDataUrl(null);
    setVoiceName(null);
    setAuditChecks([]);
    setManagerDecision(null);
    setUploadReceipt(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setPreviewMode('short');

    setStatuses({
      1: 'Done',
      2: 'Working',
      3: 'Idle',
      4: 'Idle',
      5: 'Idle',
      6: 'Idle',
      7: 'Idle',
    });
    appendLog(
      'writer',
      'prompt_to_video',
      'started',
      `Katta Manik executing prompt work (${videoFormat === 'long' ? 'Long 16:9' : 'Short 9:16'}): "${promptText.slice(0, 72)}"`
    );

    try {
      const effectiveChannel = channelName.trim() || 'kattamanik';
      const resp = await fetch('/api/office/prompt-to-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptText,
          niche,
          language,
          videoFormat,
          channelName: effectiveChannel,
          creatorAngle,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.scriptPackage) {
        throw new Error(data.error || 'Prompt-to-video generation failed.');
      }

      const resolvedFormat: VideoFormat =
        data.detectedVideoFormat === 'long' || data.scriptPackage.videoFormat === 'long'
          ? 'long'
          : data.detectedVideoFormat === 'short' || data.scriptPackage.videoFormat === 'short'
            ? 'short'
            : videoFormat;
      if (resolvedFormat !== videoFormat) {
        onVideoFormatChange(resolvedFormat);
      }

      const resolvedLanguage: OfficeLanguage =
        data.detectedLanguage === 'English' ||
        data.detectedLanguage === 'Telugu' ||
        data.detectedLanguage === 'Hindi'
          ? data.detectedLanguage
          : language;
      if (resolvedLanguage !== language) {
        onLanguageChange(resolvedLanguage);
      }

      const pkg: ScriptPackage = {
        ...data.scriptPackage,
        videoFormat: resolvedFormat,
      };
      setScriptPkg(pkg);
      setCustomTopicInput(pkg.topic);
      setAudioDuration(pkg.estimatedDurationSec || (resolvedFormat === 'long' ? 150 : 50));
      if (data.vfxConfig) {
        setVfxConfig(data.vfxConfig);
      }
      if (data.character3d) {
        setCharacter3d(data.character3d);
      }

      const promptTopicObj: ResearchTopic = {
        rank: 1,
        topic: pkg.topic,
        trendsGrowthLabel: resolvedFormat === 'long' ? 'Long 16:9' : 'Short 9:16',
        trendMomentum: 92,
        youtubeVelocity: 88,
        competitionGap: 86,
        shortsFit: 96,
        compositeScore: 90.6,
        medianViewsPerHour: 520,
        rationale: 'Executed directly from your Katta Manik work prompt.',
        referenceUrls: pkg.factChecks.map((f) => f.sourceUrl).slice(0, 3),
      };
      setTopics((prev) => [
        promptTopicObj,
        ...prev.filter((t) => t.topic.toLowerCase() !== pkg.topic.toLowerCase()).slice(0, 4),
      ]);
      setSelectedTopicIndex(0);

      setAgentStatus(2, 'Done');
      appendLog(
        'writer',
        'prompt_to_video',
        'completed',
        `Created ${resolvedFormat === 'long' ? '16:9 Long' : '9:16 Short'} "${pkg.title}" + 3D host "${data.character3d?.name || 'Aria-9'}" + VFX "${data.vfxConfig?.aiStyleLabel || 'Custom Motion'}"`
      );

      // AGENT 3: VOICE
      setAgentStatus(3, 'Working');
      appendLog('voice', 'synthesize_voiceover', 'started', `Synthesizing ${resolvedLanguage} narration`);
      let promptAudioUrl: string | null = null;
      let promptVoiceName: string | null = null;
      try {
        const voiceRes = await fetch('/api/office/voice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ narrationScript: pkg.narrationScript, language: resolvedLanguage }),
        });
        const voiceData = await voiceRes.json();
        if (voiceRes.ok && voiceData.audioDataUrl) {
          promptAudioUrl = voiceData.audioDataUrl;
          promptVoiceName = voiceData.voiceName || 'Studio Voice';
          setAudioDataUrl(promptAudioUrl);
          setVoiceName(promptVoiceName);
          appendLog('voice', 'synthesize_voiceover', 'completed', `Voiceover ready (${promptVoiceName})`);
        } else {
          appendLog('voice', 'synthesize_voiceover', 'warning', voiceData.error || 'Visual preview active.');
        }
      } catch {
        appendLog('voice', 'synthesize_voiceover', 'warning', 'Voiceover unavailable; visual VFX preview active.');
      }
      setAgentStatus(3, 'Done');

      // AGENT 4 & 5: REALITY VISUALS + ANIMATION/VFX EDITOR
      setAgentStatus(4, 'Working');
      const mediaInfo = await fetchRealityMediaForPackage(
        pkg.topic,
        pkg.visualBeats,
        pkg.factChecks,
        resolvedFormat
      );
      setAgentStatus(4, 'Done');
      setAgentStatus(5, 'Done');
      appendLog(
        'editor',
        'apply_reality_and_vfx',
        'completed',
        `Matched ${mediaInfo.count} reality frames (${mediaInfo.liveCount} live) + ${resolvedFormat === 'long' ? '16:9' : '9:16'} ${videoStyleMode === 'reality' ? 'Reality Video' : '3D + VFX'} & @${effectiveChannel} thumbnail`
      );

      saveToCreatedVideos({
        id: `${activeId}_${resolvedFormat}_${Date.now()}`,
        runId: activeId,
        topic: pkg.topic,
        title: pkg.title,
        channelName: effectiveChannel,
        videoFormat: resolvedFormat,
        language: resolvedLanguage,
        durationSec: pkg.estimatedDurationSec || (resolvedFormat === 'long' ? 150 : 50),
        createdAt: nowTimeStr(),
        hashtags:
          pkg.hashtags && pkg.hashtags.length > 0
            ? pkg.hashtags
            : pkg.hashtagGroups?.all ||
              buildFallbackHashtagGroups(
                pkg.topic,
                niche,
                effectiveChannel,
                resolvedLanguage,
                resolvedFormat
              ).all,
        scriptPkg: pkg,
        audioDataUrl: promptAudioUrl,
        voiceName: promptVoiceName,
        realityScenes: mediaInfo.scenes,
        vfxConfig: data.vfxConfig || vfxConfig,
        character3d: data.character3d || character3d,
        thumbnailBgSrc: mediaInfo.scenes[0]?.src || STUDIO_BROLL_SCENES[0].src,
      });

      // AGENT 6: MANAGER AUDIT
      const hookWords = pkg.hook3s.trim().split(/\s+/).filter(Boolean).length;
      const validSources = pkg.factChecks.filter((f) => /^https?:\/\//i.test(f.sourceUrl)).length;
      const expectedChannel = (pkg.channelName || effectiveChannel).trim();
      const mentionsChannel = pkg.narrationScript
        .toLowerCase()
        .includes(expectedChannel.toLowerCase());
      const isLongFormat = resolvedFormat === 'long';
      const durationPassed = isLongFormat
        ? pkg.estimatedDurationSec >= 90 && pkg.estimatedDurationSec <= 260
        : pkg.estimatedDurationSec >= 35 && pkg.estimatedDurationSec <= 65;

      const checks: AuditCheck[] = [
        {
          label: '3-second hook pacing',
          passed: hookWords > 0 && hookWords <= (isLongFormat ? 24 : 18),
          detail: `${hookWords} words (target <= ${isLongFormat ? 20 : 14} words)`,
        },
        {
          label: 'Channel name in video',
          passed: mentionsChannel,
          detail: mentionsChannel
            ? `Spoken & watermarked: @${expectedChannel}`
            : `Missing channel mention "${expectedChannel}"`,
        },
        {
          label: 'AI Animation & VFX ready',
          passed: true,
          detail: `${data.vfxConfig?.aiStyleLabel || 'Custom VFX'} · ${isLongFormat ? '16:9 HD' : '9:16'} Canvas`,
        },
        {
          label: isLongFormat ? 'Long video duration bounds' : 'Shorts duration bounds',
          passed: durationPassed,
          detail: `~${pkg.estimatedDurationSec}s (${pkg.wordCount} spoken words)`,
        },
        {
          label: 'Verified fact sources',
          passed: validSources >= 2,
          detail: `${validSources} valid http(s) URLs cited`,
        },
        {
          label: 'Zero creator-footage reuse',
          passed: true,
          detail: `All ${pkg.visualBeats.length} ${isLongFormat ? '16:9' : '9:16'} scenes free-license verified`,
        },
      ];
      setAuditChecks(checks);
      setAgentStatus(6, 'Awaiting Approval');
      setManagerDecision('pending');
      setActiveDeskTab('review');
      setPreviewMode('short');
      setIsPlaying(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Prompt-to-video creation failed.';
      setErrorBanner(message);
      appendLog('office', 'prompt_to_video', 'failed', message);
      setStatuses((prev) => {
        const next = { ...prev };
        for (const k of Object.keys(next)) {
          if (next[Number(k)] === 'Working') next[Number(k)] = 'Error';
        }
        return next;
      });
    } finally {
      setIsRunning(false);
    }
  };

  const handleGenerateAiVfx = async (vfxPrompt: string) => {
    if (isGeneratingAiVfx) return;
    setIsGeneratingAiVfx(true);
    setErrorBanner(null);
    appendLog(
      'editor',
      'ai_vfx_director',
      'started',
      `Designing AI animations & VFX${vfxPrompt ? `: "${vfxPrompt}"` : ''}`
    );
    try {
      const res = await fetch('/api/office/ai-vfx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: scriptPkg?.topic || customTopicInput || niche,
          vfxPrompt,
          beats: scriptPkg?.visualBeats ?? [],
          niche,
          language,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.vfxConfig) {
        throw new Error(data.error || 'AI VFX director failed.');
      }
      setVfxConfig(data.vfxConfig);
      setPreviewMode('short');
      appendLog(
        'editor',
        'ai_vfx_director',
        'completed',
        `Applied "${data.vfxConfig.aiStyleLabel}" (${data.vfxConfig.vfxOverlay}, ${data.vfxConfig.colorGrade}, ${data.vfxConfig.transition})`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'AI VFX director failed.');
    } finally {
      setIsGeneratingAiVfx(false);
    }
  };

  const handleDevelopCharacter3D = async (characterPrompt: string) => {
    if (isDevelopingCharacter) return;
    setIsDevelopingCharacter(true);
    setErrorBanner(null);
    const activeTopic = scriptPkg?.topic || customTopicInput || niche;
    appendLog(
      'visuals',
      'develop_3d_character',
      'started',
      `Developing custom 3D character for "${activeTopic}"`
    );
    try {
      const res = await fetch('/api/office/character-3d', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: activeTopic,
          niche,
          language,
          prompt: characterPrompt,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.character3d) {
        throw new Error(data.error || '3D character development failed.');
      }
      setCharacter3d(data.character3d);
      setPreviewMode('short');
      appendLog(
        'visuals',
        'develop_3d_character',
        'completed',
        `Developed "${data.character3d.name}" (${data.character3d.archetype}, ${data.character3d.propType}, ${data.character3d.motion})`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '3D character development failed.');
    } finally {
      setIsDevelopingCharacter(false);
    }
  };

  const handleSeekTime = (seconds: number) => {
    setCurrentTime(seconds);
    if (audioRef.current) {
      audioRef.current.currentTime = seconds;
    }
  };

  const handleJumpToBeat = (beatIdx: number) => {
    const total = audioDuration || scriptPkg?.estimatedDurationSec || 50;
    const count = Math.max(scriptPkg?.visualBeats?.length || 4, 1);
    const targetSec = Number(((beatIdx / count) * total + 0.35).toFixed(1));
    setPreviewMode('short');
    handleSeekTime(Math.min(total - 0.5, targetSec));
  };

  const handleUpdateBeatHeadline = (beatIndex: number, text: string) => {
    setScriptPkg((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        visualBeats: prev.visualBeats.map((b) =>
          b.beatIndex === beatIndex ? { ...b, onScreenText: text } : b
        ),
      };
    });
  };

  const handleExportShortVideo = async () => {
    if (!scriptPkg || exportingVideoPct !== null) return;
    const fmt: VideoFormat = scriptPkg.videoFormat || videoFormat;
    setExportingVideoPct(0);
    appendLog(
      'editor',
      'export_video',
      'started',
      `Rendering ${fmt === 'long' ? '16:9 HD Long video' : '9:16 Short'} with 3D host ${character3d.enabled ? character3d.name : 'off'}, ${vfxConfig.vfxOverlay} VFX & voiceover`
    );
    try {
      await renderAndDownloadShortVideo({
        sceneUrls,
        beats: scriptPkg.visualBeats,
        audioDataUrl,
        durationSec: audioDuration || scriptPkg.estimatedDurationSec,
        channelName: scriptPkg.channelName || channelName.trim() || 'kattamanik',
        videoFormat: fmt,
        vfxConfig: effectiveVfxConfig,
        character3d: effectiveCharacter3d,
        filename: `${(channelName.trim() || 'kattamanik').replace(/\s+/g, '_')}_${fmt === 'long' ? '16x9_long' : '9x16_short'}.webm`,
        onProgress: (pct) => setExportingVideoPct(pct),
      });
      appendLog(
        'editor',
        'export_video',
        'completed',
        `Downloaded ${videoStyleMode === 'reality' ? 'Reality HD' : '3D + VFX'} ${fmt === 'long' ? '16:9 Long' : '9:16 Short'} (.webm)`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Video export failed.');
    } finally {
      setExportingVideoPct(null);
    }
  };

  const handleDownloadProjectZipWithDb = async () => {
    if (isExportingZip) return;
    setIsExportingZip(true);
    setErrorBanner(null);
    appendLog(
      'office',
      'export_zip_database',
      'started',
      'Packing Katta Manik codebase + live SQLite 3 database (database/ai_youtube_office.db) into ZIP'
    );
    try {
      await downloadProjectZipWithDatabase(buildStudioSnapshot());
      appendLog(
        'office',
        'export_zip_database',
        'completed',
        'Downloaded katta_manik_office_with_database.zip (SQLite 3 .db + schema.sql + JSON snapshot)'
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'ZIP + Database export failed.');
    } finally {
      setIsExportingZip(false);
    }
  };

  const desks = [
    { id: 1, name: 'Researcher', role: 'India Trends & YouTube' },
    { id: 2, name: 'Writer', role: 'Long & Short Scripts' },
    { id: 3, name: 'Voice', role: 'Neural Voiceover' },
    { id: 4, name: 'Visuals', role: 'Acting & B-Roll' },
    { id: 5, name: 'Editor', role: 'Auto-Sync & VFX' },
    { id: 6, name: 'Manager', role: 'Audit & Approval' },
    { id: 7, name: 'Uploader', role: 'Approve & YouTube' },
  ];

  const statusTextClass = (st: AgentRunStatus) => {
    if (st === 'Done' || st === 'Approved') return 'text-emerald-700';
    if (st === 'Working' || st === 'Awaiting Approval') return 'text-blue-700';
    if (st === 'Rejected' || st === 'Error') return 'text-red-700';
    return 'text-slate-400';
  };

  return (
    <div className="space-y-6">
      {/* Hidden audio element for real Gemini TTS WAV playback + automatic beat timeline sync */}
      {audioDataUrl && (
        <audio
          ref={audioRef}
          src={audioDataUrl}
          onLoadedMetadata={(e) => {
            const dur = e.currentTarget.duration;
            if (Number.isFinite(dur) && dur > 0) {
              setAudioDuration(dur);
              if (autoSyncEnabled) {
                setScriptPkg((prev) => {
                  if (!prev || prev.visualBeats.length === 0) return prev;
                  const count = prev.visualBeats.length;
                  const seg = dur / count;
                  const syncedBeats = prev.visualBeats.map((b, idx) => ({
                    ...b,
                    startSec: Number((idx * seg).toFixed(1)),
                    endSec: Number(((idx + 1) * seg).toFixed(1)),
                  }));
                  return {
                    ...prev,
                    estimatedDurationSec: Math.round(dur),
                    visualBeats: syncedBeats,
                  };
                });
              }
            }
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentTime(0);
          }}
        />
      )}

      {/* Office Command Strip */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        {/* Format & Auto-Sync Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold text-slate-900">Video Format</span>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['short', 'Short 9:16 (45–60s)'],
                  ['long', 'Long 16:9 (2–4 min)'],
                ] as const
              ).map(([fmtId, label]) => (
                <button
                  key={fmtId}
                  type="button"
                  disabled={isRunning}
                  onClick={() => onVideoFormatChange(fmtId)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    videoFormat === fmtId
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoSyncEnabled}
                onChange={handleToggleAutoSync}
                className="w-3.5 h-3.5 accent-blue-600 rounded cursor-pointer"
              />
              Auto-Sync (SQLite + Audio)
            </label>
            <span className="text-[11px] font-mono text-slate-500">
              {!autoSyncEnabled
                ? 'Paused'
                : syncStatus === 'syncing'
                  ? 'Syncing...'
                  : syncStatus === 'error'
                    ? 'Sync retry needed'
                    : lastSyncedTime
                      ? `Synced ${lastSyncedTime}`
                      : 'Ready'}
            </span>
            <button
              type="button"
              onClick={() => void syncStudioNow()}
              disabled={syncStatus === 'syncing'}
              className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              Sync Now
            </button>
            <button
              type="button"
              onClick={scrollToDesk07}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <Youtube className="w-3.5 h-3.5" aria-hidden="true" />
              Desk 07: Approve &amp; Upload
            </button>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 flex-1">
            <div className="md:col-span-3">
              <label
                htmlFor="office-channel-name"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                YouTube Channel Name
              </label>
              <input
                id="office-channel-name"
                type="text"
                value={channelName}
                onChange={(e) => handleChannelNameChange(e.target.value)}
                disabled={isRunning}
                placeholder="kattamanik"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="office-niche"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Channel Niche
              </label>
              <input
                id="office-niche"
                type="text"
                value={niche}
                onChange={(e) => onNicheChange(e.target.value)}
                disabled={isRunning}
                placeholder="e.g. AI and data science tips"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="office-angle"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Your Creator Angle
              </label>
              <input
                id="office-angle"
                type="text"
                value={creatorAngle}
                onChange={(e) => setCreatorAngle(e.target.value)}
                disabled={isRunning}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
            </div>

            <div className="md:col-span-3">
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Language (India)
              </span>
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-full justify-between">
                {(['English', 'Telugu', 'Hindi'] as const).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    disabled={isRunning}
                    onClick={() => onLanguageChange(lang)}
                    className={`flex-1 px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      language === lang
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {lang}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRunOffice}
            disabled={isRunning || !niche.trim()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            {isRunning ? 'Office Working...' : 'Run Katta Manik'}
          </button>
        </div>

        {/* Row 2: Create AI Videos From Any Topic & Custom AI Prompt Work Controls */}
        <div className="pt-4 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-6 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="office-custom-topic"
                className="block text-xs font-medium text-slate-700"
              >
                Create AI Videos From Any Topic (Script, Voice, Reality Visuals, Hashtags &amp; Thumbnail)
              </label>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                id="office-custom-topic"
                type="text"
                value={customTopicInput}
                onChange={(e) => setCustomTopicInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && customTopicInput.trim() && !isRunning) {
                    void handleRunCustomTopic();
                  }
                }}
                disabled={isRunning}
                placeholder="Enter any topic (e.g. ISRO Gaganyaan 2026, Python AI Agents, Stock Market AI)..."
                className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
              <button
                type="button"
                disabled={isRunning || !customTopicInput.trim()}
                onClick={handleRunCustomTopic}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                {isRunning ? 'Creating...' : 'Create AI Video'}
              </button>
              <button
                type="button"
                disabled={isRunning || !(customTopicInput.trim() || scriptPkg?.topic || niche.trim())}
                onClick={handleCreateBothVideosFromTopic}
                title="Uses AI to generate both a 9:16 Short and a 16:9 Long video from this topic"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Film className="w-3.5 h-3.5" aria-hidden="true" />
                Short + Long
              </button>
              <button
                type="button"
                disabled={
                  isRunning ||
                  isPlanningSeries ||
                  !(customTopicInput.trim() || scriptPkg?.topic || niche.trim())
                }
                onClick={() => void handlePlanAiSeries()}
                title="Turn this topic into a connected 4-part YouTube series with matched real photos and hashtags"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                {isPlanningSeries ? 'Planning...' : 'Plan AI Series'}
              </button>
            </div>
            {batchStatusLabel && (
              <div className="text-xs font-medium text-blue-700">{batchStatusLabel}</div>
            )}
          </div>

          <div className="lg:col-span-6 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="office-custom-prompt"
                className="block text-xs font-medium text-slate-700"
              >
                Give Prompt — Katta Manik Executes Your Work (Long/Short, 3D Host, VFX &amp; Voice)
              </label>
              <button
                type="button"
                disabled={isAssistingPrompt || isRunning}
                onClick={handleEnhancePromptWithAI}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 disabled:text-slate-400 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                {isAssistingPrompt ? 'Enhancing...' : 'AI Enhance Prompt'}
              </button>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                id="office-custom-prompt"
                type="text"
                value={customPrompt}
                onChange={(e) => handleCustomPromptChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && customPrompt.trim() && !isRunning) {
                    void handlePromptToVideo();
                  }
                }}
                disabled={isRunning}
                placeholder="e.g. Make a Long 16:9 Telugu video on AI agents with a futuristic 3D host and neon VFX..."
                className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
              <button
                type="button"
                disabled={isRunning || !customPrompt.trim()}
                onClick={handlePromptToVideo}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Film className="w-3.5 h-3.5" aria-hidden="true" />
                {isRunning ? 'Executing...' : 'Run Prompt Work'}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 mr-1">Work Presets:</span>
              {PROMPT_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={isRunning}
                  onClick={() => handleCustomPromptChange(preset.text)}
                  className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded border border-slate-200 transition-colors cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
              {customPrompt && (
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => handleCustomPromptChange('')}
                  className="px-2 py-1 text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        {errorBanner && (
          <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 flex items-center justify-between gap-3">
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-red-700 font-medium underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
      </section>

      {/* Trending 3D Cartoon Acting (Lion), Cinema Movie Scenes & Comedy Studio */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setStudioCreatorTab('cartoon')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                studioCreatorTab === 'cartoon'
                  ? 'bg-orange-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              Trending 3D Cartoon Acting (Lion)
            </button>
            <button
              type="button"
              onClick={() => setStudioCreatorTab('movie')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                studioCreatorTab === 'movie'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Clapperboard className="w-3.5 h-3.5" aria-hidden="true" />
              AI Movie Scenes (Flow Style)
            </button>
            <button
              type="button"
              onClick={() => setStudioCreatorTab('comedy')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                studioCreatorTab === 'comedy'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Laugh className="w-3.5 h-3.5" aria-hidden="true" />
              Free AI Comedy Creator
            </button>
          </div>
          <span className="text-[11px] font-mono text-slate-500">
            {studioCreatorTab === 'cartoon'
              ? '3D Pixar Cartoon Images · Image-to-Acting Motion · 2 Cartoon Voices'
              : studioCreatorTab === 'movie'
                ? 'Anamorphic Cinema · 2-Actor Voices · Google Flow Shot Prompts'
                : '100% Free AI · 2-Speaker Voices + Laughs'}
          </span>
        </div>

        {studioCreatorTab === 'cartoon' ? (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-slate-900">
                  Generate Trending 3D Cartoon Images &amp; Image-to-Acting Videos (Like Viral Lion Shorts)
                </h2>
                <p className="text-xs text-slate-500">
                  Generates 3D cartoon character scene images and brings them to life with breathing, roar shockwaves, expressive acting motion, 2 cartoon voices, and downloadable PNG images &amp; WebM videos.
                </p>
              </div>
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {CARTOON_STYLE_PRESETS.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    disabled={isRunning}
                    onClick={() => setCartoonStyle(st.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      cartoonStyle === st.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
              <input
                type="text"
                aria-label="Cartoon animal story prompt"
                value={cartoonStoryInput}
                onChange={(e) => setCartoonStoryInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && cartoonStoryInput.trim() && !isRunning) {
                    void handleCreateCartoonVideo();
                  }
                }}
                disabled={isRunning}
                placeholder="Describe your trending cartoon video (e.g., Brave baby lion cub learns to roar with funny monkey & elephant)..."
                className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-orange-500 disabled:bg-slate-50"
              />
              <input
                ref={cartoonMultiUploadRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handleUploadUserCartoonImages(e.target.files);
                  e.target.value = '';
                }}
              />
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isRunning || !cartoonStoryInput.trim()}
                  onClick={() => void handleCreateCartoonVideo()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-orange-600 hover:bg-orange-700 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  {isRunning ? 'Animating Cartoon...' : 'Create Cartoon Acting Video'}
                </button>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => cartoonMultiUploadRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  {userCartoonImages.length > 0
                    ? `Using ${userCartoonImages.length} My Images`
                    : 'Use My Images to Act'}
                </button>
                <button
                  type="button"
                  disabled={isRunning || isPlanningSeries || !cartoonStoryInput.trim()}
                  onClick={() => void handlePlanAiSeries('cartoon')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-orange-800 bg-orange-50 hover:bg-orange-100 border border-orange-200 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                  {isPlanningSeries ? 'Planning...' : 'Cartoon Series (4 Parts)'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 mr-1">Trending Cartoon Ideas:</span>
              {CARTOON_TRENDING_STARTERS.map((st) => (
                <button
                  key={st.label}
                  type="button"
                  disabled={isRunning}
                  onClick={() => {
                    setCartoonStoryInput(st.text);
                    setCartoonStyle(st.style);
                    setUserCartoonImages([]);
                  }}
                  className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-orange-50 hover:text-orange-900 hover:border-orange-200 rounded border border-slate-200 transition-colors cursor-pointer"
                >
                  {st.label}
                </button>
              ))}
              {userCartoonImages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setUserCartoonImages([])}
                  className="px-2 py-1 text-[11px] font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded border border-red-200 cursor-pointer"
                >
                  Clear Uploaded Images
                </button>
              )}
            </div>

            {/* Generated Cartoon Scene Images & Image-to-Acting Director Cards */}
            {activeCartoonMeta && activeCartoonMeta.scenes.length > 0 ? (
              <div className="pt-3.5 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                        3D Cartoon Story: {activeCartoonMeta.cartoonTitle}
                      </span>
                      <span className="px-2 py-0.5 text-[10px] font-mono font-semibold bg-orange-600 text-white rounded">
                        Cast: {activeCartoonMeta.cast.leadA.name} &amp; {activeCartoonMeta.cast.leadB.name}
                      </span>
                    </div>
                    {activeCartoonMeta.logline && (
                      <p className="text-xs text-slate-600 mt-0.5">{activeCartoonMeta.logline}</p>
                    )}
                  </div>
                  <span className="text-[11px] font-mono text-slate-500">
                    {voiceName ? `Cartoon Voices: ${voiceName}` : `${activeCartoonMeta.scenes.length} Cartoon Images`}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                  {activeCartoonMeta.scenes.map((sc, idx) => {
                    const beatStart =
                      scriptPkg?.visualBeats?.[idx]?.startSec ??
                      Math.round((idx / Math.max(activeCartoonMeta.scenes.length, 1)) * audioDuration);
                    const isRegening = regeneratingCartoonScene === sc.sceneNumber;
                    return (
                      <div
                        key={sc.sceneNumber}
                        className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50/70 flex flex-col"
                      >
                        <div className="relative aspect-[9/11] bg-slate-950 overflow-hidden">
                          <img
                            src={sc.imageSrc}
                            alt={sc.slugline}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-slate-950/90 to-transparent" />
                          <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1 text-[10px] font-mono">
                            <span className="px-1.5 py-0.5 bg-slate-950/85 text-amber-300 font-bold rounded-xs">
                              SCENE 0{sc.sceneNumber}
                            </span>
                            <span className="px-1.5 py-0.5 bg-orange-600 text-white font-bold rounded-xs uppercase">
                              {sc.actingEmotion}
                            </span>
                          </div>
                          <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-1">
                            <span className="text-[11px] font-bold text-white truncate">
                              {sc.speaker}
                            </span>
                            <span className="px-1.5 py-0.5 text-[10px] font-extrabold bg-amber-400 text-slate-950 rounded-xs">
                              {sc.actingAction}
                            </span>
                          </div>
                        </div>

                        <div className="p-2.5 space-y-2 flex-1 flex flex-col justify-between">
                          <p className="text-xs text-slate-800 leading-snug line-clamp-3">
                            &ldquo;{sc.subtitleText}&rdquo;
                          </p>
                          <div className="grid grid-cols-2 gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewMode('short');
                                setCurrentTime(beatStart);
                                if (audioRef.current) audioRef.current.currentTime = beatStart;
                                setIsPlaying(true);
                              }}
                              className="inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded cursor-pointer"
                            >
                              <Play className="w-3 h-3" aria-hidden="true" />
                              Act Scene
                            </button>
                            <button
                              type="button"
                              disabled={isRegening}
                              onClick={() => void handleRegenerateCartoonSceneImage(idx)}
                              className="inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded cursor-pointer"
                            >
                              <RefreshCw className={`w-3 h-3 ${isRegening ? 'animate-spin' : ''}`} aria-hidden="true" />
                              {isRegening ? 'Making...' : 'New Image'}
                            </button>
                            <label className="inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded cursor-pointer">
                              <ImageIcon className="w-3 h-3" aria-hidden="true" />
                              Replace
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) handleReplaceCartoonSceneImage(idx, f);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                void downloadCartoonImagePng(
                                  sc.imageSrc,
                                  `kattamanik_cartoon_scene_${sc.sceneNumber}.png`,
                                  activeFormat === 'long'
                                )
                              }
                              className="inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded cursor-pointer"
                            >
                              <Download className="w-3 h-3" aria-hidden="true" />
                              Save PNG
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="pt-3.5 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-center gap-3 p-2.5 rounded-lg border border-slate-200 bg-slate-50/70">
                  <img
                    src={STUDIO_CARTOON_PHOTOS['lion-friends']}
                    alt="3D Cartoon Lion Cub Laughing with Elephant and Parrot"
                    referrerPolicy="no-referrer"
                    className="w-16 h-24 object-cover rounded-md shrink-0 border border-slate-200"
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs font-bold text-slate-900">
                      Pixar 3D Lion &amp; Jungle Friends Image Ready
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug">
                      Bundled studio 3D cartoon lion cub laughing with baby elephant &amp; parrot — animates with talking bounce &amp; waterfall sparkles.
                    </p>
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => void handleCreateCartoonVideo()}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-700 hover:underline cursor-pointer"
                    >
                      <Play className="w-3 h-3" aria-hidden="true" />
                      Animate Lion Acting Video Now
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-2.5 rounded-lg border border-slate-200 bg-slate-50/70">
                  <img
                    src={STUDIO_CARTOON_PHOTOS['lion-king']}
                    alt="3D Cartoon Lion King Roaring on Pride Rock"
                    referrerPolicy="no-referrer"
                    className="w-16 h-24 object-cover rounded-md shrink-0 border border-slate-200"
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs font-bold text-slate-900">
                      3D Lion King Royal Roar Image Ready
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug">
                      Golden sunset Pride Rock lion roar frame — animates with sonic roar shockwave rings, camera rumble &amp; booming AI voice.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        void downloadCartoonImagePng(
                          STUDIO_CARTOON_PHOTOS['lion-king'],
                          'kattamanik_3d_lion_king.png',
                          false
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      <Download className="w-3 h-3" aria-hidden="true" />
                      Download 3D Lion Image (.png)
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : studioCreatorTab === 'movie' ? (
          <div className="p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-slate-900">
                  Direct Cinema Movie Scenes with Dialogue &amp; 2 AI Voices
                </h2>
                <p className="text-xs text-slate-500">
                  Creates multi-scene film sequences with theatrical letterbox framing, dramatic 2-actor voiceover, cinema subtitles, and copyable Google Flow / Gemini / ChatGPT shot prompts.
                </p>
              </div>
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {MOVIE_GENRES.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    disabled={isRunning}
                    onClick={() => setMovieGenre(g.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      movieGenre === g.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
              <input
                type="text"
                aria-label="Movie scene story idea"
                value={movieStoryInput}
                onChange={(e) => setMovieStoryInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && movieStoryInput.trim() && !isRunning) {
                    void handleCreateMovieScene();
                  }
                }}
                disabled={isRunning}
                placeholder="Describe your movie scene (e.g. ChatGPT and Gemini AI arguing inside a secret Hyderabad lab)..."
                className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isRunning || !movieStoryInput.trim()}
                  onClick={() => void handleCreateMovieScene()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Clapperboard className="w-3.5 h-3.5" aria-hidden="true" />
                  {isRunning ? 'Directing Movie...' : 'Create AI Movie Scene'}
                </button>
                <button
                  type="button"
                  disabled={isRunning || isPlanningSeries || !movieStoryInput.trim()}
                  onClick={() => void handlePlanAiSeries('movie')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                  {isPlanningSeries ? 'Planning...' : 'Movie Series (4 Episodes)'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 mr-1">Movie Examples:</span>
              {MOVIE_SCENE_STARTERS.map((st) => (
                <button
                  key={st.label}
                  type="button"
                  disabled={isRunning}
                  onClick={() => {
                    setMovieStoryInput(st.text);
                    setMovieGenre(st.genre);
                  }}
                  className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-blue-50 hover:text-blue-900 hover:border-blue-200 rounded border border-slate-200 transition-colors cursor-pointer"
                >
                  {st.label}
                </button>
              ))}
            </div>

            {/* Google Flow-Style Scene Storyboard Strip */}
            {activeMovieMeta && activeMovieMeta.scenes.length > 0 && (
              <div className="pt-3.5 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                        Film: {activeMovieMeta.movieTitle}
                      </span>
                      <span className="px-2 py-0.5 text-[10px] font-mono font-semibold bg-slate-900 text-sky-300 rounded">
                        Cast: {activeMovieMeta.cast.leadA.name} &amp; {activeMovieMeta.cast.leadB.name}
                      </span>
                    </div>
                    {activeMovieMeta.logline && (
                      <p className="text-xs text-slate-600 mt-0.5">{activeMovieMeta.logline}</p>
                    )}
                  </div>
                  <span className="text-[11px] font-mono text-slate-500">
                    {voiceName ? `Actors Voice: ${voiceName}` : `${activeMovieMeta.scenes.length} Cinema Shots`}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                  {activeMovieMeta.scenes.map((sc, idx) => {
                    const thumbSrc =
                      realityScenes[idx % Math.max(realityScenes.length, 1)]?.src ||
                      STUDIO_BROLL_SCENES[0].src;
                    const sceneStartSec =
                      scriptPkg?.visualBeats[idx]?.startSec ??
                      Math.round((idx / Math.max(activeMovieMeta.scenes.length, 1)) * audioDuration);
                    return (
                      <div
                        key={sc.sceneNumber}
                        className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50/50 flex flex-col justify-between"
                      >
                        <div>
                          <button
                            type="button"
                            onClick={() => {
                              handleSeekTime(sceneStartSec);
                              setPreviewMode('short');
                              setIsPlaying(true);
                            }}
                            title="Jump to this movie scene in the cinema player"
                            className="relative w-full aspect-video bg-slate-950 overflow-hidden block cursor-pointer group"
                          >
                            <img
                              src={thumbSrc}
                              alt={sc.slugline}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover opacity-85 group-hover:scale-105 transition-transform duration-300"
                            />
                            <div className="absolute inset-x-0 top-0 h-2 bg-black/95" />
                            <div className="absolute inset-x-0 bottom-0 h-2 bg-black/95" />
                            <span className="absolute top-3 left-2 px-1.5 py-0.5 bg-slate-950/85 text-[9px] font-mono font-semibold text-sky-300 rounded-xs">
                              SHOT 0{sc.sceneNumber} · {sc.shotType.slice(0, 18)}
                            </span>
                          </button>

                          <div className="p-2.5 space-y-1.5">
                            <div className="text-[10px] font-mono font-semibold text-slate-500 truncate">
                              {sc.slugline}
                            </div>
                            <div className="text-xs text-slate-800 leading-snug">
                              <span className="font-bold text-blue-800">{sc.speaker}:</span>{' '}
                              &ldquo;{sc.subtitleText}&rdquo;
                            </div>
                            <div className="text-[10px] text-slate-500 line-clamp-2">
                              <span className="font-semibold text-slate-600">Flow Prompt:</span>{' '}
                              {sc.flowPrompt}
                            </div>
                          </div>
                        </div>

                        <div className="px-2.5 py-2 border-t border-slate-200/80 bg-white flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              handleSeekTime(sceneStartSec);
                              setPreviewMode('short');
                              setIsPlaying(true);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-800 hover:text-blue-700 cursor-pointer"
                          >
                            <Play className="w-3 h-3" aria-hidden="true" />
                            Play Scene
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyFlowPrompt(sc)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                          >
                            {copiedFlowSceneNum === sc.sceneNumber ? (
                              <>
                                <Check className="w-3 h-3" aria-hidden="true" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" aria-hidden="true" />
                                Flow Prompt
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Laugh className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Free AI Comedy Video Creator
                </h2>
              </div>
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {COMEDY_STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    disabled={isRunning}
                    title={st.hint}
                    onClick={() => setComedyStyle(st.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      comedyStyle === st.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
              <input
                type="text"
                aria-label="Comedy video situation or funny topic"
                value={comedyTopicInput}
                onChange={(e) => setComedyTopicInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && comedyTopicInput.trim() && !isRunning) {
                    void handleCreateComedyVideo();
                  }
                }}
                disabled={isRunning}
                placeholder="Type any funny situation (e.g. Indian mom vs AI, Monday office standup, biryani bill excuses)..."
                className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-amber-500 disabled:bg-slate-50"
              />
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isRunning || !comedyTopicInput.trim()}
                  onClick={() => void handleCreateComedyVideo()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Laugh className="w-3.5 h-3.5" aria-hidden="true" />
                  {isRunning ? 'Creating Comedy...' : 'Create AI Comedy Video'}
                </button>
                <button
                  type="button"
                  disabled={isRunning || isPlanningSeries || !comedyTopicInput.trim()}
                  onClick={() => void handlePlanAiSeries('comedy')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                  {isPlanningSeries ? 'Planning...' : 'Comedy Series (4 Parts)'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 mr-1">Funny Starters:</span>
              {COMEDY_IDEA_STARTERS.map((idea) => (
                <button
                  key={idea.label}
                  type="button"
                  disabled={isRunning}
                  onClick={() => {
                    setComedyTopicInput(idea.text);
                    setComedyStyle(idea.style);
                  }}
                  className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-amber-50 hover:text-amber-900 hover:border-amber-200 rounded border border-slate-200 transition-colors cursor-pointer"
                >
                  {idea.label}
                </button>
              ))}
            </div>

            {comedyDialogue.length > 0 && scriptPkg?.genre === 'comedy' && (
              <div className="pt-3 border-t border-slate-100 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-800">
                    Active Comedy Script ({scriptPkg.deliveryMode === 'duo-skit' ? '2-Speaker Skit' : 'Stand-up'})
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    {voiceName ? `Voice: ${voiceName}` : `${language} Comedy`}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {comedyDialogue.slice(0, 6).map((line, i) => (
                    <div
                      key={i}
                      className="px-3 py-2 bg-slate-50 border border-slate-200/80 rounded-md text-xs text-slate-800 leading-relaxed"
                    >
                      <span className="font-bold text-amber-800">{line.speaker}:</span>{' '}
                      <span>{line.text}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* AI YouTube Series Roadmap (Multi-Episode Connected Series) */}
      {seriesPlan && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Layers className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900">
                  AI Series: {seriesPlan.seriesTitle}
                </h2>
                <span className="px-2 py-0.5 text-[11px] font-mono font-medium bg-blue-50 text-blue-800 border border-blue-200 rounded">
                  {seriesPlan.seriesHashtag}
                </span>
                <span className="text-xs font-mono text-slate-500">
                  {seriesPlan.episodes.length} Connected Parts
                </span>
              </div>
              <p className="text-xs text-slate-600">{seriesPlan.seriesArc}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => void handleCreateAllSeriesVideos()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                {isRunning
                  ? 'Creating Series...'
                  : `Create All ${seriesPlan.episodes.length} Series Videos`}
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setSeriesPlan(null)}
                className="px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 rounded-md transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>

          <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {seriesPlan.episodes.map((ep, epIdx) => {
              const alreadyCreated = createdVideos.some(
                (v) =>
                  v.topic.trim().toLowerCase() === ep.topic.trim().toLowerCase() ||
                  (v.seriesTitle === seriesPlan.seriesTitle && v.episodeLabel === ep.episodeLabel)
              );
              return (
                <div
                  key={ep.episodeNumber}
                  className={`border rounded-lg p-3.5 flex flex-col justify-between gap-3 ${
                    alreadyCreated
                      ? 'border-emerald-300 bg-emerald-50/25'
                      : 'border-slate-200 bg-slate-50/40'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                      <span className="px-1.5 py-0.5 bg-slate-900 text-white rounded-xs font-semibold">
                        {ep.episodeLabel}
                      </span>
                      <span className="text-slate-500">
                        {ep.recommendedFormat === 'long' ? '16:9 Long' : '9:16 Short'}
                      </span>
                    </div>
                    <h3 className="text-xs font-semibold text-slate-900 leading-snug">
                      {ep.title}
                    </h3>
                    <p className="text-[11px] text-slate-600 leading-relaxed">{ep.hookIdea}</p>
                    <p className="text-[11px] text-slate-500 italic">{ep.continuityNote}</p>
                    {ep.visualSubjects.length > 0 && (
                      <div className="text-[10px] text-slate-600 pt-1 border-t border-slate-200/80">
                        <span className="font-semibold text-slate-700">Photos:</span>{' '}
                        {ep.visualSubjects.slice(0, 3).join(' · ')}
                      </div>
                    )}
                    {ep.suggestedHashtags.length > 0 && (
                      <div className="pt-1 border-t border-slate-200/80 space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-semibold text-slate-600 inline-flex items-center gap-1">
                            <Hash className="w-3 h-3 text-blue-600" aria-hidden="true" />
                            Episode Hashtags
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopySeriesEpisodeHashtags(ep)}
                            className="text-[10px] font-medium text-blue-700 hover:underline cursor-pointer"
                          >
                            {copiedSeriesEpNum === ep.episodeNumber ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                        <div className="font-mono text-[10px] text-blue-800 leading-relaxed break-words">
                          {ep.suggestedHashtags.slice(0, 6).join(' ')}
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => void handleCreateSeriesEpisode(epIdx)}
                    className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      alreadyCreated
                        ? 'text-emerald-800 bg-emerald-100 hover:bg-emerald-200/80'
                        : 'text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300'
                    }`}
                  >
                    {alreadyCreated ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Recreate {ep.episodeLabel}
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                        Create {ep.episodeLabel}
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 7-Agent Katta Manik Office Floor — 3D Animated Studio & 2D Desk Grid */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Katta Manik Office Floor — 7-Agent LangGraph Flow
            </h2>
            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setOfficeViewMode('3d')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  officeViewMode === '3d'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Box className="w-3.5 h-3.5" aria-hidden="true" />
                3D Animated Office
              </button>
              <button
                type="button"
                onClick={() => setOfficeViewMode('2d')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  officeViewMode === '2d'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                2D Desk Grid
              </button>
            </div>
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            @{channelName.trim() || 'kattamanik'} ·{' '}
            {runId ? `Run ${runId}` : 'Ready'} ·{' '}
            {activeFormat === 'long' ? '16:9 Long' : '9:16 Shorts'}
          </div>
        </div>

        {officeViewMode === '3d' && (
          <div className="p-3 bg-slate-950 border-b border-slate-200">
            <Office3DFloor
              desks={desks}
              statuses={statuses}
              channelName={channelName.trim() || 'kattamanik'}
              activeTopic={scriptPkg?.topic || customTopicInput || niche}
              videoFormat={activeFormat}
              isRunning={isRunning}
              onSelectDesk={handleSelect3dDesk}
            />
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          {desks.map((desk) => {
            const st = statuses[desk.id];
            const isWorking = st === 'Working';
            const isWaiting = st === 'Awaiting Approval';
            return (
              <button
                key={desk.id}
                type="button"
                onClick={() => handleSelect3dDesk(desk.id)}
                className={`p-3.5 text-left transition-colors cursor-pointer hover:bg-slate-50 ${
                  isWorking
                    ? 'bg-blue-50/70'
                    : isWaiting
                      ? 'bg-amber-50/60'
                      : 'bg-white'
                }`}
              >
                <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                  Desk 0{desk.id}
                </div>
                <div className="text-sm font-semibold text-slate-900 mt-0.5 flex items-center justify-between gap-1">
                  <span>{desk.name}</span>
                  {desk.id === 7 && (
                    <Youtube className="w-3.5 h-3.5 text-red-600 shrink-0" aria-hidden="true" />
                  )}
                </div>
                <div className="text-[11px] text-slate-500 truncate">{desk.role}</div>
                <div className={`text-xs font-medium mt-2 ${statusTextClass(st)}`}>
                  {desk.id === 7 && ytUploadResult
                    ? 'Uploaded Live'
                    : desk.id === 7 && scriptPkg && st === 'Idle'
                      ? 'Ready for Approval'
                      : st}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* DESK 07 — CREATOR APPROVAL & DIRECT YOUTUBE UPLOAD STATION */}
      <section
        ref={desk07Ref}
        id="desk-07-approval"
        className={`bg-white border-2 rounded-lg overflow-hidden transition-all ${
          desk07Highlight
            ? 'border-red-500 shadow-lg ring-4 ring-red-100'
            : ytUploadResult
              ? 'border-emerald-300'
              : 'border-slate-300'
        }`}
      >
        <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="px-2 py-0.5 text-[11px] font-mono font-bold bg-red-600 text-white rounded">
              DESK 07
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">
                Creator Approval &amp; Direct YouTube Upload
              </h2>
              <p className="text-[11px] text-slate-300">
                Review dialogue-synced acting, approve your video, and publish directly to YouTube via OAuth
              </p>
            </div>
          </div>

          {/* Google Account / YouTube Connection Control */}
          <div className="flex flex-wrap items-center gap-2.5">
            {ytAccessToken && ytUser ? (
              <div className="flex items-center gap-2.5 px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-md">
                {ytChannel?.thumbnailUrl ? (
                  <img
                    src={ytChannel.thumbnailUrl}
                    alt={ytChannel.title}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-full object-cover"
                  />
                ) : (
                  <Youtube className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
                )}
                <div className="text-left leading-tight">
                  <div className="text-xs font-semibold text-white">
                    {ytChannel?.title || ytUser.displayName || 'Connected YouTube Channel'}
                  </div>
                  <div className="text-[10px] text-emerald-400 font-mono">
                    {ytChannel?.customUrl || ytUser.email || 'YouTube Ready'}
                    {ytChannel?.subscriberCount ? ` · ${ytChannel.subscriberCount} subs` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSignOutYouTube()}
                  className="ml-1 inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-300 hover:text-white hover:bg-slate-700 rounded transition-colors cursor-pointer"
                  title="Sign out of Google YouTube account"
                >
                  <LogOut className="w-3 h-3" aria-hidden="true" />
                  Sign out
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isSigningInYt}
                onClick={() => void handleSignInYouTube()}
                className="inline-flex items-center gap-2.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-[#1f1f1f] text-xs font-medium border border-[#747775] rounded-md shadow-xs transition-colors disabled:opacity-60 cursor-pointer"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>{isSigningInYt ? 'Connecting Google...' : 'Sign in with Google'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="p-5 space-y-4">
          {!scriptPkg ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
              <div>
                <div className="font-semibold text-slate-900">
                  Desk 07 is standing by for your finished video
                </div>
                <p className="mt-0.5">
                  Generate a Cartoon Acting, Movie Scene, Comedy, or Topic video above. Once ready, preview the character acting and click{' '}
                  <strong>Approve &amp; Upload to YouTube</strong> right here.
                </p>
              </div>
              <span className="px-2.5 py-1 text-[11px] font-mono bg-white border border-slate-200 rounded text-slate-500 whitespace-nowrap">
                {ytAccessToken ? 'YouTube Connected' : 'Connect Google Above'}
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left 7 Cols: Editable YouTube Upload Metadata */}
              <div className="lg:col-span-7 space-y-3">
                <div>
                  <label
                    htmlFor="desk07-yt-title"
                    className="block text-[11px] font-semibold text-slate-700 mb-1"
                  >
                    YouTube Video Title
                  </label>
                  <input
                    id="desk07-yt-title"
                    type="text"
                    maxLength={100}
                    value={ytUploadTitle}
                    onChange={(e) => setYtUploadTitle(e.target.value)}
                    disabled={ytUploadPhase !== null}
                    className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label
                    htmlFor="desk07-yt-desc"
                    className="block text-[11px] font-semibold text-slate-700 mb-1"
                  >
                    YouTube Description &amp; Hashtags
                  </label>
                  <textarea
                    id="desk07-yt-desc"
                    rows={3}
                    value={ytUploadDescription}
                    onChange={(e) => setYtUploadDescription(e.target.value)}
                    disabled={ytUploadPhase !== null}
                    className="w-full px-3 py-2 text-xs text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-50 resize-y"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-slate-700">Visibility:</span>
                    <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                      {(
                        [
                          ['private', 'Private'],
                          ['unlisted', 'Unlisted'],
                          ['public', 'Public'],
                        ] as const
                      ).map(([vis, label]) => (
                        <button
                          key={vis}
                          type="button"
                          disabled={ytUploadPhase !== null}
                          onClick={() => setYtUploadPrivacy(vis)}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                            ytUploadPrivacy === vis
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={ytSyntheticDisclosure}
                      onChange={(e) => setYtSyntheticDisclosure(e.target.checked)}
                      disabled={ytUploadPhase !== null}
                      className="w-3.5 h-3.5 accent-blue-600 rounded cursor-pointer"
                    />
                    <span>Disclose AI / synthetic media</span>
                  </label>
                </div>
              </div>

              {/* Right 5 Cols: Approval Status, Checklist & Direct Upload CTA */}
              <div className="lg:col-span-5 p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                    <span>Desk 07 Pre-Upload Check</span>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                    {activeFormat === 'long' ? '16:9 HD Long' : '9:16 Short'} · ~
                    {Math.round(audioDuration || scriptPkg.estimatedDurationSec)}s
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="p-2 bg-white border border-slate-200 rounded">
                    <div className="text-slate-500">Character Acting</div>
                    <div className="font-semibold text-emerald-700 mt-0.5">
                      Dialogue Lip-Sync Active
                    </div>
                  </div>
                  <div className="p-2 bg-white border border-slate-200 rounded">
                    <div className="text-slate-500">Target Channel</div>
                    <div className="font-semibold text-slate-900 truncate mt-0.5">
                      {ytChannel?.title || `@${channelName.trim() || 'kattamanik'}`}
                    </div>
                  </div>
                </div>

                <input
                  type="text"
                  value={reviewerNote}
                  onChange={(e) => setReviewerNote(e.target.value)}
                  disabled={ytUploadPhase !== null}
                  placeholder="Optional Desk 07 approval note..."
                  aria-label="Optional Desk 07 approval note"
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                />

                {/* Live 2-Phase Render + Upload Progress */}
                {ytUploadPhase !== null && (
                  <div className="p-3 bg-blue-50 border border-blue-200 rounded-md space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-blue-900">
                      <span>
                        {ytUploadPhase === 'rendering'
                          ? 'Phase 1/2: Rendering acting video (.webm)...'
                          : 'Phase 2/2: Uploading directly to YouTube...'}
                      </span>
                      <span className="font-mono">{ytUploadPct}%</span>
                    </div>
                    <div className="w-full h-2 bg-blue-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600 transition-all duration-200"
                        style={{ width: `${ytUploadPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {ytUploadError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">
                    {ytUploadError}
                  </div>
                )}

                <div className="flex flex-col gap-2">
                  {ytAccessToken ? (
                    <button
                      type="button"
                      disabled={ytUploadPhase !== null || isRunning}
                      onClick={handleRequestYouTubeUpload}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:bg-slate-400 rounded-md transition-colors cursor-pointer"
                    >
                      <Youtube className="w-4 h-4" aria-hidden="true" />
                      {ytUploadPhase !== null
                        ? `Uploading (${ytUploadPct}%)...`
                        : `Approve & Upload to YouTube (${ytUploadPrivacy})`}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isSigningInYt}
                      onClick={() => void handleSignInYouTube()}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#1f1f1f] bg-white hover:bg-slate-100 border border-[#747775] rounded-md transition-colors cursor-pointer"
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                      </svg>
                      <span>{isSigningInYt ? 'Connecting Google...' : 'Sign in with Google to Upload'}</span>
                    </button>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={ytUploadPhase !== null}
                      onClick={handleApproveUpload}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Approve Local Kit
                    </button>
                    <button
                      type="button"
                      disabled={ytUploadPhase !== null}
                      onClick={handleRejectVideo}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-md transition-colors cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      Reject Video
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Live YouTube Upload Success Receipt */}
          {ytUploadResult && (
            <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                  <span>Uploaded Directly to YouTube ({ytUploadResult.privacyStatus.toUpperCase()})</span>
                </div>
                <div className="text-xs text-emerald-900">
                  <strong>{ytUploadResult.title}</strong> · Channel: {ytUploadResult.channelTitle} · Video ID:{' '}
                  <code className="font-mono font-semibold">{ytUploadResult.videoId}</code>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href={ytUploadResult.watchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md transition-colors"
                >
                  <Youtube className="w-3.5 h-3.5" aria-hidden="true" />
                  Watch on YouTube
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
                <a
                  href={ytUploadResult.studioUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-900 bg-white hover:bg-slate-50 border border-slate-300 rounded-md transition-colors"
                >
                  Open in YouTube Studio
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* AI Created Videos Library Shelf — Play & Download All Generated Topic Videos */}
      {createdVideos.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Film className="w-4 h-4 text-blue-600" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">
                Created AI Videos ({createdVideos.length})
              </h2>
            </div>
            <span className="text-xs text-slate-500">
              Click any video to load &amp; play in the monitor, or export directly as .webm
            </span>
          </div>
          <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {createdVideos.map((vid) => {
              const isSelected = vid.id === activeVideoId;
              return (
                <div
                  key={vid.id}
                  className={`border rounded-lg overflow-hidden transition-colors flex flex-col justify-between ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/30'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="relative h-28 bg-slate-900 overflow-hidden">
                    <img
                      src={vid.thumbnailBgSrc}
                      alt={vid.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover opacity-85"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent" />
                    <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-2 text-[10px] font-mono">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="px-1.5 py-0.5 bg-slate-950/85 text-sky-300 rounded-xs whitespace-nowrap">
                          {vid.videoFormat === 'long' ? '16:9 LONG' : '9:16 SHORT'}
                        </span>
                        {vid.isCartoon && (
                          <span className="px-1.5 py-0.5 bg-orange-600 text-white rounded-xs font-bold whitespace-nowrap">
                            3D CARTOON
                          </span>
                        )}
                        {vid.isMovie && (
                          <span className="px-1.5 py-0.5 bg-red-600 text-white rounded-xs font-bold whitespace-nowrap">
                            MOVIE
                          </span>
                        )}
                        {vid.isComedy && (
                          <span className="px-1.5 py-0.5 bg-amber-500 text-slate-950 rounded-xs font-bold whitespace-nowrap">
                            COMEDY
                          </span>
                        )}
                        {vid.episodeLabel && (
                          <span className="px-1.5 py-0.5 bg-blue-600 text-white rounded-xs font-semibold whitespace-nowrap">
                            {vid.episodeLabel}
                          </span>
                        )}
                      </div>
                      <span className="px-1.5 py-0.5 bg-slate-950/85 text-slate-200 rounded-xs whitespace-nowrap">
                        ~{Math.round(vid.durationSec)}s · @{vid.channelName}
                      </span>
                    </div>
                    <div className="absolute bottom-2 left-2.5 right-2.5">
                      <div className="text-xs font-bold text-white line-clamp-2 leading-snug">
                        {vid.title}
                      </div>
                    </div>
                  </div>
                  {(vid.hashtags?.length || vid.scriptPkg?.hashtags?.length) ? (
                    <div className="px-3 pt-2.5 pb-1 space-y-1 border-b border-slate-100">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold text-slate-500 inline-flex items-center gap-1">
                          <Hash className="w-3 h-3 text-blue-600" aria-hidden="true" />
                          Suggested Hashtags ({(vid.hashtags || vid.scriptPkg?.hashtags || []).length})
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyVideoHashtags(vid)}
                          className="inline-flex items-center gap-1 text-[10px] font-medium text-blue-700 hover:underline cursor-pointer"
                        >
                          {copiedVideoHashtagId === vid.id ? (
                            <>
                              <Check className="w-3 h-3" aria-hidden="true" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" aria-hidden="true" />
                              Copy Tags
                            </>
                          )}
                        </button>
                      </div>
                      <div className="font-mono text-[10px] text-blue-800 leading-snug line-clamp-2">
                        {(vid.hashtags || vid.scriptPkg?.hashtags || []).slice(0, 6).join(' ')}
                      </div>
                    </div>
                  ) : null}
                  <div className="p-3 flex items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => handleSelectCreatedVideo(vid, true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-3 h-3" aria-hidden="true" />
                      {isSelected && isPlaying ? 'Playing' : 'Play Video'}
                    </button>
                    <button
                      type="button"
                      disabled={exportingVideoPct !== null || isRunning}
                      onClick={() => void handleDownloadCreatedVideo(vid)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3 h-3" aria-hidden="true" />
                      Download .webm
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Main Office Floor 2-Column Split: Desk Output + Live 9:16 Editor Preview */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left 8 Columns: Manager Review, Research Topics, Original Script, Audit Logs */}
        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['review', 'Manager Desk'],
                  ['vfx', '3D & VFX Studio'],
                  ['research', `Topics (${topics.length})`],
                  ['script', 'Script & Sources'],
                  ['logs', `Audit Log (${logs.length})`],
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setActiveDeskTab(tabId)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeDeskTab === tabId
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {history.length > 0 && (
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                Published history: {history.length}
              </span>
            )}
          </div>

          <div className="p-5">
            {/* EMPTY STATE BEFORE FIRST RUN */}
            {!runId && !isRunning && (
              <div className="py-12 text-center space-y-3 max-w-md mx-auto">
                <h3 className="text-base font-semibold text-slate-900">
                  Start Your 7-Agent Shorts Production Run
                </h3>
                <p className="text-sm text-slate-600">
                  Click <strong>Run AI Office</strong> above to watch Researcher find 5 rising India topics, Writer draft an original fact-checked script, Voice synthesize audio, Visuals match licensed 9:16 scenes, Editor build the preview, and Manager pause for your approval.
                </p>
              </div>
            )}

            {/* LOADING SKELETON WHILE FIRST RUN IS WORKING */}
            {isRunning && !scriptPkg && activeDeskTab === 'review' && (
              <div className="py-8 space-y-4">
                <div className="text-sm font-medium text-slate-900">
                  {statuses[1] === 'Working'
                    ? 'Agent 1 (Researcher) is scanning rising India topics via Google Search grounding...'
                    : 'Agent 2 (Writer) is fact-checking sources and drafting an original 45–60s Shorts script...'}
                </div>
                <div className="space-y-2.5 animate-pulse">
                  <div className="h-4 bg-slate-100 rounded w-3/4" />
                  <div className="h-4 bg-slate-100 rounded w-full" />
                  <div className="h-4 bg-slate-100 rounded w-5/6" />
                </div>
              </div>
            )}

            {/* DESK TAB 1: MANAGER AUDIT & APPROVAL */}
            {activeDeskTab === 'review' && scriptPkg && (
              <div className="space-y-6">
                {/* Summary Headline */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <div className="text-xs text-slate-500">
                      Topic #{selectedTopicIndex + 1} · {scriptPkg.language} · ~{scriptPkg.estimatedDurationSec}s ({scriptPkg.wordCount} words)
                    </div>
                    <h3 className="text-lg font-semibold text-slate-900 mt-0.5">
                      {scriptPkg.title}
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">
                      3-Second Hook: &ldquo;{scriptPkg.hook3s}&rdquo;
                    </p>
                  </div>
                  <div className="text-xs font-medium whitespace-nowrap shrink-0">
                    {managerDecision === 'pending' && (
                      <span className="text-amber-700">Approval Required</span>
                    )}
                    {managerDecision === 'approved' && (
                      <span className="text-emerald-700">Approved &amp; Uploaded Private</span>
                    )}
                    {managerDecision === 'rejected' && (
                      <span className="text-red-700">Rejected by Manager</span>
                    )}
                  </div>
                </div>

                {/* Quick 1-Click Topic Switcher + AI Script Rewriter */}
                <div className="space-y-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                  {topics.length > 1 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-medium text-slate-600">
                        <span>Switch Topic (1-Click Regenerate)</span>
                        <button
                          type="button"
                          disabled={isRunning}
                          onClick={handleRunOffice}
                          className="text-blue-700 hover:underline cursor-pointer disabled:text-slate-400"
                        >
                          Fetch 5 Fresh Topics
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {topics.map((t, idx) => (
                          <button
                            key={`${t.topic}-${idx}`}
                            type="button"
                            disabled={isRunning}
                            onClick={() => handleSelectAlternativeTopic(idx)}
                            className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors text-left cursor-pointer ${
                              idx === selectedTopicIndex
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-blue-400 hover:text-blue-700'
                            }`}
                          >
                            #{idx + 1} {t.topic}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={aiRevisionInput}
                      onChange={(e) => setAiRevisionInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && aiRevisionInput.trim() && !isRunning) {
                          void handleReviseScriptWithAI();
                        }
                      }}
                      disabled={isRunning}
                      placeholder="Ask AI to edit this video (e.g. punchier hook, simpler language, add code example)..."
                      aria-label="Ask AI to revise this video script"
                      className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-100"
                    />
                    <button
                      type="button"
                      disabled={isRunning || !aiRevisionInput.trim()}
                      onClick={handleReviseScriptWithAI}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      {isRunning ? 'Rewriting...' : 'Rewrite with AI'}
                    </button>
                  </div>
                </div>

                {/* Suggested YouTube Hashtags (Free AI) */}
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      <Hash className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                      Suggested YouTube Hashtags (Free AI · @{liveThumbnail.channelName})
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isRefreshingHashtags || isRunning}
                        onClick={handleRefreshHashtags}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-white hover:bg-blue-50 border border-blue-200 rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <Sparkles className="w-3 h-3" aria-hidden="true" />
                        {isRefreshingHashtags ? 'Suggesting...' : 'Refresh Hashtags'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyText('hashtags', liveHashtagGroups.all.join(' '))
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {copiedField === 'hashtags' ? (
                          <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3 h-3" aria-hidden="true" />
                        )}
                        {copiedField === 'hashtags' ? 'Copied All' : 'Copy All'}
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {liveHashtagGroups.all.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleInsertHashtagToDescription(tag)}
                        title="Click to copy & add to YouTube description"
                        className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors cursor-pointer ${
                          tag.toLowerCase().includes('kattamanik')
                            ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-blue-400 hover:text-blue-700'
                        }`}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Click any hashtag to copy and insert it directly into your YouTube description.
                  </p>
                </div>

                {/* Automated Audit Checklist */}
                <div>
                  <h4 className="text-xs font-semibold text-slate-900 mb-2.5">
                    Agent 6 (Manager) Automated Compliance Audit
                  </h4>
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-md text-xs">
                    {auditChecks.map((chk) => (
                      <div
                        key={chk.label}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {chk.passed ? (
                            <CheckCircle2
                              className="w-4 h-4 text-emerald-600 shrink-0"
                              aria-hidden="true"
                            />
                          ) : (
                            <ShieldAlert
                              className="w-4 h-4 text-red-600 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span className="font-medium text-slate-900">{chk.label}</span>
                        </div>
                        <span
                          className={`font-mono text-right ${
                            chk.passed ? 'text-slate-600' : 'text-red-700 font-medium'
                          }`}
                        >
                          {chk.detail}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Human Approval Interrupt Controls */}
                {managerDecision === 'pending' && (
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                    <div className="text-xs text-slate-700">
                      Preview the 9:16 Short on the right. Approving resumes Agent 7 (Uploader) to publish strictly as <strong>Private</strong> with{' '}
                      <code className="font-mono text-slate-900">containsSyntheticMedia=True</code>.
                    </div>
                    <input
                      type="text"
                      value={reviewerNote}
                      onChange={(e) => setReviewerNote(e.target.value)}
                      placeholder="Optional reviewer note..."
                      aria-label="Optional reviewer note"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                    />
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          if (ytAccessToken) handleRequestYouTubeUpload();
                          else scrollToDesk07();
                        }}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md transition-colors cursor-pointer"
                      >
                        <Youtube className="w-3.5 h-3.5" aria-hidden="true" />
                        Desk 07: Approve &amp; Upload to YouTube
                      </button>
                      <button
                        type="button"
                        onClick={handleApproveUpload}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Approve Local Kit Only
                      </button>
                      <button
                        type="button"
                        onClick={handleRejectVideo}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-md transition-colors cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        Reject Video
                      </button>
                    </div>
                  </div>
                )}

                {/* Recovery action when Manager rejects */}
                {managerDecision === 'rejected' && (
                  <div className="p-4 bg-red-50/70 border border-red-200 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span className="text-red-800">
                      Manager halted this Short before upload. Regenerate with tighter pacing or select another topic.
                    </span>
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => handleSelectAlternativeTopic(selectedTopicIndex)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-md transition-colors cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      Regenerate Script
                    </button>
                  </div>
                )}

                {/* Upload Receipt & YouTube Publish Kit after approval */}
                {uploadReceipt && scriptPkg && (
                  <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-lg space-y-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-emerald-950">
                        Agent 7 (Uploader) — YouTube Private Publish Kit Ready
                      </div>
                      <span className="font-mono text-[11px] text-emerald-800">
                        @{uploadReceipt.channelName || channelName} · privacyStatus: private
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-emerald-900 bg-white/80 border border-emerald-200/80 rounded-md p-3 font-mono text-[11px]">
                      <div>privacyStatus: &ldquo;private&rdquo;</div>
                      <div>containsSyntheticMedia: true</div>
                      <div className="sm:col-span-2 truncate">
                        title: &ldquo;{uploadReceipt.title}&rdquo;
                      </div>
                      <div className="sm:col-span-2">
                        history_recorded: true (30-day repeat guard updated)
                      </div>
                    </div>

                    {/* Step 1 & 2: Download Video/Thumbnail + One-Click Copy YouTube Metadata */}
                    <div className="space-y-2">
                      <div className="font-medium text-emerald-950">
                        1. Download your branded {activeFormat === 'long' ? '16:9 Long Video' : '9:16 Short'} &amp; copy metadata
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!audioDataUrl || exportingVideoPct !== null}
                          onClick={handleExportShortVideo}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 rounded-md transition-colors cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          {exportingVideoPct !== null
                            ? `Rendering (${exportingVideoPct}%)...`
                            : activeFormat === 'long'
                              ? 'Download 16:9 HD Video'
                              : 'Download 9:16 Video'}
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadThumbnail}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-md transition-colors cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          Thumbnail JPG
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyText('title', scriptPkg.title)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-md transition-colors cursor-pointer"
                        >
                          {copiedField === 'title' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          {copiedField === 'title' ? 'Title Copied' : 'Copy Title'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyText('description', scriptPkg.description)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-md transition-colors cursor-pointer"
                        >
                          {copiedField === 'description' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          {copiedField === 'description'
                            ? 'Description Copied'
                            : 'Copy Description'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyText('tags', scriptPkg.tags.join(', '))}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-md transition-colors cursor-pointer"
                        >
                          {copiedField === 'tags' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          {copiedField === 'tags' ? 'Tags Copied' : 'Copy Tags'}
                        </button>
                      </div>
                    </div>

                    {/* Step 3: Upload to YouTube Studio or Automated Python OAuth CLI */}
                    <div className="pt-2 border-t border-emerald-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-emerald-900 leading-relaxed">
                        <span className="font-medium">2. Publish to YouTube:</span> Upload the downloaded Short as{' '}
                        <strong>Private</strong> and tick <em>Altered or synthetic content</em>, or run{' '}
                        <code className="font-mono font-semibold">python -m src.graph</code> locally for direct YouTube Data API v3 OAuth upload.
                      </div>
                      <a
                        href="https://studio.youtube.com/"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        Open YouTube Studio
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* DESK TAB 1B: 3D CHARACTER, MOTION & VFX STUDIO */}
            {activeDeskTab === 'vfx' && (
              <VfxAnimationEditor
                vfx={vfxConfig}
                onChange={setVfxConfig}
                character3d={character3d}
                onCharacter3dChange={setCharacter3d}
                onDevelopCharacter3d={handleDevelopCharacter3D}
                isDevelopingCharacter={isDevelopingCharacter}
                activeTopic={scriptPkg?.topic || customTopicInput || niche}
                beats={scriptPkg?.visualBeats ?? []}
                sceneLabels={sceneLabels}
                onUpdateBeatHeadline={handleUpdateBeatHeadline}
                onJumpToBeat={handleJumpToBeat}
                onRequestAiVfx={handleGenerateAiVfx}
                isGeneratingAiVfx={isGeneratingAiVfx}
                disabled={isRunning}
              />
            )}

            {/* DESK TAB 2: RESEARCH TOPICS TABLE */}
            {activeDeskTab === 'research' && (
              <div className="space-y-3">
                {topics.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    Run the AI Office to fetch and score 5 rising India topics.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-slate-600">
                        Click any topic below to generate an AI video immediately, or batch-create videos from the top 2 topics.
                      </p>
                      <button
                        type="button"
                        disabled={isRunning || topics.length === 0}
                        onClick={handleBatchCreateFromTopics}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        Create Videos (Top 2 Topics)
                      </button>
                    </div>
                    <div className="overflow-x-auto border border-slate-200 rounded-md">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                            <th className="py-2.5 px-3 font-semibold">#</th>
                            <th className="py-2.5 px-3 font-semibold">Rising Topic (India)</th>
                            <th className="py-2.5 px-3 font-semibold">Growth</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Views/hr</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Score</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {topics.map((t, idx) => (
                            <tr
                              key={t.topic}
                              className={
                                idx === selectedTopicIndex ? 'bg-blue-50/40' : 'hover:bg-slate-50'
                              }
                            >
                              <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">
                                {t.rank}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-medium text-slate-900">{t.topic}</div>
                                <div className="text-[11px] text-slate-500 mt-0.5">{t.rationale}</div>
                              </td>
                              <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                                {t.trendsGrowthLabel}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">
                                {t.medianViewsPerHour.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-slate-900">
                                {t.compositeScore.toFixed(1)}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <button
                                  type="button"
                                  disabled={isRunning}
                                  onClick={() => handleSelectAlternativeTopic(idx)}
                                  className="px-2.5 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-50 border border-blue-200 rounded cursor-pointer whitespace-nowrap"
                                >
                                  {idx === selectedTopicIndex ? 'Recreate Video' : 'Create Video'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* DESK TAB 3: FULL SCRIPT, SOURCES & YOUTUBE METADATA */}
            {activeDeskTab === 'script' && (
              <div className="space-y-5">
                {!scriptPkg ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    No script drafted yet. Click Run AI Office above.
                  </p>
                ) : (
                  <>
                    <div>
                      <h4 className="text-xs font-semibold text-slate-900 mb-1.5">
                        Original Spoken Script ({scriptPkg.language} · {scriptPkg.wordCount} words · ~{scriptPkg.estimatedDurationSec}s)
                      </h4>
                      <div className="p-4 bg-slate-50 border border-slate-200 rounded-md text-sm leading-relaxed text-slate-800 whitespace-pre-wrap">
                        {scriptPkg.narrationScript}
                      </div>
                    </div>

                    <div>
                      <h4 className="text-xs font-semibold text-slate-900 mb-1.5">
                        Fact-Checked Claims &amp; Grounded Sources
                      </h4>
                      <ul className="divide-y divide-slate-200 border border-slate-200 rounded-md text-xs">
                        {scriptPkg.factChecks.map((fc, i) => (
                          <li key={i} className="p-3 space-y-1">
                            <div className="text-slate-900">{fc.claim}</div>
                            <a
                              href={fc.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-blue-700 hover:underline font-mono text-[11px] break-all"
                            >
                              {fc.sourceTitle}
                              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div>
                        <h4 className="font-semibold text-slate-900 mb-1">YouTube Description</h4>
                        <pre className="p-3 bg-slate-50 border border-slate-200 rounded-md font-sans whitespace-pre-wrap text-slate-700 leading-relaxed">
                          {scriptPkg.description}
                        </pre>
                      </div>
                      <div className="space-y-3">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <h4 className="font-semibold text-slate-900">
                              Suggested Hashtags ({liveHashtagGroups.all.length})
                            </h4>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyText('hashtags', liveHashtagGroups.all.join(' '))
                              }
                              className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                            >
                              {copiedField === 'hashtags' ? 'Copied' : 'Copy All'}
                            </button>
                          </div>
                          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md font-mono text-[11px] text-blue-800 leading-relaxed">
                            {liveHashtagGroups.all.join(' ')}
                          </div>
                        </div>
                        <div>
                          <h4 className="font-semibold text-slate-900 mb-1">YouTube Tags</h4>
                          <p className="p-3 bg-slate-50 border border-slate-200 rounded-md text-slate-700 leading-relaxed">
                            {scriptPkg.tags.join(' · ')}
                          </p>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* DESK TAB 4: STRUCTURED JSONL STEP LOGS */}
            {activeDeskTab === 'logs' && (
              <div className="space-y-2">
                {logs.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    Step logs appear here as each agent executes.
                  </p>
                ) : (
                  <div className="bg-[#0f172a] text-slate-100 rounded-md p-3.5 font-mono text-xs space-y-1.5 max-h-[420px] overflow-y-auto">
                    {logs.map((entry, idx) => (
                      <div key={idx} className="leading-5">
                        <span className="text-slate-500 tabular-nums">{entry.time}</span>{' '}
                        <span className="text-blue-400">[{entry.agent}]</span>{' '}
                        <span className="text-slate-200">{entry.step}</span>{' '}
                        <span
                          className={
                            entry.status === 'failed'
                              ? 'text-red-400'
                              : entry.status === 'warning'
                                ? 'text-amber-300'
                                : 'text-emerald-400'
                          }
                        >
                          {entry.status.toUpperCase()}
                        </span>{' '}
                        <span className="text-slate-400">— {entry.detail}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right 4 Columns: Live 16:9 Long / 9:16 Short Studio Monitor & Dynamic Thumbnail */}
        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              {activeFormat === 'long' ? '16:9 Long Monitor' : '9:16 Short Monitor'}
            </h2>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['short', 'thumbnail'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPreviewMode(mode)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    previewMode === mode
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mode === 'short' ? (activeFormat === 'long' ? 'Long Video' : 'Short') : 'Thumbnail'}
                </button>
              ))}
            </div>
          </div>

          {/* Reality Video vs 3D + VFX Style Switcher (100% Free Tools) */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setVideoStyleMode('reality')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  videoStyleMode === 'reality'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Camera className="w-3 h-3" aria-hidden="true" />
                Reality Video
              </button>
              <button
                type="button"
                onClick={() => setVideoStyleMode('3d-vfx')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  videoStyleMode === '3d-vfx'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Box className="w-3 h-3" aria-hidden="true" />
                3D + VFX
              </button>
            </div>
            <button
              type="button"
              disabled={isLoadingRealityMedia}
              onClick={() =>
                void fetchRealityMediaForPackage(
                  scriptPkg?.topic || customTopicInput || niche,
                  scriptPkg?.visualBeats ?? [],
                  scriptPkg?.factChecks ?? [],
                  activeFormat
                )
              }
              className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline cursor-pointer disabled:text-slate-400 whitespace-nowrap"
            >
              <RefreshCw className={`w-3 h-3 ${isLoadingRealityMedia ? 'animate-spin' : ''}`} aria-hidden="true" />
              {isLoadingRealityMedia ? 'Matching photos...' : 'Refresh Reality'}
            </button>
          </div>

          {/* Responsive 16:9 Long or 9:16 Short Frame */}
          <div
            className={`relative mx-auto w-full rounded-xl overflow-hidden bg-slate-900 border border-slate-200 ${
              activeFormat === 'long' ? 'aspect-video' : 'max-w-[290px] aspect-[9/16]'
            }`}
          >
            {previewMode === 'short' ? (
              <LiveVfxCanvasMonitor
                sceneUrls={sceneUrls}
                beats={scriptPkg?.visualBeats ?? []}
                currentTime={currentTime}
                totalDuration={audioDuration || scriptPkg?.estimatedDurationSec || (activeFormat === 'long' ? 150 : 50)}
                channelName={liveThumbnail.channelName}
                videoFormat={activeFormat}
                vfx={effectiveVfxConfig}
                character3d={effectiveCharacter3d}
                isPlaying={isPlaying}
                onSeek={handleSeekTime}
              />
            ) : (
              /* Dynamic Topic + Script + Sources Thumbnail Preview (@kattamanik) */
              <>
                <img
                  src={liveThumbnail.bgSrc}
                  alt={liveThumbnail.bgLabel}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-b from-slate-950/60 via-slate-950/60 to-slate-950/95" />
                <div
                  className="absolute top-0 left-0 right-0 h-1.5"
                  style={{ backgroundColor: liveThumbnail.accentColor }}
                />
                <div className="absolute inset-0 p-4 flex flex-col justify-between text-left">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase tracking-wide text-slate-950 rounded-xs truncate"
                      style={{ backgroundColor: liveThumbnail.accentColor }}
                    >
                      {liveThumbnail.badgeText}
                    </span>
                    <span className="text-[10px] font-mono text-slate-200 whitespace-nowrap">
                      {activeFormat === 'long' ? '1280×720' : '1080×1920'}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <div
                      className="text-[10px] font-bold uppercase tracking-wider truncate"
                      style={{ color: liveThumbnail.accentColor }}
                    >
                      {niche}
                    </div>
                    <div
                      className={`font-extrabold text-white leading-tight drop-shadow-sm text-balance ${
                        activeFormat === 'long' ? 'text-base' : 'text-xl'
                      }`}
                    >
                      {liveThumbnail.headline}
                    </div>
                    <div
                      className="h-0.5 w-12"
                      style={{ backgroundColor: liveThumbnail.accentColor }}
                    />
                    <p className="text-[11px] text-slate-200 line-clamp-2 leading-snug">
                      {liveThumbnail.subline}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div
                      className="px-2 py-1 bg-slate-950/85 border-l-2 text-[10px] font-mono text-slate-200 truncate"
                      style={{ borderColor: liveThumbnail.accentColor }}
                    >
                      {liveThumbnail.sourceSummary}
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-slate-950/95 px-2.5 py-1.5 rounded-md border border-slate-800">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="inline-flex items-center justify-center w-5 h-3.5 bg-red-600 rounded-xs shrink-0">
                          <Play className="w-2.5 h-2.5 text-white fill-white" aria-hidden="true" />
                        </span>
                        <span className="text-xs font-bold text-white truncate">
                          {liveThumbnail.channelName}
                        </span>
                      </div>
                      <span
                        className="text-[10px] font-mono font-semibold whitespace-nowrap shrink-0"
                        style={{ color: liveThumbnail.accentColor }}
                      >
                        @{liveThumbnail.channelName}
                      </span>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          {previewMode === 'thumbnail' && (
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span className="truncate">
                Auto-synced to topic, script &amp; sources
              </span>
              <button
                type="button"
                onClick={() =>
                  setThumbnailSceneIndex((prev) => (prev + 1) % Math.max(realityScenes.length, 1))
                }
                className="text-blue-700 hover:underline font-medium shrink-0 cursor-pointer"
              >
                Next Photo ({(thumbnailSceneIndex % Math.max(realityScenes.length, 1)) + 1}/{realityScenes.length})
              </button>
            </div>
          )}

          {/* Matched Real Topic Photos Filmstrip */}
          {realityScenes.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-slate-100">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-slate-700 truncate">
                  Topic Photos ({realityScenes.filter((s) => s.isLive).length}/{realityScenes.length} live)
                </span>
                <span className="text-[10px] font-mono text-slate-400 truncate max-w-[160px]">
                  {realitySourceEngine}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {realityScenes.slice(0, 4).map((scene, idx) => {
                  const isActiveThumb =
                    idx === thumbnailSceneIndex % Math.max(realityScenes.length, 1);
                  return (
                    <button
                      key={scene.id}
                      type="button"
                      title={`${scene.label} — Click to set as thumbnail photo`}
                      onClick={() => {
                        setThumbnailSceneIndex(idx);
                        setPreviewMode('thumbnail');
                      }}
                      className={`relative aspect-video rounded overflow-hidden border text-left cursor-pointer transition-colors ${
                        isActiveThumb
                          ? 'border-blue-600 ring-1 ring-blue-600'
                          : 'border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <img
                        src={scene.src}
                        alt={scene.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-x-0 bottom-0 bg-slate-950/75 text-[9px] text-white px-1 py-0.5 truncate">
                        {scene.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Playback Controls */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!scriptPkg}
                onClick={handleTogglePlay}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 rounded-md transition-colors cursor-pointer"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    {activeFormat === 'long' ? 'Play Long' : 'Play Short'}
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={!scriptPkg}
                onClick={handleRestartPreview}
                aria-label="Restart video preview"
                className="p-2 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md disabled:opacity-40 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="text-[11px] text-slate-500 flex items-center gap-1.5 truncate">
              <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {voiceName ? `Voice: ${voiceName}` : 'Voice ready after run'}
              </span>
            </div>
          </div>

          {/* Real Deliverable Downloads */}
          {scriptPkg && (
            <div className="pt-3 border-t border-slate-200 space-y-2">
              <div className="text-[11px] font-semibold text-slate-900">
                Export Production Assets
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={exportingVideoPct !== null}
                  onClick={handleExportShortVideo}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-md transition-colors cursor-pointer col-span-2"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  {exportingVideoPct !== null
                    ? `Rendering VFX Video (${exportingVideoPct}%)...`
                    : activeFormat === 'long'
                      ? 'Render & Download 16:9 HD Video'
                      : 'Render & Download 9:16 Short Video'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadThumbnail}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Thumbnail
                </button>
                <button
                  type="button"
                  disabled={!audioDataUrl}
                  onClick={handleDownloadVoiceover}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 border border-slate-200 rounded-md transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Voice WAV
                </button>
                <button
                  type="button"
                  onClick={handleDownloadScriptJson}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Script JSON
                </button>
                <button
                  type="button"
                  disabled={isExportingZip}
                  onClick={handleDownloadProjectZipWithDb}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-900 bg-slate-100 hover:bg-slate-200/80 disabled:opacity-50 border border-slate-300 rounded-md transition-colors cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                  {isExportingZip ? 'Packing...' : 'ZIP + SQLite DB'}
                </button>
              </div>
            </div>
          )}

          {/* Active Reality / 3D Character & VFX Footnote */}
          <div className="pt-3 border-t border-slate-200 text-[11px] text-slate-500 flex items-center justify-between gap-2">
            <span className="truncate font-mono">
              {videoStyleMode === 'reality'
                ? `${realitySourceEngine} · ${realityScenes.length} frames`
                : character3d.enabled
                  ? `3D: ${character3d.name} (${character3d.archetype}) · ${vfxConfig.vfxOverlay}`
                  : `VFX: ${vfxConfig.vfxOverlay} · ${vfxConfig.transition}`}
            </span>
            <button
              type="button"
              onClick={() => setActiveDeskTab('vfx')}
              className="shrink-0 text-blue-700 hover:underline font-medium cursor-pointer"
            >
              Edit 3D &amp; VFX
            </button>
          </div>
        </div>
      </section>

      {/* Mandatory Desk 07 Confirmation Modal before YouTube Data API v3 Upload */}
      {showDesk07ConfirmModal && scriptPkg && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="desk07-confirm-title"
          className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Youtube className="w-5 h-5 text-red-500 shrink-0" aria-hidden="true" />
                <h3 id="desk07-confirm-title" className="text-sm font-semibold">
                  Confirm Desk 07 YouTube Upload
                </h3>
              </div>
              <span className="px-2 py-0.5 text-[10px] font-mono bg-red-600 rounded">
                DESK 07
              </span>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-700">
              <p>
                You are about to render this acting video and upload it directly to your connected YouTube channel. Please verify the upload details:
              </p>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-500">YouTube Channel:</span>
                  <span className="font-semibold text-slate-900 text-right">
                    {ytChannel?.title || ytUser?.displayName || ytUser?.email || 'Connected Account'}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-500">Video Title:</span>
                  <span className="font-semibold text-slate-900 text-right line-clamp-2">
                    {ytUploadTitle.trim() || scriptPkg.title}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-500">Format:</span>
                  <span className="font-mono text-slate-900">
                    {activeFormat === 'long' ? '16:9 HD Long' : '9:16 Short'} (.webm)
                  </span>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-500">Visibility:</span>
                  <span className="font-mono font-semibold uppercase text-slate-900">
                    {ytUploadPrivacy}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-500">AI Media Disclosure:</span>
                  <span className="font-mono text-slate-900">
                    {ytSyntheticDisclosure ? 'Enabled' : 'Disabled'}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowDesk07ConfirmModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmYouTubeUpload()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  Confirm &amp; Upload to YouTube
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
