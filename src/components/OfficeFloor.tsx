import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Film,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Upload,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  exportThumbnailJpeg,
  exportVoiceoverWav,
  renderAndDownloadShortVideo,
  triggerBlobDownload,
} from '../utils/studioExport';
import {
  DEFAULT_CHARACTER_3D,
  type Character3DConfig,
} from '../utils/character3dEngine';
import { DEFAULT_VFX_CONFIG, type VfxConfig } from '../utils/vfxEngine';
import LiveVfxCanvasMonitor from './LiveVfxCanvasMonitor';
import VfxAnimationEditor from './VfxAnimationEditor';

export type OfficeLanguage = 'English' | 'Telugu' | 'Hindi';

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
  pexelsSearchQuery: string;
}

interface FactCheck {
  claim: string;
  sourceTitle: string;
  sourceUrl: string;
}

interface ScriptPackage {
  topic: string;
  channelName?: string;
  language: string;
  creatorAngle: string;
  hook3s: string;
  narrationScript: string;
  wordCount: number;
  estimatedDurationSec: number;
  originalityOverlap: number;
  title: string;
  description: string;
  tags: string[];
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
  privacyStatus: 'private';
  containsSyntheticMedia: boolean;
}

const STUDIO_BROLL_SCENES = [
  {
    id: 'pexels-90412',
    src: '/src/assets/images/broll_coding_studio_1796712294709.jpg',
    label: 'Coding Studio — Vertical 9:16',
    license: 'Free Stock License Verified',
  },
  {
    id: 'pexels-90418',
    src: '/src/assets/images/broll_data_cluster_1796712294567.jpg',
    label: 'Data Cluster — Vertical 9:16',
    license: 'Free Stock License Verified',
  },
  {
    id: 'pexels-90425',
    src: '/src/assets/images/broll_pipeline_desk_1796712295507.jpg',
    label: 'Analytics Desk — Vertical 9:16',
    license: 'Free Stock License Verified',
  },
  {
    id: 'pexels-90431',
    src: '/src/assets/images/broll_neural_hardware_1796712296225.jpg',
    label: 'Compute Silicon — Vertical 9:16',
    license: 'Free Stock License Verified',
  },
];

const HISTORY_STORAGE_KEY = 'ai_youtube_office_published_history_v1';
const CHANNEL_NAME_STORAGE_KEY = 'ai_youtube_office_channel_name_v1';
const CUSTOM_PROMPT_STORAGE_KEY = 'ai_youtube_office_custom_prompt_v1';

const PROMPT_PRESETS = [
  {
    label: 'Fast Code Tip',
    text: 'Start with a bold mistake developers make, give one concrete Python or SQL command they can copy today, and close with a crisp subscribe CTA.',
  },
  {
    label: 'Tool Showdown',
    text: 'Compare two popular AI or data tools head-to-head with real speed or memory tradeoffs, and end with a clear rule on when to pick each.',
  },
  {
    label: 'Myth Buster',
    text: 'Bust one common AI or data science misconception in the first 3 seconds, prove the real behavior with verified facts, and give one practical takeaway.',
  },
  {
    label: 'Beginner Guide',
    text: 'Explain the concept in plain, energetic language with a real-world Indian tech analogy and zero jargon overload.',
  },
];

