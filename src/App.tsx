import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Download,
  FileCode2,
  FolderOpen,
  Play,
  Search,
  Terminal,
} from 'lucide-react';
import {
  AGENT_ROADMAP,
  FOLDER_TREE_TEXT,
  PROJECT_FILES,
  type ProjectFile,
} from './data/projectFiles';
import {
  downloadProjectZipWithDatabase,
  type StudioDatabaseSnapshot,
} from './utils/studioExport';
import OfficeFloor from './components/OfficeFloor';

type WorkspaceTab = 'office' | 'explorer' | 'architecture' | 'setup' | 'tests';
type LanguageChoice = 'English' | 'Telugu' | 'Hindi';
type VideoFormatChoice = 'short' | 'long';

const VIDEO_FORMAT_STORAGE_KEY = 'katta_manik_video_format_v1';

function loadSavedVideoFormat(): VideoFormatChoice {
  try {
    const saved = window.localStorage.getItem(VIDEO_FORMAT_STORAGE_KEY);
    return saved === 'long' ? 'long' : 'short';
  } catch {
    return 'short';
  }
}

interface SimulatedTopic {
  topic: string;
  growthLabel: string;
  trendMomentum: number;
  medianViewsPerHour: number;
  recentShortsCount: number;
}

const SAMPLE_TOPICS_BY_LANGUAGE: Record<LanguageChoice, SimulatedTopic[]> = {
  English: [
    {
      topic: 'LangGraph multi agent workflow tip',
      growthLabel: 'Breakout',
      trendMomentum: 96,
      medianViewsPerHour: 1420,
      recentShortsCount: 6,
    },
    {
      topic: 'Python Polars vs Pandas speed benchmark',
      growthLabel: '+340%',
      trendMomentum: 81,
      medianViewsPerHour: 680,
      recentShortsCount: 5,
    },
    {
      topic: 'RAG hallucination fix in 3 lines',
      growthLabel: '+260%',
      trendMomentum: 76,
      medianViewsPerHour: 510,
      recentShortsCount: 7,
    },
    {
      topic: 'SQL window functions interview trick',
      growthLabel: '+190%',
      trendMomentum: 71,
      medianViewsPerHour: 430,
      recentShortsCount: 9,
    },
    {
      topic: 'Free local LLM setup on 8GB RAM',
      growthLabel: '+150%',
      trendMomentum: 68,
      medianViewsPerHour: 390,
      recentShortsCount: 8,
    },
  ],
  Telugu: [
    {
      topic: 'AI agents Telugu roadmap 2026',
      growthLabel: 'Breakout',
      trendMomentum: 95,
      medianViewsPerHour: 980,
      recentShortsCount: 3,
    },
    {
      topic: 'Python data science interview tips Telugu',
      growthLabel: '+310%',
      trendMomentum: 80,
      medianViewsPerHour: 540,
      recentShortsCount: 4,
    },
    {
      topic: 'Prompt engineering tricks for coding',
      growthLabel: '+220%',
      trendMomentum: 74,
      medianViewsPerHour: 460,
      recentShortsCount: 5,
    },
    {
      topic: 'SQL fast revision trick for freshers',
      growthLabel: '+175%',
      trendMomentum: 70,
      medianViewsPerHour: 320,
      recentShortsCount: 6,
    },
    {
      topic: 'Free AI tools for data analysts',
      growthLabel: '+140%',
      trendMomentum: 67,
      medianViewsPerHour: 290,
      recentShortsCount: 7,
    },
  ],
  Hindi: [
    {
      topic: 'LangGraph AI agent tutorial Hindi',
      growthLabel: 'Breakout',
      trendMomentum: 97,
      medianViewsPerHour: 1850,
      recentShortsCount: 6,
    },
    {
      topic: 'Data science resume mistake fix Hindi',
      growthLabel: '+380%',
      trendMomentum: 83,
      medianViewsPerHour: 910,
      recentShortsCount: 7,
    },
    {
      topic: 'Python automation script 60 sec tip',
      growthLabel: '+240%',
      trendMomentum: 75,
      medianViewsPerHour: 640,
      recentShortsCount: 8,
    },
    {
      topic: 'Power BI vs SQL career benchmark',
      growthLabel: '+185%',
      trendMomentum: 71,
      medianViewsPerHour: 520,
      recentShortsCount: 9,
    },
    {
      topic: 'RAG pipeline explained simply Hindi',
      growthLabel: '+155%',
      trendMomentum: 68,
      medianViewsPerHour: 410,
      recentShortsCount: 5,
    },
  ],
};

const SHORTS_ACTION_TERMS = new Set([
  'tip',
  'tips',
  'trick',
  'tricks',
  'vs',
  'how',
  'best',
  'tool',
  'tools',
  'python',
  'ai',
  'llm',
  'agent',
  'agents',
  'rag',
  'sql',
  'pandas',
  'prompt',
  'model',
  'roadmap',
  'interview',
  'mistake',
  'free',
  'fast',
  'benchmark',
  'workflow',
]);

function computeResearcherScore(item: SimulatedTopic) {
  const trendMomentum = Math.max(0, Math.min(100, item.trendMomentum));
  const youtubeVelocity =
    item.medianViewsPerHour > 0
      ? Math.min(100, Math.log10(item.medianViewsPerHour + 1) * 33.33)
      : 10;
  const demandRatio = item.medianViewsPerHour / Math.max(item.recentShortsCount, 1);
  const competitionGap =
    item.recentShortsCount === 0
      ? 45
      : Math.min(100, 25 + Math.log10(demandRatio + 1) * 30);

  const tokens = item.topic
    .split(/\s+/)
    .map((t) => t.replace(/[.,!?#]/g, '').toLowerCase())
    .filter(Boolean);
  const lengthScore = tokens.length >= 2 && tokens.length <= 7 ? 80 : 55;
  const actionHits = tokens.filter((t) => SHORTS_ACTION_TERMS.has(t)).length;
  const shortsFit = Math.min(100, lengthScore + Math.min(20, actionHits * 10));

  const composite =
    trendMomentum * 0.35 +
    youtubeVelocity * 0.35 +
    competitionGap * 0.15 +
    shortsFit * 0.15;

  return {
    trendMomentum: Number(trendMomentum.toFixed(1)),
    youtubeVelocity: Number(youtubeVelocity.toFixed(1)),
    competitionGap: Number(competitionGap.toFixed(1)),
    shortsFit: Number(shortsFit.toFixed(1)),
    composite: Number(composite.toFixed(1)),
  };
}

function triggerDownload(filename: string, content: string, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('office');
  const [selectedFilePath, setSelectedFilePath] = useState<string>(PROJECT_FILES[0].path);
  const [fileQuery, setFileQuery] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [selectedLanguage, setSelectedLanguage] = useState<LanguageChoice>('English');
  const [videoFormat, setVideoFormat] = useState<VideoFormatChoice>(() => loadSavedVideoFormat());
  const [nicheInput, setNicheInput] = useState<string>('AI and data science tips');
  const [selectedAgentId, setSelectedAgentId] = useState<number>(1);
  const [isDownloadingZip, setIsDownloadingZip] = useState(false);
  const studioSnapshotRef = useRef<StudioDatabaseSnapshot | null>(null);

  const handleVideoFormatChange = useCallback((nextFormat: VideoFormatChoice) => {
    setVideoFormat(nextFormat);
    try {
      window.localStorage.setItem(VIDEO_FORMAT_STORAGE_KEY, nextFormat);
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const handleSnapshotUpdate = useCallback((snapshot: StudioDatabaseSnapshot) => {
    studioSnapshotRef.current = snapshot;
  }, []);

  const filteredFiles = useMemo(() => {
    const q = fileQuery.trim().toLowerCase();
    if (!q) return PROJECT_FILES;
    return PROJECT_FILES.filter(
      (f) => f.path.toLowerCase().includes(q) || f.role.toLowerCase().includes(q)
    );
  }, [fileQuery]);

  const activeFile: ProjectFile = useMemo(() => {
    return PROJECT_FILES.find((f) => f.path === selectedFilePath) ?? PROJECT_FILES[0];
  }, [selectedFilePath]);

  const scoredSimulation = useMemo(() => {
    return SAMPLE_TOPICS_BY_LANGUAGE[selectedLanguage]
      .map((item) => ({
        ...item,
        scores: computeResearcherScore(item),
      }))
      .sort((a, b) => b.scores.composite - a.scores.composite);
  }, [selectedLanguage]);

  const activeAgentSpec = useMemo(() => {
    return AGENT_ROADMAP.find((a) => a.id === selectedAgentId) ?? AGENT_ROADMAP[0];
  }, [selectedAgentId]);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      setCopiedKey(null);
    }
  };

  const handleDownloadProjectZip = async () => {
    if (isDownloadingZip) return;
    setIsDownloadingZip(true);
    try {
      let fallbackHistory: Array<Record<string, unknown>> = [];
      let fallbackChannel = 'kattamanik';
      let fallbackPrompt = '';
      try {
        const rawHist = window.localStorage.getItem('ai_youtube_office_published_history_v1');
        if (rawHist) fallbackHistory = JSON.parse(rawHist);
        const savedChannel = window.localStorage.getItem('katta_manik_channel_handle_v2');
        fallbackChannel =
          savedChannel && savedChannel.trim() && savedChannel.trim() !== 'AI Tech Studio'
            ? savedChannel.trim()
            : 'kattamanik';
        fallbackPrompt =
          window.localStorage.getItem('ai_youtube_office_custom_prompt_v1') || '';
      } catch {
        // Ignore storage read errors
      }

      const snapshot: StudioDatabaseSnapshot = studioSnapshotRef.current ?? {
        channelName: fallbackChannel,
        niche: nicheInput,
        language: selectedLanguage,
        videoFormat,
        customPrompt: fallbackPrompt,
        history: fallbackHistory,
      };
      await downloadProjectZipWithDatabase(snapshot);
    } finally {
      setIsDownloadingZip(false);
    }
  };

  const codeLines = useMemo(() => activeFile.content.split('\n'), [activeFile.content]);

  const setupCommands = `cd ai_youtube_office
python3.11 -m venv .venv
source .venv/bin/activate   # Windows: .venv\\Scripts\\activate
pip install -r requirements.txt
cp .env.example .env
# System dependency for Agent 5 (Editor):
# macOS: brew install ffmpeg | Ubuntu: sudo apt install ffmpeg`;

  const envSnippet = `CHANNEL_NAME="kattamanik"
CHANNEL_NICHE="${nicheInput}"
CHANNEL_LANGUAGE="${selectedLanguage}"
VIDEO_FORMAT="${videoFormat === 'long' ? 'long_16_9' : 'shorts_9_16'}"
TARGET_REGION="IN"
YOUTUBE_API_KEY="paste_your_youtube_data_api_v3_key_here"
GEMINI_API_KEY="paste_your_gemini_api_key_here"
GEMINI_MODEL="gemini-4-hydrogen"
CREATOR_ANGLE="Practical Indian AI & data engineer sharing one immediately usable production tip"
PEXELS_API_KEY="paste_your_pexels_api_key_here"
YOUTUBE_OAUTH_CLIENT_SECRETS_FILE="secrets/client_secret.json"`;

  const offlineTestCommand = `pytest -v`;
  const liveTestCommand = `pytest -v -m live`;
  const runAgentCommand = `python -m src.graph`;

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 flex flex-col">
      {/* Top Bar: 3-zone contract */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-6 h-16 flex items-center justify-between gap-8">
        <a
          href="#office"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('office');
          }}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Katta Manik
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
          {(
            [
              ['office', 'Office'],
              ['explorer', 'Code'],
              ['architecture', 'Architecture'],
              ['setup', 'Setup'],
              ['tests', 'Tests'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                activeTab === id
                  ? 'text-slate-900 border-blue-600'
                  : 'text-slate-600 border-transparent hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            disabled={isDownloadingZip}
            onClick={handleDownloadProjectZip}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Database className="w-3.5 h-3.5" aria-hidden="true" />
            {isDownloadingZip ? 'Building ZIP + DB...' : 'Download ZIP + DB'}
          </button>
        </div>
      </header>

      {/* Mobile Tab Switcher */}
      <div className="md:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-1 overflow-x-auto">
        {(
          [
            ['office', 'Office'],
            ['explorer', 'Code'],
            ['architecture', 'Architecture'],
            ['setup', 'Setup'],
            ['tests', 'Tests'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              activeTab === id
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Main Workspace Split */}
      <div className="flex-1 flex flex-col lg:flex-row max-w-[1440px] w-full mx-auto">
        {/* Left Sidebar */}
        <aside className="w-full lg:w-[272px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 p-5 flex flex-col gap-6">
          {/* 7-Agent Incremental Build Queue */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-semibold text-slate-900">LangGraph Agents</h2>
              <span className="text-xs text-emerald-700 font-mono tabular-nums">7 / 7 built</span>
            </div>
            <ol className="space-y-1">
              {AGENT_ROADMAP.map((agent) => {
                const isSelected = selectedAgentId === agent.id;
                const isBuilt = agent.status === 'Built';
                return (
                  <li key={agent.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAgentId(agent.id);
                        setSelectedFilePath(agent.filePath);
                        if (activeTab !== 'architecture') {
                          setActiveTab('explorer');
                        }
                      }}
                      className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                        isSelected
                          ? 'bg-slate-100 text-slate-900 font-semibold'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="truncate">
                        <span className="font-mono tabular-nums text-slate-400 mr-2">
                          0{agent.id}.
                        </span>
                        {agent.name}
                      </span>
                      <span
                        className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${
                          isBuilt ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {agent.status}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>

          <hr className="border-slate-200" />

          {/* Project File Explorer */}
          <div className="flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-semibold text-slate-900">Project Files</h2>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {PROJECT_FILES.length} files
              </span>
            </div>

            <div className="relative mb-3">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={fileQuery}
                onChange={(e) => setFileQuery(e.target.value)}
                placeholder="Filter files..."
                aria-label="Filter project files"
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:bg-white"
              />
            </div>

            <ul className="space-y-0.5 overflow-y-auto max-h-[380px] pr-1">
              {filteredFiles.map((file) => {
                const isActive =
                  activeTab === 'explorer' && selectedFilePath === file.path;
                return (
                  <li key={file.path}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFilePath(file.path);
                        setActiveTab('explorer');
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs transition-colors flex items-center gap-2 cursor-pointer ${
                        isActive
                          ? 'bg-blue-50 text-blue-700 font-medium'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <FileCode2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? 'text-blue-600' : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate font-mono text-[12px]">
                        {file.folder === 'root' ? file.name : `${file.folder}/${file.name}`}
                      </span>
                    </button>
                  </li>
                );
              })}
              {filteredFiles.length === 0 && (
                <li className="px-2.5 py-4 text-xs text-slate-500">
                  No files match &ldquo;{fileQuery}&rdquo;.
                </li>
              )}
            </ul>
          </div>
        </aside>

        {/* Main Viewport */}
        <main className="flex-1 min-w-0 p-6 lg:p-8 space-y-6">
          {/* Context Summary Header */}
          <section className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200">
            <div className="space-y-1.5">
              <p className="text-xs text-slate-500">
                Katta Manik · 7-Agent LangGraph Office · Researcher &rarr; Writer &rarr; Voice &rarr; Visuals &rarr; Editor &rarr; Manager &rarr; Uploader
              </p>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-balance">
                Katta Manik — AI YouTube Office
              </h1>
              <p className="text-sm text-slate-600 max-w-2xl">
                Free AI YouTube studio for <strong>@kattamanik</strong>: 3D animated office floor, real-world footage + 3D/VFX Long (16:9) &amp; Short (9:16) videos, AI hashtag suggestions, auto-updated topic &amp; source thumbnails, neural voiceover, and live SQLite auto-sync.
              </p>
            </div>

            <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1 shrink-0">
              <span>Region: India (IN)</span>
              <span aria-hidden="true">·</span>
              <span>{videoFormat === 'long' ? 'Long 16:9 (2–4 min)' : 'Shorts 9:16 (45–60s)'}</span>
              <span aria-hidden="true">·</span>
              <span>Auto-Sync SQLite</span>
            </div>
          </section>

          {/* TAB 0: LIVE KATTA MANIK OFFICE FLOOR */}
          {activeTab === 'office' && (
            <OfficeFloor
              niche={nicheInput}
              onNicheChange={setNicheInput}
              language={selectedLanguage}
              onLanguageChange={setSelectedLanguage}
              videoFormat={videoFormat}
              onVideoFormatChange={handleVideoFormatChange}
              onSnapshotUpdate={handleSnapshotUpdate}
            />
          )}

          {/* TAB 1: CODE EXPLORER */}
          {activeTab === 'explorer' && (
            <section className="space-y-6">
              {/* Folder Tree Reference */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2 min-w-0">
                    <FolderOpen className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      Project Folder Structure
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy('tree', FOLDER_TREE_TEXT)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedKey === 'tree' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        Copy Tree
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-4 text-xs leading-relaxed text-slate-800 bg-slate-50/70 overflow-x-auto font-mono">
                  {FOLDER_TREE_TEXT}
                </pre>
              </div>

              {/* Active File Code Panel */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-mono font-semibold text-slate-900 truncate">
                      {activeFile.path}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {activeFile.role} · <span className="font-mono tabular-nums">{codeLines.length} lines</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopy(activeFile.path, activeFile.content)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copiedKey === activeFile.path ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          Copy File
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerDownload(activeFile.name, activeFile.content)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      Download
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto bg-[#0f172a] text-slate-100">
                  <table className="w-full border-collapse text-xs font-mono leading-6">
                    <tbody>
                      {codeLines.map((line, index) => (
                        <tr key={index} className="hover:bg-slate-800/60">
                          <td className="select-none text-right pr-4 pl-4 text-slate-500 tabular-nums w-12 align-top">
                            {index + 1}
                          </td>
                          <td className="pr-6 whitespace-pre text-slate-100">{line || ' '}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {/* TAB 2: ARCHITECTURE & SCORING */}
          {activeTab === 'architecture' && (
            <section className="space-y-6">
              {/* Selected Agent Specification */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500">
                      Node 0{activeAgentSpec.id} · {activeAgentSpec.modulePath}
                    </p>
                    <h2 className="text-lg font-semibold text-slate-900 mt-0.5">
                      {activeAgentSpec.name} Agent
                    </h2>
                  </div>
                  <span
                    className={`text-xs font-medium ${
                      activeAgentSpec.status === 'Built'
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {activeAgentSpec.status === 'Built'
                      ? `Implemented in Stage ${activeAgentSpec.id}`
                      : 'Queued — reply "next" to build sequentially'}
                  </span>
                </div>
                <p className="text-sm text-slate-600">{activeAgentSpec.summary}</p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-200 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900 mb-1">State Inputs</div>
                    <div className="text-slate-600 font-mono">{activeAgentSpec.inputs}</div>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-900 mb-1">State Outputs</div>
                    <div className="text-slate-600 font-mono">{activeAgentSpec.outputs}</div>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-900 mb-1">Primary Tools</div>
                    <div className="text-slate-600 font-mono">{activeAgentSpec.tools}</div>
                  </div>
                </div>
              </div>

              {/* Interactive Scoring Formula Inspector */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="p-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Researcher Composite Scoring Formula
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      0.35 × Trend Momentum + 0.35 × YouTube Velocity + 0.15 × Competition Gap + 0.15 × Shorts Fit
                    </p>
                  </div>

                  {/* Interactive Language Segmented Control */}
                  <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
                    {(['English', 'Telugu', 'Hindi'] as const).map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => setSelectedLanguage(lang)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          selectedLanguage === lang
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {lang}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th className="py-2.5 px-4 font-semibold">Rank</th>
                        <th className="py-2.5 px-4 font-semibold">Rising Topic ({selectedLanguage}, India)</th>
                        <th className="py-2.5 px-4 font-semibold">Trends 7d</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Views / hr</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Momentum</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Velocity</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Gap</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Fit</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Composite</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {scoredSimulation.map((row, idx) => (
                        <tr key={row.topic} className="hover:bg-slate-50/80">
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                            #{idx + 1}
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900">{row.topic}</td>
                          <td className="py-3 px-4 font-mono text-slate-700">{row.growthLabel}</td>
                          <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700">
                            {row.medianViewsPerHour.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-600">
                            {row.scores.trendMomentum.toFixed(1)}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-600">
                            {row.scores.youtubeVelocity.toFixed(1)}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-600">
                            {row.scores.competitionGap.toFixed(1)}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-600">
                            {row.scores.shortsFit.toFixed(1)}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold text-slate-900">
                            {row.scores.composite.toFixed(1)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {/* TAB 3: SETUP */}
          {activeTab === 'setup' && (
            <section className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                <h2 className="text-base font-semibold text-slate-900">
                  1. Customize Niche &amp; Language for .env
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="niche-input"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Channel Niche
                    </label>
                    <input
                      id="niche-input"
                      type="text"
                      value={nicheInput}
                      onChange={(e) => setNicheInput(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <span className="block text-xs font-medium text-slate-700 mb-1.5">
                      Target Language
                    </span>
                    <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                      {(['English', 'Telugu', 'Hindi'] as const).map((lang) => (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => setSelectedLanguage(lang)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                            selectedLanguage === lang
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

                <div className="border border-slate-200 rounded-md overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-xs font-mono text-slate-700">.env</span>
                    <button
                      type="button"
                      onClick={() => handleCopy('env', envSnippet)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                    >
                      {copiedKey === 'env' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="p-3.5 text-xs font-mono bg-[#0f172a] text-slate-100 overflow-x-auto">
                    {envSnippet}
                  </pre>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="text-base font-semibold text-slate-900">
                    2. Install Dependencies Locally (Python 3.11+)
                  </h2>
                  <button
                    type="button"
                    onClick={() => handleCopy('setup', setupCommands)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors cursor-pointer"
                  >
                    {copiedKey === 'setup' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        Copy Commands
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-4 text-xs font-mono bg-[#0f172a] text-slate-100 rounded-md overflow-x-auto leading-6">
                  {setupCommands}
                </pre>
                <p className="text-xs text-slate-600">
                  Add <code className="font-mono text-slate-800">YOUTUBE_API_KEY</code>, <code className="font-mono text-slate-800">GEMINI_API_KEY</code>, and <code className="font-mono text-slate-800">PEXELS_API_KEY</code> to <code className="font-mono text-slate-800">.env</code>, install FFmpeg, and place your Google Cloud Desktop OAuth JSON at <code className="font-mono text-slate-800">secrets/client_secret.json</code>.
                </p>
              </div>
            </section>
          )}

          {/* TAB 4: TESTS */}
          {activeTab === 'tests' && (
            <section className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  {
                    key: 'offline',
                    title: 'Offline Unit Tests',
                    desc: 'Runs deterministic tests across all 7 agents + interrupt/resume E2E — no API keys needed.',
                    cmd: offlineTestCommand,
                  },
                  {
                    key: 'live',
                    title: 'Live API Smoke Test',
                    desc: 'Calls real Google Trends (IN), YouTube Data API v3, and Gemini Search Grounding.',
                    cmd: liveTestCommand,
                  },
                  {
                    key: 'cli',
                    title: 'Run Full 7-Agent CLI',
                    desc: 'Runs Agents 1–6, pauses for your [y/N] approval, then uploads as private.',
                    cmd: runAgentCommand,
                  },
                ].map((block) => (
                  <div
                    key={block.key}
                    className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                        {block.key === 'cli' ? (
                          <Play className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                        ) : (
                          <Terminal className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                        )}
                        {block.title}
                      </div>
                      <p className="text-xs text-slate-600 mt-1">{block.desc}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-[#0f172a] text-slate-100 px-3 py-2 rounded-md font-mono text-xs">
                      <code className="truncate">{block.cmd}</code>
                      <button
                        type="button"
                        onClick={() => handleCopy(block.key, block.cmd)}
                        aria-label={`Copy ${block.title} command`}
                        className="text-slate-300 hover:text-white shrink-0 cursor-pointer"
                      >
                        {copiedKey === block.key ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Verified Test Suite (tests/test_researcher.py, test_writer.py, test_pipeline_agents.py)
                  </h2>
                </div>
                <div className="divide-y divide-slate-200 text-xs">
                  <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="font-mono font-medium text-slate-900">
                        test_full_7_agent_langgraph_interrupt_approve_and_private_upload
                      </div>
                      <p className="text-slate-600 mt-0.5">
                        Runs Agents 1&ndash;6 end-to-end, verifies LangGraph interrupt() pauses before upload, resumes with approval, and confirms private upload + containsSyntheticMedia=True + history persistence.
                      </p>
                    </div>
                    <span className="font-mono text-emerald-700 whitespace-nowrap shrink-0">
                      Agents 1–7 · E2E
                    </span>
                  </div>
                  <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="font-mono font-medium text-slate-900">
                        test_manager_rejects_repeated_unverified_and_unlicensed_videos
                      </div>
                      <p className="text-slate-600 mt-0.5">
                        Verifies Manager blocks weak hooks, 30-day repeated topics, &lt;2 verified sources, high 4-gram overlap, and any non-Pexels footage before human review.
                      </p>
                    </div>
                    <span className="font-mono text-emerald-700 whitespace-nowrap shrink-0">
                      Agent 6 · Audit Gate
                    </span>
                  </div>
                  <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="font-mono font-medium text-slate-900">
                        test_visuals_blocks_third_party_creator_footage &amp; test_uploader_blocks_without_manager_approval
                      </div>
                      <p className="text-slate-600 mt-0.5">
                        Enforces hard compliance guards prohibiting third-party creator footage and unapproved YouTube uploads.
                      </p>
                    </div>
                    <span className="font-mono text-emerald-700 whitespace-nowrap shrink-0">
                      Agents 4 &amp; 7 · Guards
                    </span>
                  </div>
                  <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="font-mono font-medium text-slate-900">
                        test_writer_produces_original_verified_short_package &amp; test_writer_rejects_copied_unoriginal_script
                      </div>
                      <p className="text-slate-600 mt-0.5">
                        Validates 3s hook, 45&ndash;60s duration estimate, grounded source URLs, visual beats, and 4-gram originality enforcement.
                      </p>
                    </div>
                    <span className="font-mono text-emerald-700 whitespace-nowrap shrink-0">
                      Agent 2 · Writer
                    </span>
                  </div>
                  <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="font-mono font-medium text-slate-900">
                        test_researcher_returns_top_5_scored_topics_and_logs &amp; fallback test
                      </div>
                      <p className="text-slate-600 mt-0.5">
                        Validates India 7-day trend scoring, HTTP 429 fallback to YouTube velocity seeds, JSON artifact output, and JSONL logs.
                      </p>
                    </div>
                    <span className="font-mono text-emerald-700 whitespace-nowrap shrink-0">
                      Agent 1 · Researcher
                    </span>
                  </div>
                </div>
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