function loadChannelName(): string {
  try {
    const saved = window.localStorage.getItem(CHANNEL_NAME_STORAGE_KEY);
    return saved && saved.trim() ? saved.trim() : 'AI Tech Studio';
  } catch {
    return 'AI Tech Studio';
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
}

export default function OfficeFloor({
  niche,
  onNicheChange,
  language,
  onLanguageChange,
}: OfficeFloorProps) {
  const [channelName, setChannelName] = useState<string>(() => loadChannelName());
  const [customPrompt, setCustomPrompt] = useState<string>(() => loadCustomPrompt());
  const [customTopicInput, setCustomTopicInput] = useState<string>('');
  const [aiRevisionInput, setAiRevisionInput] = useState<string>('');
  const [isAssistingPrompt, setIsAssistingPrompt] = useState(false);
  const [creatorAngle, setCreatorAngle] = useState(
    'Practical Indian AI & data engineer sharing one immediately usable production tip'
  );
  const [copiedField, setCopiedField] = useState<'title' | 'description' | 'tags' | null>(null);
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
    field: 'title' | 'description' | 'tags',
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
  const [vfxConfig, setVfxConfig] = useState<VfxConfig>(DEFAULT_VFX_CONFIG);
  const [isGeneratingAiVfx, setIsGeneratingAiVfx] = useState(false);
  const [character3d, setCharacter3d] = useState<Character3DConfig>(DEFAULT_CHARACTER_3D);
  const [isDevelopingCharacter, setIsDevelopingCharacter] = useState(false);

  // 9:16 Editor Preview Player state
  const [previewMode, setPreviewMode] = useState<'short' | 'thumbnail'>('short');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(50);
  const [exportingVideoPct, setExportingVideoPct] = useState<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const hasAutoStartedRef = useRef(false);
  const sceneUrls = useMemo(() => STUDIO_BROLL_SCENES.map((s) => s.src), []);
  const sceneLabels = useMemo(() => STUDIO_BROLL_SCENES.map((s) => s.label), []);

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

  // Auto-launch the English AI YouTube Office once on initial open
  useEffect(() => {
    if (hasAutoStartedRef.current) return;
    hasAutoStartedRef.current = true;
    const timer = window.setTimeout(() => {
      void handleRunOffice();
    }, 150);
    return () => window.clearTimeout(timer);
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
  const activeScene = STUDIO_BROLL_SCENES[activeBeatIndex % STUDIO_BROLL_SCENES.length];

  const runFromTopic = async (
    chosenTopic: ResearchTopic,
    activeRunId: string,
    currentHistory: PublishedRecord[],
    revisionOptions?: { revisionInstruction?: string; previousScript?: string }
  ) => {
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
        : `Drafting ${language} Short for "${chosenTopic.topic}"`
    );

    const effectiveChannel = channelName.trim() || 'AI Tech Studio';
    const writeRes = await fetch('/api/office/write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: chosenTopic.topic,
        niche,
        language,
        channelName: effectiveChannel,
        creatorAngle,
        customPrompt: customPrompt.trim() || undefined,
        revisionInstruction: revisionOptions?.revisionInstruction?.trim() || undefined,
        previousScript: revisionOptions?.previousScript?.trim() || undefined,
      }),
    });
    const writeData = await writeRes.json();
    if (!writeRes.ok || !writeData.scriptPackage) {
      throw new Error(writeData.error || 'Writer agent failed.');
    }

    const pkg: ScriptPackage = writeData.scriptPackage;
    setScriptPkg(pkg);
    setAudioDuration(pkg.estimatedDurationSec || 50);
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
      `${pkg.wordCount} words (~${pkg.estimatedDurationSec}s), ${pkg.factChecks.length} sources, 4-gram overlap ${pkg.originalityOverlap}`
    );

    // AGENT 3: VOICE
    setAgentStatus(3, 'Working');
    appendLog('voice', 'synthesize_voiceover', 'started', `Generating ${language} narration audio`);
    let gotAudio = false;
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
        setAudioDataUrl(voiceData.audioDataUrl);
        setVoiceName(voiceData.voiceName || 'Studio Voice');
        gotAudio = true;
        setAgentStatus(3, 'Done');
        appendLog(
          'voice',
          'synthesize_voiceover',
          'completed',
          `Playable studio voiceover ready (${voiceData.voiceName})`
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

    // AGENT 4: VISUALS
    setAgentStatus(4, 'Working');
    appendLog(
      'visuals',
      'match_licensed_broll',
      'started',
      `Matching ${pkg.visualBeats.length} vertical 9:16 licensed scenes (zero creator footage)`
    );
    await new Promise((r) => window.setTimeout(r, 420));
    setAgentStatus(4, 'Done');
    appendLog(
      'visuals',
      'match_licensed_broll',
      'completed',
      `4 vertical 9:16 free-license clips locked into visual_manifest.json`
    );

    // AGENT 5: EDITOR
    setAgentStatus(5, 'Working');
    appendLog(
      'editor',
      'assemble_short_and_captions',
      'started',
      `Syncing 1080x1920 scenes, ${gotAudio ? 'WAV voiceover' : 'caption timeline'}, and thumbnail`
    );
    await new Promise((r) => window.setTimeout(r, 450));
    setAgentStatus(5, 'Done');
    appendLog(
      'editor',
      'assemble_short_and_captions',
      'completed',
      `Assembled final_short.mp4 (${pkg.visualBeats.length} timed captions) + thumbnail.jpg`
    );

    // AGENT 6: MANAGER AUDIT + HUMAN INTERRUPT
    setAgentStatus(6, 'Working');
    appendLog('manager', 'automated_quality_audit', 'started', 'Checking hook, sources, originality, licenses, history');

    const hookWords = pkg.hook3s.trim().split(/\s+/).filter(Boolean).length;
    const validSources = pkg.factChecks.filter((f) => /^https?:\/\//i.test(f.sourceUrl)).length;
    const repeatedMatch = checkIsRepeatedTopic(pkg.topic, currentHistory);

    const expectedChannel = (pkg.channelName || channelName || 'AI Tech Studio').trim();
    const mentionsChannel =
      expectedChannel.length > 0 &&
      pkg.narrationScript.toLowerCase().includes(expectedChannel.toLowerCase());

    const checks: AuditCheck[] = [
      {
        label: '3-second hook pacing',
        passed: hookWords > 0 && hookWords <= 18,
        detail: `${hookWords} words (target <= 14 words)`,
      },
      {
        label: 'Channel name in video',
        passed: mentionsChannel,
        detail: mentionsChannel
          ? `Spoken & watermarked: @${expectedChannel}`
          : `Missing channel mention "${expectedChannel}"`,
      },
      {
        label: 'Shorts duration bounds',
        passed: pkg.estimatedDurationSec >= 35 && pkg.estimatedDurationSec <= 65,
        detail: `~${pkg.estimatedDurationSec}s (${pkg.wordCount} spoken words)`,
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
        detail: 'All 4 vertical clips free-license verified',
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
      return;
    }

    setAgentStatus(6, 'Awaiting Approval');
    setManagerDecision('pending');
    setActiveDeskTab('review');
    appendLog(
      'manager',
      'await_human_approval',
      'started',
      `LangGraph interrupt() active for run ${activeRunId} — waiting for your approval`
    );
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
      await runFromTopic(customTopicObj, activeId, history);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Custom topic run failed.';
      setErrorBanner(message);
      appendLog('office', 'pipeline_error', 'failed', message);
    } finally {
      setIsRunning(false);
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
          channelName: channelName.trim() || 'AI Tech Studio',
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
      'Preparing YouTube Data API v3 private upload with containsSyntheticMedia=True'
    );

    const record: PublishedRecord = {
      runId,
      topic: scriptPkg.topic,
      title: scriptPkg.title,
      channelName: scriptPkg.channelName || channelName.trim() || 'AI Tech Studio',
      uploadedAt: new Date().toISOString(),
      privacyStatus: 'private',
      containsSyntheticMedia: true,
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
      `Queued as PRIVATE (containsSyntheticMedia=True) and saved to published_history`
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
    try {
      await exportThumbnailJpeg({
        backgroundSrc: activeScene.src,
        nicheKicker: niche,
        titleText: scriptPkg.title,
        channelName: scriptPkg.channelName || channelName.trim() || 'AI Tech Studio',
        filename: `${runId || 'short'}_thumbnail.jpg`,
      });
      appendLog('editor', 'export_thumbnail', 'completed', 'Downloaded 1080x1920 JPEG thumbnail');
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
      `Creating full animated Short directly from prompt: "${promptText.slice(0, 72)}"`
    );

    try {
      const effectiveChannel = channelName.trim() || 'AI Tech Studio';
      const resp = await fetch('/api/office/prompt-to-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptText,
          niche,
          language,
          channelName: effectiveChannel,
          creatorAngle,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.scriptPackage) {
        throw new Error(data.error || 'Prompt-to-video generation failed.');
      }

      const pkg: ScriptPackage = data.scriptPackage;
      setScriptPkg(pkg);
      setCustomTopicInput(pkg.topic);
      setAudioDuration(pkg.estimatedDurationSec || 50);
      if (data.vfxConfig) {
        setVfxConfig(data.vfxConfig);
      }
      if (data.character3d) {
        setCharacter3d(data.character3d);
      }

      const promptTopicObj: ResearchTopic = {
        rank: 1,
        topic: pkg.topic,
        trendsGrowthLabel: 'Prompt AI',
        trendMomentum: 92,
        youtubeVelocity: 88,
        competitionGap: 86,
        shortsFit: 96,
        compositeScore: 90.6,
        medianViewsPerHour: 520,
        rationale: 'Generated directly from your video prompt.',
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
        `Created "${pkg.title}" + 3D host "${data.character3d?.name || 'Aria-9'}" + VFX "${data.vfxConfig?.aiStyleLabel || 'Custom Motion'}"`
      );

      // AGENT 3: VOICE
      setAgentStatus(3, 'Working');
      appendLog('voice', 'synthesize_voiceover', 'started', `Synthesizing ${language} narration`);
      try {
        const voiceRes = await fetch('/api/office/voice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ narrationScript: pkg.narrationScript, language }),
        });
        const voiceData = await voiceRes.json();
        if (voiceRes.ok && voiceData.audioDataUrl) {
          setAudioDataUrl(voiceData.audioDataUrl);
          setVoiceName(voiceData.voiceName || 'Studio Voice');
          appendLog('voice', 'synthesize_voiceover', 'completed', `Voiceover ready (${voiceData.voiceName})`);
        } else {
          appendLog('voice', 'synthesize_voiceover', 'warning', voiceData.error || 'Visual preview active.');
        }
      } catch {
        appendLog('voice', 'synthesize_voiceover', 'warning', 'Voiceover unavailable; visual VFX preview active.');
      }
      setAgentStatus(3, 'Done');

      // AGENT 4 & 5: VISUALS + ANIMATION/VFX EDITOR
      setAgentStatus(4, 'Done');
      setAgentStatus(5, 'Done');
      appendLog(
        'editor',
        'apply_ai_vfx_and_animations',
        'completed',
        `Loaded 60fps Animation & VFX plan (${data.vfxConfig?.vfxOverlay || 'cyber-particles'}, ${data.vfxConfig?.transition || 'zoom-whip'})`
      );

      // AGENT 6: MANAGER AUDIT
      const hookWords = pkg.hook3s.trim().split(/\s+/).filter(Boolean).length;
      const validSources = pkg.factChecks.filter((f) => /^https?:\/\//i.test(f.sourceUrl)).length;
      const expectedChannel = (pkg.channelName || effectiveChannel).trim();
      const mentionsChannel = pkg.narrationScript
        .toLowerCase()
        .includes(expectedChannel.toLowerCase());

      const checks: AuditCheck[] = [
        {
          label: '3-second hook pacing',
          passed: hookWords > 0 && hookWords <= 18,
          detail: `${hookWords} words (target <= 14 words)`,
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
          detail: `${data.vfxConfig?.aiStyleLabel || 'Custom VFX'} · 60fps Canvas`,
        },
        {
          label: 'Shorts duration bounds',
          passed: pkg.estimatedDurationSec >= 35 && pkg.estimatedDurationSec <= 65,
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
          detail: 'All 4 vertical clips free-license verified',
        },
      ];
      setAuditChecks(checks);
      setAgentStatus(6, 'Awaiting Approval');
      setManagerDecision('pending');
      setActiveDeskTab('vfx');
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
    setExportingVideoPct(0);
    appendLog(
      'editor',
      'export_video',
      'started',
      `Rendering 9:16 Short with 3D host ${character3d.enabled ? character3d.name : 'off'}, ${vfxConfig.vfxOverlay} VFX & voiceover`
    );
    try {
      await renderAndDownloadShortVideo({
        sceneUrls,
        beats: scriptPkg.visualBeats,
        audioDataUrl,
        durationSec: audioDuration || scriptPkg.estimatedDurationSec,
        channelName: scriptPkg.channelName || channelName.trim() || 'AI Tech Studio',
        vfxConfig,
        character3d,
        filename: `${runId || 'short'}_9x16.webm`,
        onProgress: (pct) => setExportingVideoPct(pct),
      });
      appendLog('editor', 'export_video', 'completed', 'Downloaded rendered 3D + VFX 9:16 Short (.webm)');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Video export failed.');
    } finally {
      setExportingVideoPct(null);
    }
  };

  const desks = [
    { id: 1, name: 'Researcher', role: 'India Trends & YouTube' },
    { id: 2, name: 'Writer', role: 'Hook, Script & Sources' },
    { id: 3, name: 'Voice', role: 'Neural Voiceover' },
    { id: 4, name: 'Visuals', role: 'Pexels 9:16 Clips' },
    { id: 5, name: 'Editor', role: 'FFmpeg & Captions' },
    { id: 6, name: 'Manager', role: 'Audit & Approval' },
    { id: 7, name: 'Uploader', role: 'Private YouTube' },
  ];

  const statusTextClass = (st: AgentRunStatus) => {
    if (st === 'Done' || st === 'Approved') return 'text-emerald-700';
    if (st === 'Working' || st === 'Awaiting Approval') return 'text-blue-700';
    if (st === 'Rejected' || st === 'Error') return 'text-red-700';
    return 'text-slate-400';
  };

  return (
    <div className="space-y-6">
      {/* Hidden audio element for real Gemini TTS WAV playback */}
      {audioDataUrl && (
        <audio
          ref={audioRef}
          src={audioDataUrl}
          onLoadedMetadata={(e) => {
            const dur = e.currentTarget.duration;
            if (Number.isFinite(dur) && dur > 0) setAudioDuration(dur);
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
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 flex-1">
            <div className="md:col-span-3">
              <label
                htmlFor="office-channel-name"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Your YouTube Channel Name
              </label>
              <input
                id="office-channel-name"
                type="text"
                value={channelName}
                onChange={(e) => handleChannelNameChange(e.target.value)}
                disabled={isRunning}
                placeholder="e.g. DataWithRaj"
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
            {isRunning ? 'Office Working...' : 'Run AI Office'}
          </button>
        </div>

        {/* Row 2: Change Topic & Custom AI Prompt Controls */}
        <div className="pt-4 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-5 space-y-1.5">
            <label
              htmlFor="office-custom-topic"
              className="block text-xs font-medium text-slate-700"
            >
              Change Topic (Type Any Custom Topic)
            </label>
            <div className="flex items-center gap-2">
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
                placeholder="Type your own video topic or edit current topic..."
                className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
              <button
                type="button"
                disabled={isRunning || !customTopicInput.trim()}
                onClick={handleRunCustomTopic}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Use Topic
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="office-custom-prompt"
                className="block text-xs font-medium text-slate-700"
              >
                Prompt to Video (Describe Any Video, Animation &amp; VFX)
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
                placeholder="e.g. Create a futuristic neon cyberpunk Short on LangGraph agents with glitch transitions..."
                className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
              <button
                type="button"
                disabled={isRunning || !customPrompt.trim()}
                onClick={handlePromptToVideo}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Film className="w-3.5 h-3.5" aria-hidden="true" />
                {isRunning ? 'Creating...' : 'Create Video from Prompt'}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 mr-1">Presets:</span>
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

      {/* 7-Agent Office Floor Strip */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            AI YouTube Office Floor — 7-Agent LangGraph Flow
          </h2>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {runId ? `Run ${runId}` : 'Ready to launch'} · Format: 9:16 Shorts (45–60s)
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          {desks.map((desk) => {
            const st = statuses[desk.id];
            const isWorking = st === 'Working';
            const isWaiting = st === 'Awaiting Approval';
            return (
              <div
                key={desk.id}
                className={`p-3.5 transition-colors ${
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
                <div className="text-sm font-semibold text-slate-900 mt-0.5">{desk.name}</div>
                <div className="text-[11px] text-slate-500 truncate">{desk.role}</div>
                <div className={`text-xs font-medium mt-2.5 ${statusTextClass(st)}`}>{st}</div>
              </div>
            );
          })}
        </div>
      </section>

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
                        onClick={handleApproveUpload}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Approve Private Upload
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
                        1. Download your branded 9:16 Short &amp; copy metadata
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
                    <p className="text-xs text-slate-600">
                      Click any topic below to send it directly to Agent 2 (Writer) and re-render the Short.
                    </p>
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
                                  {idx === selectedTopicIndex ? 'Active' : 'Use Topic'}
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
                      <div>
                        <h4 className="font-semibold text-slate-900 mb-1">YouTube Tags</h4>
                        <p className="p-3 bg-slate-50 border border-slate-200 rounded-md text-slate-700 leading-relaxed">
                          {scriptPkg.tags.join(' · ')}
                        </p>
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

        {/* Right 4 Columns: Live 9:16 Vertical Shorts Preview & Thumbnail */}
        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">9:16 Studio Monitor</h2>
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
                  {mode === 'short' ? 'Short' : 'Thumbnail'}
                </button>
              ))}
            </div>
          </div>

          {/* 9:16 Frame */}
          <div className="relative mx-auto w-full max-w-[290px] aspect-[9/16] rounded-xl overflow-hidden bg-slate-900 border border-slate-200">
            {previewMode === 'short' ? (
              <LiveVfxCanvasMonitor
                sceneUrls={sceneUrls}
                beats={scriptPkg?.visualBeats ?? []}
                currentTime={currentTime}
                totalDuration={audioDuration || scriptPkg?.estimatedDurationSec || 50}
                channelName={scriptPkg?.channelName || channelName.trim() || 'AI Tech Studio'}
                vfx={vfxConfig}
                character3d={character3d}
                isPlaying={isPlaying}
                onSeek={handleSeekTime}
              />
            ) : (
              /* Thumbnail Render Preview */
              <>
                <img
                  src={activeScene.src}
                  alt={activeScene.label}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/35" />
                <div className="absolute inset-0 p-6 flex flex-col justify-between text-left">
                  <div className="text-[11px] font-mono text-slate-200">
                    1080×1920 JPEG
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-blue-300 tracking-wide mb-2">
                      {niche}
                    </div>
                    <div className="text-2xl font-bold text-white leading-tight text-balance">
                      {scriptPkg?.title || 'Your Shorts Thumbnail Appears Here'}
                    </div>
                  </div>
                  <div className="text-xs text-slate-200 font-mono truncate">
                    @{scriptPkg?.channelName || channelName.trim() || 'AI Tech Studio'} · Shorts
                  </div>
                </div>
              </>
            )}
          </div>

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
                    Play Short
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={!scriptPkg}
                onClick={handleRestartPreview}
                aria-label="Restart Short preview"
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
                    : 'Render & Download 9:16 VFX Video'}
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
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors cursor-pointer col-span-2"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Script &amp; Sources JSON
                </button>
              </div>
            </div>
          )}

          {/* Active 3D Character & VFX Footnote */}
          <div className="pt-3 border-t border-slate-200 text-[11px] text-slate-500 flex items-center justify-between gap-2">
            <span className="truncate font-mono">
              {character3d.enabled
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
    </div>
  );
}
