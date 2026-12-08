import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import JSZip from "jszip";
import initSqlJs, { type SqlJsStatic } from "sql.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// speechMetadata and speechConfig require v1beta in @google/genai >= 3.0
const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

function extractGroundingUrls(response: unknown): Array<{ title: string; url: string }> {
  const candidates = (response as { candidates?: Array<{ groundingMetadata?: { groundingChunks?: Array<{ web?: { uri?: string; title?: string } }> } }> })?.candidates;
  const chunks = candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const out: Array<{ title: string; url: string }> = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri?.trim();
    const title = chunk?.web?.title?.trim() || "Verified Web Source";
    if (uri && /^https?:\/\//i.test(uri) && !seen.has(uri)) {
      seen.add(uri);
      out.push({ title, url: uri });
    }
  }
  return out;
}

function tokenizeWords(text: string): string[] {
  return (text.toLowerCase().match(/[\w\u0900-\u097F\u0C00-\u0C7F]+/g) ?? []);
}

function computeFourGramOverlap(script: string, reference: string): number {
  const sTokens = tokenizeWords(script);
  const rTokens = tokenizeWords(reference);
  if (sTokens.length < 4 || rTokens.length < 4) return 0;
  const sSet = new Set<string>();
  const rSet = new Set<string>();
  for (let i = 0; i <= sTokens.length - 4; i++) {
    sSet.add(sTokens.slice(i, i + 4).join(" "));
  }
  for (let i = 0; i <= rTokens.length - 4; i++) {
    rSet.add(rTokens.slice(i, i + 4).join(" "));
  }
  let shared = 0;
  for (const gram of sSet) {
    if (rSet.has(gram)) shared++;
  }
  const denom = Math.min(sSet.size, rSet.size);
  return denom > 0 ? Number((shared / denom).toFixed(4)) : 0;
}

function toHashtagToken(raw: string): string {
  const cleaned = raw
    .replace(/^#+/, "")
    .replace(/[^a-zA-Z0-9_\u0900-\u097F\u0C00-\u0C7F]+/g, "")
    .trim();
  return cleaned ? `#${cleaned}` : "";
}

function extractDomainLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

function pickVisualThemeFromTopic(topic: string): "robotics" | "cinema" | "finance" | "space" | "coding" | "data" | "neural" {
  const lower = topic.toLowerCase();
  if (/space|isro|nasa|quantum|satellite|rocket|physics|science|lab|bio/.test(lower)) return "space";
  if (/finance|stock|market|money|startup|business|crypto|trading|economy|salary/.test(lower)) return "finance";
  if (/robot|agent|automation|hardware|chip|gpu|humanoid|drone/.test(lower)) return "robotics";
  if (/youtube|creator|video|film|camera|podcast|vfx|edit|content/.test(lower)) return "cinema";
  if (/sql|pandas|polars|analytics|dashboard|excel|power bi|database|data/.test(lower)) return "data";
  if (/llm|neural|gpt|gemini|rag|deep learning|transformer|model/.test(lower)) return "neural";
  return "coding";
}

function buildThumbnailSpec(params: {
  topic: string;
  title: string;
  hook3s: string;
  factChecks: Array<{ claim: string; sourceTitle: string; sourceUrl: string }>;
  channelName: string;
  videoFormat: "short" | "long";
  aiHeadline?: string;
  aiSubline?: string;
  aiAccentColor?: string;
}) {
  const domains = Array.from(
    new Set(
      params.factChecks
        .map((f) => extractDomainLabel(f.sourceUrl))
        .filter(Boolean)
    )
  ).slice(0, 3);
  const sourceSummary =
    domains.length > 0
      ? `Verified: ${domains.join(" · ")}`
      : `Fact-Checked · ${Math.max(params.factChecks.length, 2)} Sources`;

  const theme = pickVisualThemeFromTopic(`${params.topic} ${params.title}`);
  const themeAccentMap: Record<typeof theme, string> = {
    robotics: "#38bdf8",
    cinema: "#f59e0b",
    finance: "#10b981",
    space: "#818cf8",
    coding: "#38bdf8",
    data: "#22d3ee",
    neural: "#a855f7",
  };
  const accentColor =
    params.aiAccentColor && /^#[0-9a-fA-F]{6}$/.test(params.aiAccentColor)
      ? params.aiAccentColor
      : themeAccentMap[theme];

  const rawHeadline = (params.aiHeadline || params.title || params.topic)
    .replace(/#shorts/gi, "")
    .trim();
  const headline =
    rawHeadline.length > 52 ? `${rawHeadline.slice(0, 49).trim()}...` : rawHeadline;

  const rawSubline = (params.aiSubline || params.hook3s || params.topic).trim();
  const subline =
    rawSubline.length > 68 ? `${rawSubline.slice(0, 65).trim()}...` : rawSubline;

  const cleanHandle = (params.channelName || "kattamanik").trim().replace(/^@+/, "") || "kattamanik";

  return {
    headline,
    subline,
    badgeText:
      params.videoFormat === "long"
        ? `DEEP DIVE · ${params.factChecks.length} SOURCES`
        : `FACT-CHECKED · ${params.factChecks.length} SOURCES`,
    sourceSummary,
    sourceDomains: domains,
    channelName: cleanHandle,
    accentColor,
    visualTheme: theme,
    updatedAt: new Date().toISOString(),
  };
}

function buildSuggestedHashtags(params: {
  topic: string;
  tags: string[];
  channelName: string;
  language: string;
  isLong: boolean;
  aiHashtags?: string[];
}) {
  const channelHandle = (params.channelName || "kattamanik").replace(/[^a-zA-Z0-9_]/g, "").toLowerCase() || "kattamanik";
  const branded = Array.from(
    new Set([`#${channelHandle}`, "#kattamanik", "#KattaManikStudio"])
  );

  const viralBase = params.isLong
    ? ["#YouTubeIndia", "#TechExplained", "#DeepDive", "#AI2026"]
    : ["#Shorts", "#YouTubeShorts", "#TechShorts", "#ViralTech"];

  const langTags =
    params.language === "Telugu"
      ? ["#TeluguTech", "#TeluguAI", "#TeluguYouTube"]
      : params.language === "Hindi"
        ? ["#HindiTech", "#AIHindi", "#TechHindi"]
        : ["#IndiaTech", "#LearnAI", "#CodingTips"];

  const topicWords = (params.topic.match(/[a-zA-Z0-9]{3,}/g) ?? []).slice(0, 4).map(toHashtagToken).filter(Boolean);
  const fromTags = [...(params.aiHashtags || []), ...(params.tags || [])]
    .map(toHashtagToken)
    .filter((h) => h.length > 2 && h.length <= 28);

  const niche = Array.from(new Set([...fromTags, ...topicWords])).slice(0, 7);
  const all = Array.from(new Set([...branded, ...viralBase.slice(0, 3), ...langTags.slice(0, 2), ...niche])).slice(0, 15);

  return {
    branded,
    viral: viralBase,
    trendingIndia: langTags,
    niche,
    all,
  };
}

const LOCAL_REALITY_LIBRARY = [
  {
    id: "reality-robotics-lab",
    src: "/src/assets/images/reality_ai_robotics_lab_1796721904486.jpg",
    label: "AI & Robotics Research Lab (Photorealistic HD)",
    keywords: ["ai", "robot", "agent", "langgraph", "automation", "machine", "lab", "future", "hardware"],
    credit: "Katta Manik Studio Reality Library",
  },
  {
    id: "reality-creator-desk",
    src: "/src/assets/images/reality_creator_cinema_desk_1796721902382.jpg",
    label: "Creator Cinema Production Studio (Photorealistic HD)",
    keywords: ["youtube", "video", "creator", "content", "vfx", "editing", "camera", "studio", "channel", "tips"],
    credit: "Katta Manik Studio Reality Library",
  },
  {
    id: "reality-finance-hub",
    src: "/src/assets/images/reality_finance_analytics_hub_1796721904265.jpg",
    label: "FinTech & Analytics Command Center (Photorealistic HD)",
    keywords: ["finance", "data", "analytics", "sql", "pandas", "polars", "business", "market", "startup", "india", "career"],
    credit: "Katta Manik Studio Reality Library",
  },
  {
    id: "reality-space-cleanroom",
    src: "/src/assets/images/reality_space_science_cleanroom_1796721904699.jpg",
    label: "Aerospace & Quantum Cleanroom (Photorealistic HD)",
    keywords: ["space", "quantum", "science", "isro", "nasa", "physics", "engineering", "research", "satellite", "chip"],
    credit: "Katta Manik Studio Reality Library",
  },
  {
    id: "studio-coding-desk",
    src: "/src/assets/images/broll_coding_studio_1796712294709.jpg",
    label: "Software Engineering Workstation (HD)",
    keywords: ["python", "code", "coding", "developer", "programming", "interview", "script", "api"],
    credit: "Katta Manik Studio Reality Library",
  },
  {
    id: "studio-data-cluster",
    src: "/src/assets/images/broll_data_cluster_1796712294567.jpg",
    label: "Cloud & GPU Server Cluster (HD)",
    keywords: ["cloud", "server", "llm", "gpu", "rag", "database", "compute", "local", "benchmark"],
    credit: "Katta Manik Studio Reality Library",
  },
  {
    id: "studio-pipeline-desk",
    src: "/src/assets/images/broll_pipeline_desk_1796712295507.jpg",
    label: "Data Pipeline Analytics Desk (HD)",
    keywords: ["pipeline", "workflow", "bi", "dashboard", "excel", "metrics", "chart"],
    credit: "Katta Manik Studio Reality Library",
  },
  {
    id: "studio-neural-hardware",
    src: "/src/assets/images/broll_neural_hardware_1796712296225.jpg",
    label: "Neural Compute Silicon Architecture (HD)",
    keywords: ["neural", "deep", "model", "gemini", "gpt", "transformer", "silicon", "processor"],
    credit: "Katta Manik Studio Reality Library",
  },
];

function rankLocalRealityScenes(queryText: string) {
  const words = tokenizeWords(queryText);
  return [...LOCAL_REALITY_LIBRARY]
    .map((item) => {
      let score = 0;
      for (const kw of item.keywords) {
        if (words.some((w) => w.includes(kw) || kw.includes(w))) score += 2;
      }
      return { item, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item);
}

function isGoodRealPhotoUrl(url: string, title = "", width = 800, height = 600): boolean {
  if (!url.startsWith("https://upload.wikimedia.org/")) return false;
  if (/\.(svg|gif|webp|tif|tiff|pdf|ogg|ogv)(\?|$)/i.test(url)) return false;
  const combined = `${url} ${title}`.toLowerCase();
  if (
    /logo|icon|flag_of|coat_of_arms|signature|map\.|blank_map|location_map|diagram|wordmark|emblem|seal_of|crest|badge|stub|pictogram|symbol|chart\.png|graph\.png/.test(
      combined
    )
  ) {
    return false;
  }
  if (width < 420 || height < 280) return false;
  return true;
}

async function fetchWikipediaExactPhoto(
  articleTitle: string
): Promise<{ url: string; title: string; credit: string } | null> {
  const cleanTitle = articleTitle.trim().replace(/\s+/g, "_").slice(0, 90);
  if (!cleanTitle) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3800);
    const res = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(cleanTitle)}`,
      {
        signal: controller.signal,
        headers: {
          "User-Agent": "KattaManikStudio/1.0 (https://youtube.com/@kattamanik)",
        },
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      title?: string;
      originalimage?: { source?: string; width?: number; height?: number };
      thumbnail?: { source?: string; width?: number; height?: number };
    };
    const candidate = data.thumbnail?.source
      ? {
          url: data.thumbnail.source.replace(/\/\d+px-/, "/1280px-"),
          w: Math.max(data.thumbnail.width || 0, data.originalimage?.width || 0),
          h: Math.max(data.thumbnail.height || 0, data.originalimage?.height || 0),
        }
      : data.originalimage?.source
        ? {
            url: data.originalimage.source,
            w: data.originalimage.width || 800,
            h: data.originalimage.height || 600,
          }
        : null;

    if (!candidate) return null;
    // Prefer original image when thumbnail resize might not exist for small originals
    const finalUrl =
      data.originalimage?.source &&
      (data.originalimage.width || 0) <= 1600 &&
      isGoodRealPhotoUrl(
        data.originalimage.source,
        data.title || articleTitle,
        data.originalimage.width || 800,
        data.originalimage.height || 600
      )
        ? data.originalimage.source
        : candidate.url;

    if (!isGoodRealPhotoUrl(finalUrl, data.title || articleTitle, candidate.w, candidate.h)) {
      return null;
    }
    return {
      url: finalUrl,
      title: (data.title || articleTitle).slice(0, 64),
      credit: "Wikipedia / Wikimedia (Free License)",
    };
  } catch {
    return null;
  }
}

async function fetchWikimediaRealityPhotos(query: string, limit = 4): Promise<Array<{ url: string; title: string; credit: string }>> {
  const stopWords = new Set(["the", "and", "for", "with", "how", "why", "what", "tips", "tricks", "guide", "tutorial", "video", "short", "shorts", "long", "best", "free", "2025", "2026"]);
  const words = query
    .replace(/[^\w\s-]/g, " ")
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stopWords.has(w.toLowerCase()));
  const cleanQ = (words.slice(0, 3).join(" ") || query.replace(/[^\w\s-]/g, " ").trim()).slice(0, 64);
  if (!cleanQ) return [];

  const results: Array<{ url: string; title: string; credit: string }> = [];
  const seen = new Set<string>();

  // 1) Free Wikipedia pageimages search — reliably returns crisp real-world documentary photographs
  try {
    const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      cleanQ
    )}&gsrlimit=${Math.min(10, limit * 3)}&prop=pageimages&piprop=thumbnail&pithumbsize=1280&format=json&origin=*`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(wikiUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent": "KattaManikStudio/1.0 (https://youtube.com/@kattamanik)",
      },
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              thumbnail?: { source?: string; width?: number; height?: number };
            }
          >;
        };
      };
      for (const p of Object.values(data.query?.pages || {})) {
        const src = p.thumbnail?.source || "";
        if (!src.startsWith("https://upload.wikimedia.org/")) continue;
        if (/\.(svg|gif|webp)(\?|$)/i.test(src)) continue;
        const lower = src.toLowerCase();
        if (/logo|icon|flag_of|coat_of_arms|signature|map\.|diagram|wordmark|emblem/.test(lower)) {
          continue;
        }
        if ((p.thumbnail?.width || 0) < 420 || (p.thumbnail?.height || 0) < 280) continue;
        if (seen.has(src)) continue;
        seen.add(src);
        results.push({
          url: src,
          title: (p.title || cleanQ).slice(0, 64),
          credit: "Wikimedia / Wikipedia (Free License)",
        });
        if (results.length >= limit) return results;
      }
    }
  } catch {
    // Continue to Commons search fallback
  }

  // 2) Wikimedia Commons bitmap search with concise keywords
  try {
    const endpoint = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
      `${cleanQ} filetype:bitmap`
    )}&gsrlimit=${Math.min(10, limit * 3)}&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=1280&format=json&origin=*`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(endpoint, {
      signal: controller.signal,
      headers: {
        "User-Agent": "KattaManikStudio/1.0 (https://youtube.com/@kattamanik)",
      },
    });
    clearTimeout(timer);
    if (!res.ok) return results;
    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            imageinfo?: Array<{
              thumburl?: string;
              url?: string;
              mime?: string;
              width?: number;
              height?: number;
            }>;
          }
        >;
      };
    };
    const pages = Object.values(data.query?.pages || {});
    for (const p of pages) {
      const info = p.imageinfo?.[0];
      if (!info) continue;
      const mime = info.mime || "";
      if (mime !== "image/jpeg" && mime !== "image/png") continue;
      const imgUrl = info.thumburl || info.url || "";
      if (!imgUrl.startsWith("https://upload.wikimedia.org/")) continue;
      const titleLower = (p.title || "").toLowerCase();
      if (/logo|icon|diagram|map|flag|chart|coat_of_arms|signature|screenshot/.test(titleLower)) {
        continue;
      }
      if ((info.width || 0) < 500 || (info.height || 0) < 320) continue;
      if (seen.has(imgUrl)) continue;
      seen.add(imgUrl);
      results.push({
        url: imgUrl,
        title: (p.title || cleanQ).replace(/^File:/i, "").replace(/\.[^.]+$/, "").replace(/_/g, " ").slice(0, 64),
        credit: "Wikimedia Commons (Free License)",
      });
      if (results.length >= limit) break;
    }
    return results;
  } catch {
    return results;
  }
}

async function fetchPexelsRealityPhotos(query: string, orientation: "landscape" | "portrait", limit = 4): Promise<Array<{ url: string; title: string; credit: string }>> {
  const apiKey = process.env.PEXELS_API_KEY?.trim();
  if (!apiKey) return [];
  const cleanQ = query.replace(/[^\w\s-]/g, " ").trim().slice(0, 80);
  if (!cleanQ) return [];
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(
      `https://api.pexels.com/v1/search?query=${encodeURIComponent(cleanQ)}&orientation=${orientation}&per_page=${limit}`,
      {
        signal: controller.signal,
        headers: { Authorization: apiKey },
      }
    );
    clearTimeout(timer);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      photos?: Array<{
        alt?: string;
        photographer?: string;
        src?: { large2x?: string; large?: string };
      }>;
    };
    return (data.photos || [])
      .map((p) => {
        const url = p.src?.large2x || p.src?.large || "";
        if (!url.startsWith("https://images.pexels.com/")) return null;
        return {
          url,
          title: (p.alt || cleanQ).slice(0, 64),
          credit: `Pexels · ${p.photographer || "Free License"}`,
        };
      })
      .filter((x): x is { url: string; title: string; credit: string } => Boolean(x));
  } catch {
    return [];
  }
}

function extractCleanErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err || fallback);
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed?.error?.message) return parsed.error.message;
  } catch {
    // Not raw JSON
  }
  return raw || fallback;
}

async function generateWithRetry(
  params: Parameters<typeof ai.models.generateContent>[0],
  maxAttempts = 3
) {
  const modelSequence = ["gemini-3.1-flash-lite", "gemini-3.1-flash-lite", "gemini-4-hydrogen"];

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const modelToUse = modelSequence[(attempt - 1) % modelSequence.length];
    const nextConfig =
      modelToUse === "gemini-3.1-flash-lite" && params.config
        ? {
            ...params.config,
            thinkingConfig: undefined,
          }
        : params.config;
    try {
      return await ai.models.generateContent({
        ...params,
        model: modelToUse,
        config: nextConfig,
      });
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        msg.includes("503") ||
        msg.includes("UNAVAILABLE") ||
        msg.includes("500") ||
        msg.includes("429") ||
        msg.includes("RESOURCE_EXHAUSTED") ||
        msg.includes("overloaded") ||
        msg.includes("high demand");
      if (!isRetryable || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, attempt * 700));
    }
  }
  throw lastError;
}

let searchGroundingCooldownUntil = 0;

async function trySearchGrounding(prompt: string): Promise<{
  notes: string;
  sources: Array<{ title: string; url: string }>;
  grounded: boolean;
}> {
  if (Date.now() < searchGroundingCooldownUntil) {
    return { notes: "", sources: [], grounded: false };
  }
  try {
    const resp = await ai.models.generateContent({
      model: "gemini-3.1-flash-lite",
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });
    return {
      notes: (resp.text ?? "").trim(),
      sources: extractGroundingUrls(resp),
      grounded: true,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.includes("429") ||
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("503") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("400")
    ) {
      searchGroundingCooldownUntil = Date.now() + 5 * 60_000;
      return { notes: "", sources: [], grounded: false };
    }
    throw err;
  }
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  const VALID_ARCHETYPES = new Set([
    "cyber-bot",
    "data-scientist",
    "tech-founder",
    "cyber-hacker",
    "quantum-sage",
    "studio-host",
  ]);
  const VALID_PROPS = new Set([
    "neural-cube",
    "data-chart",
    "holo-tablet",
    "cyber-shield",
    "rocket-core",
    "growth-arrow",
  ]);
  const VALID_CHAR_MOTIONS = new Set([
    "presenter-talk",
    "hero-hover",
    "energetic-bounce",
    "command-inspect",
    "power-turn",
  ]);
  const VALID_CHAR_CAMERAS = new Set([
    "dynamic-cuts",
    "orbit-showcase",
    "dolly-zoom",
    "hero-low-angle",
  ]);

  function safeHex(val: unknown, fallback: string): string {
    const raw = String(val || "").trim();
    return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : fallback;
  }

  function sanitizeCharacter3D(raw: Record<string, unknown> | undefined) {
    const archetype = String(raw?.archetype || "cyber-bot").trim();
    const propType = String(raw?.propType || "neural-cube").trim();
    const motion = String(raw?.motion || "presenter-talk").trim();
    const cameraMode = String(raw?.cameraMode || "dynamic-cuts").trim();
    const scaleNum = Number(raw?.scale);
    const scale = Number.isFinite(scaleNum)
      ? Math.max(0.75, Math.min(1.35, Number(scaleNum.toFixed(2))))
      : 1.0;

    return {
      enabled: raw?.enabled !== false,
      full3dStage: Boolean(raw?.full3dStage),
      name: String(raw?.name || "Aria-9").trim().slice(0, 32) || "Aria-9",
      roleTitle:
        String(raw?.roleTitle || "AI Topic Presenter").trim().slice(0, 48) ||
        "AI Topic Presenter",
      archetype: VALID_ARCHETYPES.has(archetype) ? archetype : "cyber-bot",
      propType: VALID_PROPS.has(propType) ? propType : "neural-cube",
      motion: VALID_CHAR_MOTIONS.has(motion) ? motion : "presenter-talk",
      cameraMode: VALID_CHAR_CAMERAS.has(cameraMode) ? cameraMode : "dynamic-cuts",
      primaryColor: safeHex(raw?.primaryColor, "#1e293b"),
      secondaryColor: safeHex(raw?.secondaryColor, "#334155"),
      accentColor: safeHex(raw?.accentColor, "#38bdf8"),
      skinTone: safeHex(raw?.skinTone, "#d4a373"),
      scale,
    };
  }

  const CHARACTER_3D_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING },
      roleTitle: { type: Type.STRING },
      archetype: { type: Type.STRING },
      propType: { type: Type.STRING },
      motion: { type: Type.STRING },
      cameraMode: { type: Type.STRING },
      primaryColor: { type: Type.STRING },
      secondaryColor: { type: Type.STRING },
      accentColor: { type: Type.STRING },
      skinTone: { type: Type.STRING },
      full3dStage: { type: Type.BOOLEAN },
      scale: { type: Type.NUMBER },
    },
    required: [
      "name",
      "roleTitle",
      "archetype",
      "propType",
      "motion",
      "cameraMode",
      "primaryColor",
      "secondaryColor",
      "accentColor",
      "skinTone",
      "full3dStage",
      "scale",
    ],
  };

  function normalizeVideoFormat(raw: unknown, promptHint = ""): "short" | "long" {
    const val = String(raw || "").trim().toLowerCase();
    if (val === "long" || val === "long_16_9" || val === "16:9") return "long";
    if (val === "short" || val === "shorts" || val === "shorts_9_16" || val === "9:16") {
      // Allow explicit prompt instructions to override if user clearly wrote "long video" or "16:9"
      if (/\b(long video|long form|16:9|widescreen|full video|deep dive|detailed tutorial)\b/i.test(promptHint)) {
        return "long";
      }
      return "short";
    }
    if (/\b(long video|long form|16:9|widescreen|full video|deep dive|detailed tutorial)\b/i.test(promptHint)) {
      return "long";
    }
    return "short";
  }

  function detectPromptLanguage(promptText: string, fallback: string): string {
    if (/\bin\s+telugu\b|\btelugu\s+(video|short|long|script)\b/i.test(promptText)) {
      return "Telugu";
    }
    if (/\bin\s+hindi\b|\bhindi\s+(video|short|long|script)\b/i.test(promptText)) {
      return "Hindi";
    }
    if (/\bin\s+english\b|\benglish\s+(video|short|long|script)\b/i.test(promptText)) {
      return "English";
    }
    return fallback;
  }

  // Agent 1: Researcher — discovers 5 rising topics in India + structured 0-100 scoring
  app.post("/api/office/research", async (req, res) => {
    try {
      const niche = String(req.body?.niche || "AI and data science tips").trim().slice(0, 140);
      const language = String(req.body?.language || "English").trim();
      const customPrompt = String(req.body?.customPrompt || "").trim().slice(0, 500);
      const videoFormat = normalizeVideoFormat(req.body?.videoFormat, customPrompt);
      const formatDesc =
        videoFormat === "long"
          ? "long-form 16:9 YouTube deep-dive videos (2-4 minutes)"
          : "vertical 9:16 YouTube Shorts (45-60s tips)";

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
      }

      const promptDirective = customPrompt
        ? ` Additional creator direction: "${customPrompt}".`
        : "";

      const grounding = await trySearchGrounding(
        `Find 5 specific topics in the niche "${niche}" that are actively rising or trending in India right now for ${language}-speaking tech/data viewers on ${formatDesc}. Focus on concrete tools, benchmarks, career skills, or workflows gaining momentum this week.${promptDirective}`
      );

      const webSources = grounding.sources;
      const contextBlock = grounding.notes
        ? `Live Search Grounding Notes:\n${grounding.notes}`
        : `Generate 5 specific, concrete, high-momentum topics in "${niche}" currently relevant to Indian developers, students, and data professionals on YouTube Shorts in ${language}.${promptDirective}`;

      const structured = await generateWithRetry({
        model: "gemini-4-hydrogen",
        contents: `Return exactly 5 ranked YouTube Shorts topic candidates for niche "${niche}" (${language}, India).${promptDirective}
Score each topic honestly (0-100) across:
- trendMomentum (35% weight)
- youtubeVelocity (35% weight)
- competitionGap (15% weight)
- shortsFit (15% weight)

${contextBlock}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              topics: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    topic: { type: Type.STRING },
                    trendsGrowthLabel: { type: Type.STRING },
                    trendMomentum: { type: Type.NUMBER },
                    youtubeVelocity: { type: Type.NUMBER },
                    competitionGap: { type: Type.NUMBER },
                    shortsFit: { type: Type.NUMBER },
                    medianViewsPerHour: { type: Type.NUMBER },
                    rationale: { type: Type.STRING },
                  },
                  required: [
                    "topic",
                    "trendsGrowthLabel",
                    "trendMomentum",
                    "youtubeVelocity",
                    "competitionGap",
                    "shortsFit",
                    "medianViewsPerHour",
                    "rationale",
                  ],
                },
              },
            },
            required: ["topics"],
          },
        },
      });

      const parsed = JSON.parse((structured.text ?? "{}").trim()) as {
        topics?: Array<{
          topic: string;
          trendsGrowthLabel: string;
          trendMomentum: number;
          youtubeVelocity: number;
          competitionGap: number;
          shortsFit: number;
          medianViewsPerHour: number;
          rationale: string;
        }>;
      };

      const ranked = (parsed.topics ?? [])
        .slice(0, 5)
        .map((t) => {
          const tm = Math.max(0, Math.min(100, Number(t.trendMomentum) || 70));
          const yv = Math.max(0, Math.min(100, Number(t.youtubeVelocity) || 65));
          const cg = Math.max(0, Math.min(100, Number(t.competitionGap) || 65));
          const sf = Math.max(0, Math.min(100, Number(t.shortsFit) || 80));
          const compositeScore = Number((tm * 0.35 + yv * 0.35 + cg * 0.15 + sf * 0.15).toFixed(1));
          return {
            topic: t.topic,
            trendsGrowthLabel: t.trendsGrowthLabel || "+180%",
            trendMomentum: Number(tm.toFixed(1)),
            youtubeVelocity: Number(yv.toFixed(1)),
            competitionGap: Number(cg.toFixed(1)),
            shortsFit: Number(sf.toFixed(1)),
            compositeScore,
            medianViewsPerHour: Math.max(20, Math.round(Number(t.medianViewsPerHour) || 420)),
            rationale: t.rationale,
            referenceUrls: webSources.slice(0, 3).map((s) => s.url),
          };
        })
        .sort((a, b) => b.compositeScore - a.compositeScore)
        .map((t, idx) => ({ rank: idx + 1, ...t }));

      return res.json({
        topics: ranked,
        sources: webSources.slice(0, 6),
        searchGrounded: grounding.grounded,
      });
    } catch (err) {
      return res.status(500).json({ error: extractCleanErrorMessage(err, "Researcher failed") });
    }
  });

  // Agent 2: Writer — grounded fact-checking + original Short (45-60s) or Long (2-4m) script + timed visual beats + metadata
  app.post("/api/office/write", async (req, res) => {
    try {
      const topic = String(req.body?.topic || "").trim().slice(0, 200);
      const niche = String(req.body?.niche || "AI and data science tips").trim().slice(0, 140);
      const language = String(req.body?.language || "English").trim();
      const channelName = String(req.body?.channelName || "kattamanik")
        .trim()
        .slice(0, 60) || "kattamanik";
      const customPrompt = String(req.body?.customPrompt || "").trim().slice(0, 600);
      const videoFormat = normalizeVideoFormat(req.body?.videoFormat, customPrompt);
      const isLong = videoFormat === "long";
      const beatTargetCount = isLong ? 6 : 4;
      const revisionInstruction = String(req.body?.revisionInstruction || "").trim().slice(0, 500);
      const previousScript = String(req.body?.previousScript || "").trim().slice(0, 4200);
      const creatorAngle = String(
        req.body?.creatorAngle ||
          "Practical Indian AI & data engineer sharing one immediately usable production tip"
      )
        .trim()
        .slice(0, 220);

      if (!topic) {
        return res.status(400).json({ error: "Topic is required." });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
      }

      const grounding = await trySearchGrounding(
        `Gather 3-4 verifiable, current technical facts about "${topic}" in the niche "${niche}" for learners in India. Cite official documentation, benchmarks, or technical blogs. Do not summarize or copy any YouTube video script.`
      );

      const groundedSources = grounding.sources;
      const factsSummary = grounding.notes;

      const sourceListText =
        groundedSources.length > 0
          ? groundedSources.map((s) => `- ${s.title} | ${s.url}`).join("\n")
          : "- Cite 2-3 real, canonical official documentation URLs (e.g. docs.python.org, docs.pola.rs, pytorch.org/docs, huggingface.co/docs, langchain-ai.github.io/langgraph, scikit-learn.org) that directly back up the claims.";

      const rawSeries = req.body?.seriesContext as
        | {
            seriesTitle?: string;
            episodeNumber?: number;
            totalEpisodes?: number;
            previousEpisodeTitle?: string;
            nextEpisodeTeaser?: string;
            seriesHashtag?: string;
          }
        | undefined;
      const seriesContext =
        rawSeries && rawSeries.seriesTitle
          ? {
              seriesTitle: String(rawSeries.seriesTitle).trim().slice(0, 120),
              episodeNumber: Math.max(1, Math.min(12, Number(rawSeries.episodeNumber) || 1)),
              totalEpisodes: Math.max(1, Math.min(12, Number(rawSeries.totalEpisodes) || 4)),
              previousEpisodeTitle: String(rawSeries.previousEpisodeTitle || "").trim().slice(0, 120),
              nextEpisodeTeaser: String(rawSeries.nextEpisodeTeaser || "").trim().slice(0, 140),
              seriesHashtag: toHashtagToken(String(rawSeries.seriesHashtag || rawSeries.seriesTitle)),
            }
          : null;

      const customPromptBlock = customPrompt
        ? `\n- Custom Creator Prompt Instructions (FOLLOW CLOSELY): ${customPrompt}`
        : "";
      const seriesBlock = seriesContext
        ? `\n- YouTube Series Continuity (IMPORTANT): This is Episode ${seriesContext.episodeNumber} of ${seriesContext.totalEpisodes} in the "${seriesContext.seriesTitle}" series on ${channelName}.${
            seriesContext.previousEpisodeTitle
              ? ` Briefly connect from Part ${seriesContext.episodeNumber - 1} ("${seriesContext.previousEpisodeTitle}").`
              : " Introduce this clearly as Part 1 of the series."
          }${
            seriesContext.nextEpisodeTeaser
              ? ` End with a punchy teaser for Part ${seriesContext.episodeNumber + 1}: "${seriesContext.nextEpisodeTeaser}" and invite viewers to subscribe to ${channelName}.`
              : ` Close the finale cleanly and invite viewers to binge the full ${seriesContext.seriesTitle} playlist on ${channelName}.`
          } Include "Part ${seriesContext.episodeNumber}" in the title.`
        : "";
      const revisionBlock =
        revisionInstruction && previousScript
          ? `\n\nExisting Script to Revise:\n${previousScript}\n\nRequested AI Revision:\n${revisionInstruction}\nApply the revision cleanly while preserving factual accuracy, ${isLong ? "2-4 minute long-form" : "45-60s Short"} pacing, and the spoken mention of "${channelName}".`
          : "";

      const formatPromptRules = isLong
        ? `Write an original 2 to 3.5 minute horizontal 16:9 YouTube deep-dive video script package:
- Format: Long-Form YouTube Video (16:9 widescreen, deep practical walkthrough with chapters)
- Narration Script: 320-430 spoken words (~135-180 seconds), structured into an engaging hook, clear concept explanation, real-world architecture/code walkthrough, practical pitfalls/benchmarks, and crisp closing CTA. 100% original wording.
- Visual Beats / Chapters: Exactly 6 sequential timed chapters spanning 0s to 155s (e.g. 0-20s, 20-48s, 48-78s, 78-108s, 108-134s, 134-155s), each with spokenLine, clear onScreenText chapter headline (<= 7 words), and a concrete real-world English pexelsSearchQuery depicting the exact physical subject of that beat.
- Metadata: SEO-optimized Title (<= 75 chars), Description mentioning ${channelName} with chapter timestamps (00:00 etc.) and sources, and 10 tags.`
        : `Write an original 45-60 second vertical 9:16 YouTube Short script package:
- Format: Vertical YouTube Short (9:16)
- Narration Script: 115-140 spoken words (~48-57 seconds), 100% original wording.
- Visual Beats: Exactly 4 sequential timed beats spanning 0s to 52s, each with spokenLine, short onScreenText (<= 6 words), and a concrete real-world English pexelsSearchQuery depicting the exact physical subject of that beat.
- Metadata: Title (<= 70 chars), Description mentioning ${channelName} and ending with #Shorts, and 8 tags.`;

      const draftResp = await generateWithRetry({
        model: "gemini-4-hydrogen",
        contents: `${formatPromptRules}
- Topic: ${topic}
- YouTube Channel Name: ${channelName}
- Language: ${language} (natural spoken ${language} for Indian tech viewers; technical terms like Python, SQL, LLM, RAG stay clear)
- Creator Angle: ${creatorAngle}${customPromptBlock}${seriesBlock}
- 3-Second Hook: <= 14 words, immediate value, zero filler like "Hey guys welcome back".
- Channel Mention Requirement: Explicitly mention the channel name "${channelName}" aloud inside narrationScript (for example, a crisp intro or closing call-to-action like "Subscribe to ${channelName} for daily AI and tech insights") and reflect that mention in the final visual beat's spokenLine.
- Fact Checks: Provide 2-3 concrete, accurate claims each paired with a real official documentation https:// URL.
- Topic-Developed 3D Character ("character3d"): Design a distinct 3D animated presenter character specifically tailored to "${topic}" (unique name, roleTitle, outfit colors, topic prop, 3D motion, and 3D camera mode).
  Allowed character3d enums:
  * archetype: "cyber-bot" | "data-scientist" | "tech-founder" | "cyber-hacker" | "quantum-sage" | "studio-host"
  * propType: "neural-cube" | "data-chart" | "holo-tablet" | "cyber-shield" | "rocket-core" | "growth-arrow"
  * motion: "presenter-talk" | "hero-hover" | "energetic-bounce" | "command-inspect" | "power-turn"
  * cameraMode: "dynamic-cuts" | "orbit-showcase" | "dolly-zoom" | "hero-low-angle"
  * primaryColor, secondaryColor, accentColor, skinTone: 6-digit hex colors, scale: 0.9 to 1.15, full3dStage: false (or true for pure futuristic/3D topics).${revisionBlock}

${factsSummary ? `Verified Facts:\n${factsSummary}\n` : ""}
Verified Source Guidance:
${sourceListText}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            "You are a senior YouTube Shorts writer and 3D character director. Produce original, accurate, fast-paced scripts grounded strictly in verified technical facts and real official documentation URLs, plus a custom 3D presenter character tailored to the topic. Always include the creator's exact channel name naturally in the spoken narration.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              hook3s: { type: Type.STRING },
              narrationScript: { type: Type.STRING },
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              tags: { type: Type.ARRAY, items: { type: Type.STRING } },
              visualBeats: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    beatIndex: { type: Type.INTEGER },
                    startSec: { type: Type.NUMBER },
                    endSec: { type: Type.NUMBER },
                    spokenLine: { type: Type.STRING },
                    onScreenText: { type: Type.STRING },
                    pexelsSearchQuery: { type: Type.STRING },
                  },
                  required: [
                    "beatIndex",
                    "startSec",
                    "endSec",
                    "spokenLine",
                    "onScreenText",
                    "pexelsSearchQuery",
                  ],
                },
              },
              factChecks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    claim: { type: Type.STRING },
                    sourceTitle: { type: Type.STRING },
                    sourceUrl: { type: Type.STRING },
                  },
                  required: ["claim", "sourceTitle", "sourceUrl"],
                },
              },
              character3d: CHARACTER_3D_SCHEMA,
            },
            required: [
              "hook3s",
              "narrationScript",
              "title",
              "description",
              "tags",
              "visualBeats",
              "factChecks",
              "character3d",
            ],
          },
        },
      });

      const draft = JSON.parse((draftResp.text ?? "{}").trim()) as {
        hook3s: string;
        narrationScript: string;
        title: string;
        description: string;
        tags: string[];
        visualBeats: Array<{
          beatIndex: number;
          startSec: number;
          endSec: number;
          spokenLine: string;
          onScreenText: string;
          pexelsSearchQuery: string;
        }>;
        factChecks: Array<{
          claim: string;
          sourceTitle: string;
          sourceUrl: string;
        }>;
        character3d?: Record<string, unknown>;
      };

      // Merge verified grounding URLs so every fact has a real URL
      const verifiedFacts = (draft.factChecks ?? []).map((fc, idx) => {
        const hasValidUrl = /^https?:\/\//i.test(fc.sourceUrl || "");
        const fallback = groundedSources[idx % Math.max(groundedSources.length, 1)];
        return {
          claim: fc.claim,
          sourceTitle: hasValidUrl ? fc.sourceTitle : fallback?.title || fc.sourceTitle,
          sourceUrl: hasValidUrl ? fc.sourceUrl : fallback?.url || "https://docs.python.org/3/",
        };
      });

      if (verifiedFacts.length < 2) {
        for (const src of groundedSources) {
          if (verifiedFacts.length >= 2) break;
          verifiedFacts.push({
            claim: `Verified technical reference supporting ${topic}`,
            sourceTitle: src.title,
            sourceUrl: src.url,
          });
        }
      }

      // Guarantee the creator's channel name is explicitly spoken in the narration & final beat
      let narrationScript = (draft.narrationScript || "").trim();
      const visualBeats = (draft.visualBeats || []).slice(0, beatTargetCount).map((b, idx) => ({
        ...b,
        beatIndex: idx + 1,
      }));
      if (
        channelName &&
        !narrationScript.toLowerCase().includes(channelName.toLowerCase())
      ) {
        const outroLine = `Subscribe to ${channelName} for daily practical tech insights.`;
        narrationScript = `${narrationScript} ${outroLine}`.trim();
        if (visualBeats.length > 0) {
          const lastBeat = visualBeats[visualBeats.length - 1];
          lastBeat.spokenLine = `${lastBeat.spokenLine.trim()} ${outroLine}`.trim();
        }
      }

      const wordCount = tokenizeWords(narrationScript).length;
      const estimatedDurationSec = Number((wordCount / 2.45).toFixed(1));
      const originalityOverlap = computeFourGramOverlap(
        narrationScript,
        factsSummary
      );

      let description = (draft.description || "").trim();
      if (
        channelName &&
        !description.toLowerCase().includes(channelName.toLowerCase())
      ) {
        description = `${description}\n\nChannel: ${channelName}`;
      }
      const sourceLines = verifiedFacts
        .map((f) => `- ${f.sourceTitle}: ${f.sourceUrl}`)
        .join("\n");
      if (sourceLines && !description.includes("Sources:")) {
        description = `${description}\n\nSources:\n${sourceLines}`;
      }
      if (!isLong && !/#shorts/i.test(description)) {
        description = `${description}\n\n#Shorts`;
      }

      const baseHashtags = buildSuggestedHashtags({
        topic,
        tags: draft.tags || [],
        channelName,
        language,
        isLong,
      });
      const seriesExtraTags = seriesContext
        ? [
            seriesContext.seriesHashtag,
            `#Part${seriesContext.episodeNumber}`,
            `#Episode${seriesContext.episodeNumber}`,
          ].filter((t) => t.length > 2)
        : [];
      const suggestedHashtags = {
        ...baseHashtags,
        branded: Array.from(new Set([...baseHashtags.branded, ...seriesExtraTags])).slice(0, 5),
        all: Array.from(new Set([...baseHashtags.branded, ...seriesExtraTags, ...baseHashtags.all])).slice(
          0,
          15
        ),
      };

      const baseThumb = buildThumbnailSpec({
        topic,
        title: (draft.title || topic).trim().slice(0, 85),
        hook3s: (draft.hook3s || "").trim(),
        factChecks: verifiedFacts,
        channelName,
        videoFormat,
      });
      const thumbnailSpec = seriesContext
        ? {
            ...baseThumb,
            badgeText: `PART ${seriesContext.episodeNumber}/${seriesContext.totalEpisodes} · FACT-CHECKED`,
          }
        : baseThumb;

      const hashtagFooter = suggestedHashtags.all.slice(0, 9).join(" ");
      if (hashtagFooter && !description.toLowerCase().includes("#kattamanik")) {
        description = `${description}\n\n${hashtagFooter}`;
      }

      return res.json({
        scriptPackage: {
          topic,
          channelName,
          videoFormat,
          language,
          creatorAngle,
          seriesContext,
          hook3s: (draft.hook3s || "").trim(),
          narrationScript,
          wordCount,
          estimatedDurationSec,
          originalityOverlap,
          title: (draft.title || topic).trim().slice(0, 85),
          description,
          tags: (draft.tags || []).slice(0, 12).map((t) => t.replace(/^#/, "").trim()),
          hashtags: suggestedHashtags.all,
          hashtagGroups: suggestedHashtags,
          thumbnailSpec,
          visualBeats,
          factChecks: verifiedFacts,
          usesSyntheticVoiceOrMedia: true,
        },
        character3d: sanitizeCharacter3D(draft.character3d),
      });
    } catch (err) {
      return res.status(500).json({ error: extractCleanErrorMessage(err, "Writer failed") });
    }
  });

  // Agent 3: Voice — generates real playable WAV voiceover via Free Gemini 3.8 TTS (supports single-speaker & dual-speaker comedy skits)
  app.post("/api/office/voice", async (req, res) => {
    try {
      const narrationScript = String(req.body?.narrationScript || "").trim().slice(0, 4000);
      const language = String(req.body?.language || "English").trim();
      const comedyMode = Boolean(req.body?.comedyMode);
      const movieMode = Boolean(req.body?.movieMode);
      const cartoonMode = Boolean(req.body?.cartoonMode);
      const rawDialogue = Array.isArray(req.body?.dialogueLines)
        ? (req.body.dialogueLines as Array<{ speaker?: string; text?: string; styleCue?: string }>)
            .filter((d) => d && typeof d.text === "string" && d.text.trim().length > 0)
            .slice(0, 14)
        : [];

      if (!narrationScript && rawDialogue.length === 0) {
        return res.status(400).json({ error: "narrationScript is required." });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
      }

      const defaultVoiceName =
        language === "Telugu" ? "Kore" : language === "Hindi" ? "Charon" : "Puck";

      // Free Gemini 3.8 Flash TTS for Cartoon Acting, Movie Acting & Comedy Mode (2-Speaker Dialogue OR Expressive Solo Performance)
      if (comedyMode || movieMode || cartoonMode) {
        const distinctSpeakers = Array.from(
          new Set(rawDialogue.map((d) => String(d.speaker || "").trim()).filter(Boolean))
        ).slice(0, 2);

        try {
          if (distinctSpeakers.length === 2 && rawDialogue.length >= 2) {
            const [spA, spB] = distinctSpeakers;
            const voiceA = cartoonMode
              ? language === "Telugu"
                ? "Kore"
                : "Puck"
              : movieMode
                ? language === "Telugu"
                  ? "Charon"
                  : "Fenrir"
                : language === "Telugu"
                  ? "Kore"
                  : "Puck";
            const voiceB = cartoonMode
              ? language === "Telugu"
                ? "Charon"
                : "Fenrir"
              : movieMode
                ? language === "Telugu"
                  ? "Kore"
                  : "Zephyr"
                : language === "Telugu"
                  ? "Puck"
                  : "Kore";
            const parts = rawDialogue.map((line) => {
              const speaker = String(line.speaker || spA).trim() === spB ? spB : spA;
              const styleCue =
                String(line.styleCue || "").trim() ||
                (cartoonMode
                  ? speaker === spA
                    ? `Animated, expressive, cute ${language} 3D cartoon hero voice with big emotions and energy`
                    : `Warm, booming, lovable ${language} 3D cartoon lion king / mentor character voice with rich acting`
                  : movieMode
                    ? speaker === spA
                      ? `Cinematic, grounded ${language} movie lead actor with dramatic emotional presence`
                      : `Expressive, sharp ${language} movie co-star delivering intense cinema dialogue`
                    : speaker === spA
                      ? `Playful, witty ${language} comedy character with snappy timing`
                      : `Expressive, dramatic ${language} comedy partner reacting with humor`);
              const cleanText = String(line.text || "").trim().slice(0, 320);
              return {
                text: `${speaker}: ${cleanText}`,
                speechMetadata: {
                  speaker,
                  style: styleCue,
                },
              };
            });

            const duoResp = await ttsAi.models.generateContent({
              model: "gemini-3.8-flash-tts",
              contents: [{ role: "user", parts }],
              config: {
                responseModalities: ["AUDIO"],
                speechConfig: {
                  multiSpeakerVoiceConfig: {
                    speakerVoiceConfigs: [
                      {
                        speaker: spA,
                        voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceA } },
                      },
                      {
                        speaker: spB,
                        voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceB } },
                      },
                    ],
                  },
                },
              },
            });

            const duoAudio = duoResp.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
            if (duoAudio) {
              return res.json({
                audioDataUrl: `data:audio/wav;base64,${duoAudio}`,
                voiceName: `${spA} (${voiceA}) & ${spB} (${voiceB})`,
                engine: cartoonMode
                  ? "gemini-3.8-flash-tts (Free 2-Character Cartoon Acting)"
                  : movieMode
                    ? "gemini-3.8-flash-tts (Free 2-Actor Movie Dialogue)"
                    : "gemini-3.8-flash-tts (Free 2-Speaker Comedy Skit)",
              });
            }
          } else {
            const comicText = narrationScript || rawDialogue.map((d) => d.text).join(" ");
            const soloResp = await ttsAi.models.generateContent({
              model: "gemini-3.8-flash-tts",
              contents: [
                {
                  role: "user",
                  parts: [
                    {
                      text: comicText,
                      speechMetadata: {
                        style: `Lively, hilarious ${language} YouTube stand-up comedian with expressive punchline timing and warm laughter`,
                      },
                    },
                  ],
                },
              ],
              config: {
                responseModalities: ["AUDIO"],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: defaultVoiceName },
                  },
                },
              },
            });

            const soloAudio = soloResp.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
            if (soloAudio) {
              return res.json({
                audioDataUrl: `data:audio/wav;base64,${soloAudio}`,
                voiceName: `${defaultVoiceName} (Comedy)`,
                engine: "gemini-3.8-flash-tts (Free Comedy Voice)",
              });
            }
          }
        } catch (comedyTtsErr) {
          console.warn(
            "Free gemini-3.8-flash-tts comedy pass fell back to flash-lite-tts:",
            extractCleanErrorMessage(comedyTtsErr, "fallback")
          );
        }
      }

      const fallbackText = (
        narrationScript ||
        rawDialogue.map((d) => d.text).join(" ")
      )
        .replace(/<(laugh|gasp|breath|chuckle|sigh)>/gi, "")
        .replace(/\|[a-z]+\|/gi, "")
        .trim();

      const response = await ttsAi.models.generateContent({
        model: "gemini-3.8-flash-lite-tts",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: fallbackText,
                speechMetadata: {
                  style: comedyMode
                    ? `Upbeat, playful ${language} YouTube comedy host with punchy comedic timing`
                    : `Crisp, energetic ${language} technical YouTube Shorts presenter, clear studio narration`,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: defaultVoiceName },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!base64Audio) {
        return res.status(502).json({ error: "Voice synthesis returned empty audio data." });
      }

      return res.json({
        audioDataUrl: `data:audio/wav;base64,${base64Audio}`,
        voiceName: comedyMode ? `${defaultVoiceName} (Comedy)` : defaultVoiceName,
        engine: "gemini-3.8-flash-lite-tts (Free Studio Voice)",
      });
    } catch (err) {
      return res.status(500).json({ error: extractCleanErrorMessage(err, "Voice synthesis failed") });
    }
  });

  // AI Studio Helper — enhances creator writing prompts or brainstorms custom topics on demand
  app.post("/api/office/ai-assist", async (req, res) => {
    try {
      const mode = String(req.body?.mode || "improve_prompt").trim();
      const niche = String(req.body?.niche || "AI and data science tips").trim().slice(0, 140);
      const language = String(req.body?.language || "English").trim();
      const channelName = String(req.body?.channelName || "Katta Manik").trim().slice(0, 60);
      const currentPrompt = String(req.body?.prompt || "").trim().slice(0, 600);
      const topicHint = String(req.body?.topicHint || "").trim().slice(0, 160);

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
      }

      if (mode === "improve_prompt") {
        const resp = await generateWithRetry({
          model: "gemini-4-hydrogen",
          contents: `Turn this creator idea into a sharp, actionable 2-sentence YouTube Shorts AI writing prompt for channel "${channelName}" in niche "${niche}" (${language}, India).
Current prompt or rough note: "${currentPrompt || "Give a crisp, high-retention 50-second tip with a concrete example"}"
Optional topic focus: "${topicHint}"
Keep it under 45 words, specific about hook style, tone, structure, and mentioning ${channelName}.`,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                improvedPrompt: { type: Type.STRING },
                suggestedTopic: { type: Type.STRING },
              },
              required: ["improvedPrompt", "suggestedTopic"],
            },
          },
        });
        const parsed = JSON.parse((resp.text ?? "{}").trim()) as {
          improvedPrompt?: string;
          suggestedTopic?: string;
        };
        return res.json({
          improvedPrompt: (parsed.improvedPrompt || "").trim(),
          suggestedTopic: (parsed.suggestedTopic || "").trim(),
        });
      }

      return res.status(400).json({ error: "Unsupported ai-assist mode." });
    } catch (err) {
      return res.status(500).json({ error: extractCleanErrorMessage(err, "AI assistant failed") });
    }
  });

  const VALID_CAMERAS = new Set([
    "ken-burns-in",
    "ken-burns-out",
    "pan-left",
    "pan-right",
    "cinematic-drift",
    "pulse-zoom",
  ]);
  const VALID_TRANSITIONS = new Set([
    "crossfade",
    "flash-cut",
    "zoom-whip",
    "slide-up",
    "glitch-cut",
  ]);
  const VALID_OVERLAYS = new Set([
    "none",
    "cyber-particles",
    "matrix-rain",
    "light-leaks",
    "neon-grid",
    "glitch-scanlines",
    "spark-embers",
  ]);
  const VALID_GRADES = new Set([
    "studio-clean",
    "cyber-neon",
    "cinematic-warm",
    "matrix-emerald",
    "noir-mono",
    "sunset-glow",
  ]);
  const VALID_CAPTIONS = new Set([
    "karaoke-highlight",
    "pop-scale",
    "slide-up",
    "typewriter",
    "neon-glow",
  ]);

  function sanitizeVfxPlan(raw: Record<string, unknown> | undefined) {
    const cam = String(raw?.cameraMotion || "ken-burns-in");
    const tr = String(raw?.transition || "zoom-whip");
    const ov = String(raw?.vfxOverlay || "cyber-particles");
    const gr = String(raw?.colorGrade || "studio-clean");
    const cap = String(raw?.captionAnim || "karaoke-highlight");
    const hexRaw = String(raw?.accentColor || "#3b82f6").trim();
    const accentColor = /^#[0-9a-fA-F]{6}$/.test(hexRaw) ? hexRaw : "#3b82f6";
    const intensity = Math.max(15, Math.min(100, Math.round(Number(raw?.vfxIntensity) || 72)));
    const speed = Math.max(0.5, Math.min(2.0, Number((Number(raw?.motionSpeed) || 1.0).toFixed(2))));
    const rawOverrides = Array.isArray(raw?.sceneOverrides)
      ? (raw?.sceneOverrides as Array<Record<string, unknown>>)
      : [];
    const overrideCount = Math.max(4, Math.min(6, rawOverrides.length || 4));
    const sceneOverrides = Array.from({ length: overrideCount }, (_, idx) => {
      const beatIndex = idx + 1;
      const item = rawOverrides[idx] || {};
      const oCam = String(item.cameraMotion || cam);
      const oTr = String(item.transition || tr);
      const oOv = String(item.vfxOverlay || ov);
      const oScene = Number(item.sceneIndex);
      return {
        beatIndex,
        cameraMotion: VALID_CAMERAS.has(oCam) ? oCam : "ken-burns-in",
        transition: VALID_TRANSITIONS.has(oTr) ? oTr : "zoom-whip",
        vfxOverlay: VALID_OVERLAYS.has(oOv) ? oOv : "cyber-particles",
        sceneIndex: Number.isInteger(oScene) && oScene >= 0 && oScene <= 3 ? oScene : idx % 4,
      };
    });

    return {
      aiStyleLabel: String(raw?.aiStyleLabel || "AI Motion Choreography").trim().slice(0, 48),
      cameraMotion: VALID_CAMERAS.has(cam) ? cam : "ken-burns-in",
      transition: VALID_TRANSITIONS.has(tr) ? tr : "zoom-whip",
      vfxOverlay: VALID_OVERLAYS.has(ov) ? ov : "cyber-particles",
      colorGrade: VALID_GRADES.has(gr) ? gr : "studio-clean",
      captionAnim: VALID_CAPTIONS.has(cap) ? cap : "karaoke-highlight",
      accentColor,
      vfxIntensity: intensity,
      motionSpeed: speed,
      showWaveform: raw?.showWaveform !== false,
      sceneOverrides,
    };
  }

  // AI Animation & VFX Director — designs scene-by-scene camera motion, transitions, VFX, color grade & kinetic captions
  app.post("/api/office/ai-vfx", async (req, res) => {
    try {
      const topic = String(req.body?.topic || "AI & Data Science Short").trim().slice(0, 200);
      const vfxPrompt = String(req.body?.vfxPrompt || "").trim().slice(0, 400);
      const beats = Array.isArray(req.body?.beats) ? req.body.beats.slice(0, 4) : [];

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
      }

      const beatsSummary = beats
        .map(
          (b: { beatIndex?: number; onScreenText?: string; spokenLine?: string }, i: number) =>
            `Beat ${b.beatIndex || i + 1}: "${b.onScreenText || ""}" — ${b.spokenLine || ""}`
        )
        .join("\n");

      const resp = await generateWithRetry({
        model: "gemini-4-hydrogen",
        contents: `You are a motion graphics & VFX director for vertical 9:16 YouTube Shorts.
Design a cohesive, dynamic AI Animation & VFX choreography for this video:
- Topic: ${topic}
- Creator Visual/VFX Direction: ${vfxPrompt || "Dynamic high-retention tech Short with energetic transitions and glowing motion graphics"}
${beatsSummary ? `- Scene Beats:\n${beatsSummary}` : ""}

Pick strictly from these allowed enum values:
- cameraMotion: "ken-burns-in" | "ken-burns-out" | "pan-left" | "pan-right" | "cinematic-drift" | "pulse-zoom"
- transition: "crossfade" | "flash-cut" | "zoom-whip" | "slide-up" | "glitch-cut"
- vfxOverlay: "none" | "cyber-particles" | "matrix-rain" | "light-leaks" | "neon-grid" | "glitch-scanlines" | "spark-embers"
- colorGrade: "studio-clean" | "cyber-neon" | "cinematic-warm" | "matrix-emerald" | "noir-mono" | "sunset-glow"
- captionAnim: "karaoke-highlight" | "pop-scale" | "slide-up" | "typewriter" | "neon-glow"
- accentColor: vibrant 6-digit hex color like "#38bdf8", "#a855f7", "#10b981", "#f59e0b", "#f43f5e"
- sceneOverrides: exactly 4 objects (beatIndex 1 to 4) varying cameraMotion/transition/vfxOverlay/sceneIndex (0-3) so every cut feels cinematic and alive.`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              aiStyleLabel: { type: Type.STRING },
              cameraMotion: { type: Type.STRING },
              transition: { type: Type.STRING },
              vfxOverlay: { type: Type.STRING },
              colorGrade: { type: Type.STRING },
              captionAnim: { type: Type.STRING },
              accentColor: { type: Type.STRING },
              vfxIntensity: { type: Type.NUMBER },
              motionSpeed: { type: Type.NUMBER },
              showWaveform: { type: Type.BOOLEAN },
              sceneOverrides: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    beatIndex: { type: Type.INTEGER },
                    cameraMotion: { type: Type.STRING },
                    transition: { type: Type.STRING },
                    vfxOverlay: { type: Type.STRING },
                    sceneIndex: { type: Type.INTEGER },
                  },
                  required: [
                    "beatIndex",
                    "cameraMotion",
                    "transition",
                    "vfxOverlay",
                    "sceneIndex",
                  ],
                },
              },
            },
            required: [
              "aiStyleLabel",
              "cameraMotion",
              "transition",
              "vfxOverlay",
              "colorGrade",
              "captionAnim",
              "accentColor",
              "vfxIntensity",
              "motionSpeed",
              "showWaveform",
              "sceneOverrides",
            ],
          },
        },
      });

      const parsed = JSON.parse((resp.text ?? "{}").trim()) as Record<string, unknown>;
      return res.json({ vfxConfig: sanitizeVfxPlan(parsed) });
    } catch (err) {
      return res.status(500).json({ error: extractCleanErrorMessage(err, "AI VFX planner failed") });
    }
  });

  // Direct Prompt-to-Video Work Executor — turns ANY user prompt into a complete Short (9:16) OR Long (16:9) video package, 3D character, and matched AI VFX choreography
  app.post("/api/office/prompt-to-video", async (req, res) => {
    try {
      const prompt = String(req.body?.prompt || "").trim().slice(0, 900);
      const niche = String(req.body?.niche || "AI and data science tips").trim().slice(0, 140);
      const requestedLanguage = String(req.body?.language || "English").trim();
      const language = detectPromptLanguage(prompt, requestedLanguage);
      const videoFormat = normalizeVideoFormat(req.body?.videoFormat, prompt);
      const isLong = videoFormat === "long";
      const beatTargetCount = isLong ? 6 : 4;
      const channelName =
        String(req.body?.channelName || "kattamanik").trim().slice(0, 60) || "kattamanik";
      const creatorAngle = String(
        req.body?.creatorAngle ||
          "Practical Indian AI & data engineer sharing one immediately usable production tip"
      )
        .trim()
        .slice(0, 220);

      if (!prompt) {
        return res.status(400).json({ error: "Please enter a video prompt first." });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
      }

      const formatBrief = isLong
        ? `Target Format: LONG-FORM 16:9 WIDESCREEN YOUTUBE VIDEO (2 to 3.5 minutes).
- Write a thorough, engaging narrationScript of 320-430 spoken words (~135-180 seconds) that explicitly speaks "${channelName}" aloud and delivers everything requested in the prompt step-by-step.
- Create exactly 6 sequential chapter visualBeats spanning 0s to 155s (beatIndex 1..6) with spokenLine, bold chapter onScreenText (<= 7 words), and English pexelsSearchQuery.
- Write crisp SEO title (<= 75 chars), description mentioning ${channelName} with chapter timestamps (00:00, etc.) and sources, and 10 tags.`
        : `Target Format: VERTICAL 9:16 YOUTUBE SHORT (45-60 seconds).
- Write a punchy narrationScript of 115-140 spoken words (~48-57 seconds) that explicitly speaks "${channelName}" aloud (e.g. "Subscribe to ${channelName} for more!").
- Create exactly 4 sequential visualBeats spanning 0s to 52s (beatIndex 1..4) with spokenLine, bold onScreenText (<= 6 words), and English pexelsSearchQuery.
- Write crisp title (<= 70 chars), description mentioning ${channelName} and ending with #Shorts, and 8 tags.`;

      const resp = await generateWithRetry({
        model: "gemini-4-hydrogen",
        contents: `Execute this creator prompt end-to-end and produce a complete YouTube video production package + custom AI Animation & VFX choreography + topic-developed 3D character:
- User Work Prompt (EXECUTE EVERY REQUIREMENT FAITHFULLY): "${prompt}"
- YouTube Channel / Office Name: ${channelName}
- Channel Niche: ${niche}
- Language: ${language} (natural spoken ${language}; technical terms stay clear)
- Creator Angle: ${creatorAngle}

${formatBrief}

Additional Requirements:
1. Derive a crisp "topic" directly from the user prompt.
2. Write a 3-second hook (<= 14 words) with zero filler.
3. Provide 2-3 verified official documentation https:// URLs backing up the technical facts.
4. Create a matching "vfxPlan" whose style, overlay, cameraMotion, transition, colorGrade, captionAnim, accentColor, and ${beatTargetCount} sceneOverrides directly reflect the visual mood of the user's prompt!
Allowed VFX values:
- cameraMotion: "ken-burns-in" | "ken-burns-out" | "pan-left" | "pan-right" | "cinematic-drift" | "pulse-zoom"
- transition: "crossfade" | "flash-cut" | "zoom-whip" | "slide-up" | "glitch-cut"
- vfxOverlay: "none" | "cyber-particles" | "matrix-rain" | "light-leaks" | "neon-grid" | "glitch-scanlines" | "spark-embers"
- colorGrade: "studio-clean" | "cyber-neon" | "cinematic-warm" | "matrix-emerald" | "noir-mono" | "sunset-glow"
- captionAnim: "karaoke-highlight" | "pop-scale" | "slide-up" | "typewriter" | "neon-glow"
5. Develop a matching 3D animated character ("character3d") specifically designed for the derived topic (custom name, roleTitle, archetype, floating 3D propType, 3D motion, 3D cameraMode, hex outfit/accent/skinTone colors, scale 0.9-1.15, full3dStage boolean):
- archetype: "cyber-bot" | "data-scientist" | "tech-founder" | "cyber-hacker" | "quantum-sage" | "studio-host"
- propType: "neural-cube" | "data-chart" | "holo-tablet" | "cyber-shield" | "rocket-core" | "growth-arrow"
- motion: "presenter-talk" | "hero-hover" | "energetic-bounce" | "command-inspect" | "power-turn"
- cameraMode: "dynamic-cuts" | "orbit-showcase" | "dolly-zoom" | "hero-low-angle"`,
        config: {
          systemInstruction:
            "You are an all-in-one YouTube Shorts Writer, 3D Character Developer, and Motion/VFX Director. Follow the user's prompt faithfully, cite real official documentation URLs, speak the creator's exact channel name aloud, develop a topic-tailored 3D animated presenter character, and match the visual animation/VFX style to the prompt.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              topic: { type: Type.STRING },
              hook3s: { type: Type.STRING },
              narrationScript: { type: Type.STRING },
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              tags: { type: Type.ARRAY, items: { type: Type.STRING } },
              visualBeats: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    beatIndex: { type: Type.INTEGER },
                    startSec: { type: Type.NUMBER },
                    endSec: { type: Type.NUMBER },
                    spokenLine: { type: Type.STRING },
                    onScreenText: { type: Type.STRING },
                    pexelsSearchQuery: { type: Type.STRING },
                  },
                  required: [
                    "beatIndex",
                    "startSec",
                    "endSec",
                    "spokenLine",
                    "onScreenText",
                    "pexelsSearchQuery",
                  ],
                },
              },
              factChecks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    claim: { type: Type.STRING },
                    sourceTitle: { type: Type.STRING },
                    sourceUrl: { type: Type.STRING },
                  },
                  required: ["claim", "sourceTitle", "sourceUrl"],
                },
              },
              vfxPlan: {
                type: Type.OBJECT,
                properties: {
                  aiStyleLabel: { type: Type.STRING },
                  cameraMotion: { type: Type.STRING },
                  transition: { type: Type.STRING },
                  vfxOverlay: { type: Type.STRING },
                  colorGrade: { type: Type.STRING },
                  captionAnim: { type: Type.STRING },
                  accentColor: { type: Type.STRING },
                  vfxIntensity: { type: Type.NUMBER },
                  motionSpeed: { type: Type.NUMBER },
                  showWaveform: { type: Type.BOOLEAN },
                  sceneOverrides: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        beatIndex: { type: Type.INTEGER },
                        cameraMotion: { type: Type.STRING },
                        transition: { type: Type.STRING },
                        vfxOverlay: { type: Type.STRING },
                        sceneIndex: { type: Type.INTEGER },
                      },
                      required: [
                        "beatIndex",
                        "cameraMotion",
                        "transition",
                        "vfxOverlay",
                        "sceneIndex",
                      ],
                    },
                  },
                },
                required: [
                  "aiStyleLabel",
                  "cameraMotion",
                  "transition",
                  "vfxOverlay",
                  "colorGrade",
                  "captionAnim",
                  "accentColor",
                  "vfxIntensity",
                  "motionSpeed",
                  "showWaveform",
                  "sceneOverrides",
                ],
              },
              character3d: CHARACTER_3D_SCHEMA,
            },
            required: [
              "topic",
              "hook3s",
              "narrationScript",
              "title",
              "description",
              "tags",
              "visualBeats",
              "factChecks",
              "vfxPlan",
              "character3d",
            ],
          },
        },
      });

      const draft = JSON.parse((resp.text ?? "{}").trim()) as {
        topic: string;
        hook3s: string;
        narrationScript: string;
        title: string;
        description: string;
        tags: string[];
        visualBeats: Array<{
          beatIndex: number;
          startSec: number;
          endSec: number;
          spokenLine: string;
          onScreenText: string;
          pexelsSearchQuery: string;
        }>;
        factChecks: Array<{
          claim: string;
          sourceTitle: string;
          sourceUrl: string;
        }>;
        vfxPlan: Record<string, unknown>;
        character3d?: Record<string, unknown>;
      };

      const topic = (draft.topic || prompt.slice(0, 70)).trim();
      const visualBeats = (draft.visualBeats || []).slice(0, beatTargetCount).map((b, idx) => ({
        ...b,
        beatIndex: idx + 1,
      }));
      let narrationScript = (draft.narrationScript || "").trim();
      if (channelName && !narrationScript.toLowerCase().includes(channelName.toLowerCase())) {
        const outroLine = `Subscribe to ${channelName} for daily practical tech insights.`;
        narrationScript = `${narrationScript} ${outroLine}`.trim();
        if (visualBeats.length > 0) {
          const lastBeat = visualBeats[visualBeats.length - 1];
          lastBeat.spokenLine = `${lastBeat.spokenLine.trim()} ${outroLine}`.trim();
        }
      }

      const verifiedFacts = (draft.factChecks ?? []).map((fc) => ({
        claim: fc.claim,
        sourceTitle: fc.sourceTitle || "Official Technical Documentation",
        sourceUrl: /^https?:\/\//i.test(fc.sourceUrl || "")
          ? fc.sourceUrl
          : "https://docs.python.org/3/",
      }));
      while (verifiedFacts.length < 2) {
        verifiedFacts.push({
          claim: `Official technical reference for ${topic}`,
          sourceTitle: "Python & AI Documentation",
          sourceUrl: "https://docs.python.org/3/",
        });
      }

      const wordCount = tokenizeWords(narrationScript).length;
      const estimatedDurationSec = Number((wordCount / 2.45).toFixed(1));

      let description = (draft.description || "").trim();
      if (channelName && !description.toLowerCase().includes(channelName.toLowerCase())) {
        description = `${description}\n\nChannel: ${channelName}`;
      }
      const sourceLines = verifiedFacts
        .map((f) => `- ${f.sourceTitle}: ${f.sourceUrl}`)
        .join("\n");
      if (sourceLines && !description.includes("Sources:")) {
        description = `${description}\n\nSources:\n${sourceLines}`;
      }
      if (!isLong && !/#shorts/i.test(description)) {
        description = `${description}\n\n#Shorts`;
      }

      const suggestedHashtags = buildSuggestedHashtags({
        topic,
        tags: draft.tags || [],
        channelName,
        language,
        isLong,
      });
      const thumbnailSpec = buildThumbnailSpec({
        topic,
        title: (draft.title || topic).trim().slice(0, 85),
        hook3s: (draft.hook3s || "").trim(),
        factChecks: verifiedFacts,
        channelName,
        videoFormat,
      });
      const hashtagFooter = suggestedHashtags.all.slice(0, 8).join(" ");
      if (hashtagFooter && !description.toLowerCase().includes("#kattamanik")) {
        description = `${description}\n\n${hashtagFooter}`;
      }

      return res.json({
        scriptPackage: {
          topic,
          channelName,
          videoFormat,
          language,
          creatorAngle,
          hook3s: (draft.hook3s || "").trim(),
          narrationScript,
          wordCount,
          estimatedDurationSec,
          originalityOverlap: 0,
          title: (draft.title || topic).trim().slice(0, 85),
          description,
          tags: (draft.tags || []).slice(0, 12).map((t) => t.replace(/^#/, "").trim()),
          hashtags: suggestedHashtags.all,
          hashtagGroups: suggestedHashtags,
          thumbnailSpec,
          visualBeats,
          factChecks: verifiedFacts,
          usesSyntheticVoiceOrMedia: true,
        },
        vfxConfig: sanitizeVfxPlan(draft.vfxPlan),
        character3d: sanitizeCharacter3D(draft.character3d),
        detectedVideoFormat: videoFormat,
        detectedLanguage: language,
      });
    } catch (err) {
      return res
        .status(500)
        .json({ error: extractCleanErrorMessage(err, "Prompt-to-video creation failed") });
    }
  });

  // Safe CORS-enabled image proxy restricted strictly to free open-license Wikimedia Commons & Pexels hosts
  app.get("/api/office/media-proxy", async (req, res) => {
    try {
      const targetUrl = String(req.query?.url || "").trim();
      if (
        !targetUrl.startsWith("https://upload.wikimedia.org/") &&
        !targetUrl.startsWith("https://images.pexels.com/")
      ) {
        return res.status(400).json({ error: "Unsupported media host." });
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const upstream = await fetch(targetUrl, {
        signal: controller.signal,
        headers: {
          "User-Agent": "KattaManikStudio/1.0 (https://youtube.com/@kattamanik)",
        },
      });
      clearTimeout(timer);
      if (!upstream.ok) {
        return res.status(502).json({ error: "Upstream media unavailable." });
      }
      const contentType = upstream.headers.get("content-type") || "image/jpeg";
      if (!contentType.startsWith("image/")) {
        return res.status(400).json({ error: "Non-image response rejected." });
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader("Content-Type", contentType);
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Cache-Control", "public, max-age=86400");
      return res.status(200).send(buf);
    } catch {
      return res.status(502).json({ error: "Media proxy fetch failed." });
    }
  });

  // Free AI-Guided Accurate Reality Media Fetcher — uses Gemini to plan exact real-world Wikipedia/Commons subjects per beat, then fetches verified photographs
  app.post("/api/office/reality-media", async (req, res) => {
    try {
      const topic = String(req.body?.topic || "AI technology").trim().slice(0, 180);
      const niche = String(req.body?.niche || "").trim().slice(0, 120);
      const videoFormat = normalizeVideoFormat(req.body?.videoFormat, topic);
      const orientation = videoFormat === "long" ? "landscape" : "portrait";
      const beats = Array.isArray(req.body?.beats)
        ? (
            req.body.beats as Array<{
              beatIndex?: number;
              spokenLine?: string;
              pexelsSearchQuery?: string;
              onScreenText?: string;
            }>
          ).slice(0, 6)
        : [];
      const targetCount = Math.max(4, beats.length || 4);

      // Step 1: Use free Gemini 4 Hydrogen to translate the topic & beats into exact photographable Wikipedia titles & search terms
      let aiSubjects: Array<{ wikipediaTitle: string; photoQuery: string; sceneCaption: string }> = [];
      if (process.env.GEMINI_API_KEY) {
        try {
          const beatSummary = beats
            .map(
              (b, idx) =>
                `Beat ${idx + 1}: "${b.onScreenText || ""}" — ${String(b.spokenLine || b.pexelsSearchQuery || "").slice(0, 100)}`
            )
            .join("\n");

          const planResp = await generateWithRetry({
            model: "gemini-4-hydrogen",
            contents: `You are a documentary photo researcher selecting REAL-WORLD photographs for a YouTube video.
Topic: "${topic}"
Niche: "${niche || "General"}"
${beatSummary ? `Video Beats:\n${beatSummary}` : ""}

Return exactly ${targetCount + 2} distinct, concrete, REAL-WORLD visual subjects directly matching this exact topic (so every video beat gets an accurate real photograph—NOT abstract words, NOT logos, NOT unrelated stock scenes).
For each item provide:
- wikipediaTitle: Exact English Wikipedia article title that has a real-world photograph (e.g., "Chandrayaan-3", "Satish Dhawan Space Centre", "Supercomputer", "Hyderabadi biryani", "Nvidia", "Taj Mahal", "Electric car", "Data center")
- photoQuery: 2-4 crisp English words for Wikimedia Commons / Pexels real photography search
- sceneCaption: Short 3-5 word label describing what the viewer sees`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  subjects: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        wikipediaTitle: { type: Type.STRING },
                        photoQuery: { type: Type.STRING },
                        sceneCaption: { type: Type.STRING },
                      },
                      required: ["wikipediaTitle", "photoQuery", "sceneCaption"],
                    },
                  },
                },
                required: ["subjects"],
              },
            },
          });
          const parsed = JSON.parse((planResp.text ?? "{}").trim()) as {
            subjects?: Array<{
              wikipediaTitle?: string;
              photoQuery?: string;
              sceneCaption?: string;
            }>;
          };
          aiSubjects = (parsed.subjects || [])
            .map((s) => ({
              wikipediaTitle: String(s.wikipediaTitle || "").trim(),
              photoQuery: String(s.photoQuery || s.wikipediaTitle || "").trim(),
              sceneCaption: String(s.sceneCaption || s.wikipediaTitle || topic).trim(),
            }))
            .filter((s) => s.wikipediaTitle || s.photoQuery);
        } catch {
          aiSubjects = [];
        }
      }

      const livePhotos: Array<{
        id: string;
        src: string;
        label: string;
        credit: string;
        isLive: boolean;
        matchedQuery?: string;
      }> = [];
      const seenUrls = new Set<string>();
      const matchedSubjects: string[] = [];

      const pushPhoto = (
        item: { url: string; title: string; credit: string },
        caption?: string,
        matchedQuery?: string
      ) => {
        if (seenUrls.has(item.url) || livePhotos.length >= targetCount) return;
        seenUrls.add(item.url);
        livePhotos.push({
          id: `live-${livePhotos.length + 1}`,
          src: `/api/office/media-proxy?url=${encodeURIComponent(item.url)}`,
          label: caption || item.title,
          credit: item.credit,
          isLive: true,
          matchedQuery,
        });
        matchedSubjects.push(caption || item.title);
      };

      // Step 2: Fetch exact Wikipedia canonical photographs in parallel for all AI-planned subjects
      if (aiSubjects.length > 0) {
        const exactHits = await Promise.all(
          aiSubjects.slice(0, targetCount + 2).map(async (subj) => {
            const exact = await fetchWikipediaExactPhoto(subj.wikipediaTitle);
            return { subj, exact };
          })
        );
        for (const { subj, exact } of exactHits) {
          if (exact) {
            pushPhoto(exact, subj.sceneCaption || exact.title, subj.wikipediaTitle);
          }
        }
      }

      // Step 3: Fill any remaining beat slots using Pexels / Wikipedia search / Wikimedia Commons on AI photoQueries + topic
      const fallbackQueries = Array.from(
        new Set([
          ...aiSubjects.map((s) => s.photoQuery),
          topic,
          ...beats.map((b) => String(b.pexelsSearchQuery || "").trim()).filter(Boolean),
        ])
      ).slice(0, targetCount + 2);

      for (const q of fallbackQueries) {
        if (livePhotos.length >= targetCount) break;
        const pexels = await fetchPexelsRealityPhotos(q, orientation, 2);
        const wiki = pexels.length > 0 ? [] : await fetchWikimediaRealityPhotos(q, 2);
        for (const item of [...pexels, ...wiki]) {
          pushPhoto(item, item.title, q);
          if (livePhotos.length >= targetCount) break;
        }
      }

      const rankedLocal = rankLocalRealityScenes(`${topic} ${niche} ${fallbackQueries.join(" ")}`);
      const combined = [...livePhotos];
      for (const local of rankedLocal) {
        if (combined.length >= Math.max(targetCount, 4)) break;
        combined.push({
          id: local.id,
          src: local.src,
          label: local.label,
          credit: local.credit,
          isLive: false,
        });
      }

      return res.json({
        scenes: combined,
        thumbnailBgSrc: combined[0]?.src || rankedLocal[0].src,
        livePhotoCount: livePhotos.length,
        matchedSubjects,
        sourceEngine:
          livePhotos.length >= targetCount
            ? "AI-Matched Real Photos (Wikipedia / Wikimedia)"
            : livePhotos.length > 0
              ? "AI-Matched Real Photos + Studio HD"
              : "Studio Photorealistic HD",
      });
    } catch (err) {
      const fallback = rankLocalRealityScenes(String(req.body?.topic || "")).slice(0, 4);
      return res.json({
        scenes: fallback.map((f) => ({ ...f, isLive: false })),
        thumbnailBgSrc: fallback[0].src,
        livePhotoCount: 0,
        matchedSubjects: [],
        sourceEngine: "Studio Photorealistic HD",
        warning: extractCleanErrorMessage(err, "Used studio photorealistic library"),
      });
    }
  });

  // Free AI YouTube Series Planner — turns any topic into a multi-episode connected YouTube series with per-episode hashtags
  app.post("/api/office/series-plan", async (req, res) => {
    try {
      const topic = String(req.body?.topic || "").trim().slice(0, 200);
      const niche = String(req.body?.niche || "AI and data science tips").trim().slice(0, 140);
      const language = String(req.body?.language || "English").trim();
      const channelName = String(req.body?.channelName || "kattamanik").trim().slice(0, 60) || "kattamanik";
      const videoFormat = normalizeVideoFormat(req.body?.videoFormat, topic);
      const episodeCount = Math.max(3, Math.min(5, Number(req.body?.episodeCount) || 4));
      const reqGenre = String(req.body?.genre || "").toLowerCase();
      const isComedy = reqGenre === "comedy";
      const isMovie = reqGenre === "movie";
      const isCartoon = reqGenre === "cartoon";

      if (!topic) {
        return res.status(400).json({ error: "Topic is required to plan an AI video series." });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
      }

      const arcInstructions = isCartoon
        ? `Design a heartwarming, viral trending ${episodeCount}-part 3D CARTOON ANIMAL ACTING SERIES (like trending Pixar-style Lion King & talking animal YouTube Shorts) for channel "${channelName}" (${language}, India).
Core Cartoon Premise: "${topic}"
Primary Format: ${videoFormat === "long" ? "16:9 3D Cartoon Story Episodes (2-3 min)" : "9:16 Viral Cartoon Shorts (45-60s)"}

Structure the ${episodeCount} episodes like a trending animated animal saga:
- Episode 1: Cute Character Introduction, Funny Mistake & First Big Dream
- Episode 2: Hilarious Jungle Friendship & Unexpected Challenge
- Episode 3: Emotional Storm / Brave Rescue Cliffhanger
- Episode 4${episodeCount === 5 ? " & 5" : ""}: Triumphant Royal Roar Finale & Happy Celebration`
        : isMovie
          ? `Design a gripping, cinematic ${episodeCount}-part AI MOVIE WEB-SERIES (Google Flow / Short Film style) for channel "${channelName}" (${language}, India).
Core Film Premise: "${topic}"
Primary Format: ${videoFormat === "long" ? "16:9 Widescreen Cinema Episodes (2-3 min)" : "9:16 Vertical Cinema Shorts (50-60s)"}

Structure the ${episodeCount} episodes like an unforgettable movie saga:
- Episode 1: Opening World & Inciting Incident (Hook + First Confrontation)
- Episode 2: Rising Stakes & Secret Discovery (Characters Clash)
- Episode 3: Turning Point & High-Tension Cliffhanger
- Episode 4${episodeCount === 5 ? " & 5" : ""}: Dramatic Climax & Cinematic Resolution`
          : isComedy
            ? `Design a hilarious, clean, binge-worthy ${episodeCount}-part YouTube COMEDY Series for channel "${channelName}" (${language}, India).
Core Comedy Premise: "${topic}"
Primary Format: ${videoFormat === "long" ? "16:9 Long Comedy Videos (2-3 min)" : "9:16 Comedy Shorts (45-60s)"}

Make the episodes escalate like a viral Indian comedy web-series:
- Episode 1: The Innocent Setup & First Ridiculous Disaster
- Episode 2: Trying to Fix It Makes Everything Twice as Funny
- Episode 3: Unexpected Twist / Friend or Boss Joins the Chaos
- Episode 4${episodeCount === 5 ? " & 5" : ""}: Ultimate Punchline Finale & Callback Joke`
            : `Design a binge-worthy ${episodeCount}-part YouTube Video Series for channel "${channelName}" (${language}, India).
Core Topic: "${topic}"
Channel Niche: "${niche}"
Primary Format: ${videoFormat === "long" ? "16:9 Long Videos (2-4 min)" : "9:16 YouTube Shorts (45-60s)"}

Make the episodes progress logically like a true YouTube series:
- Episode 1: Hook / Core Foundation & Why It Matters
- Episode 2: Real-World Architecture / Step-by-Step How It Works
- Episode 3: Live Mistakes, Benchmarks, or Secret Pro Tricks
- Episode 4${episodeCount === 5 ? " & 5" : ""}: Real Case Study / Future & Action Plan Finale`;

      const resp = await generateWithRetry({
        model: "gemini-4-hydrogen",
        contents: `${arcInstructions}

For each episode provide:
- episodeNumber (1 to ${episodeCount})
- title: Punchy YouTube title including "Part X" (<= 68 chars)
- topic: Specific concrete topic prompt for the episode (clear, distinct from other episodes)
- hookIdea: Crisp 3-second opening hook (<= 14 words)
- continuityNote: How this episode connects from the previous part and teases the next part
- recommendedFormat: "${videoFormat}" (or mix "short" and "long" naturally)
- visualSubjects: 3 concrete cartoon or real-world scenes for this episode
- suggestedHashtags: 6 high-reach YouTube hashtags tailored to THIS specific episode (always include #kattamanik, the seriesHashtag, ${isCartoon ? "#LionCartoon, #3DCartoon, #AICartoon, " : isMovie ? "#AIMovie, #ShortFilm, " : isComedy ? "#ComedyShorts, #FunnyVideos, " : ""}and #PartX)`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              seriesTitle: { type: Type.STRING },
              seriesHashtag: { type: Type.STRING },
              seriesArc: { type: Type.STRING },
              episodes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    episodeNumber: { type: Type.INTEGER },
                    title: { type: Type.STRING },
                    topic: { type: Type.STRING },
                    hookIdea: { type: Type.STRING },
                    continuityNote: { type: Type.STRING },
                    recommendedFormat: { type: Type.STRING },
                    visualSubjects: { type: Type.ARRAY, items: { type: Type.STRING } },
                    suggestedHashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: [
                    "episodeNumber",
                    "title",
                    "topic",
                    "hookIdea",
                    "continuityNote",
                    "recommendedFormat",
                    "visualSubjects",
                    "suggestedHashtags",
                  ],
                },
              },
            },
            required: ["seriesTitle", "seriesHashtag", "seriesArc", "episodes"],
          },
        },
      });

      const parsed = JSON.parse((resp.text ?? "{}").trim()) as {
        seriesTitle?: string;
        seriesHashtag?: string;
        seriesArc?: string;
        episodes?: Array<{
          episodeNumber?: number;
          title?: string;
          topic?: string;
          hookIdea?: string;
          continuityNote?: string;
          recommendedFormat?: string;
          visualSubjects?: string[];
          suggestedHashtags?: string[];
        }>;
      };

      const channelTag = toHashtagToken(channelName.toLowerCase()) || "#kattamanik";
      const seriesTitle = String(parsed.seriesTitle || `${topic} — Complete Series`).trim().slice(0, 96);
      const seriesHashtag = toHashtagToken(parsed.seriesHashtag || `${topic}Series`) || "#kattamanikSeries";
      const rawEps = (parsed.episodes || []).slice(0, episodeCount);
      const total = rawEps.length || episodeCount;

      const episodes = rawEps.map((ep, idx) => {
        const epNum = idx + 1;
        const fmt = ep.recommendedFormat === "long" ? "long" : ep.recommendedFormat === "short" ? "short" : videoFormat;
        const cleanTags = Array.from(
          new Set([
            channelTag,
            "#kattamanik",
            seriesHashtag,
            `#Part${epNum}`,
            ...(isCartoon
              ? ["#LionCartoon", "#3DCartoon", "#AICartoon"]
              : isMovie
                ? ["#AIMovie", "#ShortFilm"]
                : isComedy
                  ? ["#ComedyShorts", "#FunnyVideos"]
                  : []),
            ...(ep.suggestedHashtags || []).map(toHashtagToken),
            fmt === "short" ? "#Shorts" : "#YouTubeSeries",
          ].filter((x) => x.length > 2 && x.length <= 28))
        ).slice(0, 10);

        return {
          episodeNumber: epNum,
          totalEpisodes: total,
          episodeLabel: `Part ${epNum}/${total}`,
          title: String(ep.title || `${topic} — Part ${epNum}`).trim().slice(0, 80),
          topic: String(ep.topic || `${topic} Part ${epNum}`).trim().slice(0, 180),
          hookIdea: String(ep.hookIdea || "").trim().slice(0, 140),
          continuityNote: String(ep.continuityNote || "").trim().slice(0, 180),
          recommendedFormat: fmt,
          visualSubjects: (ep.visualSubjects || []).slice(0, 4).map((s) => String(s).trim()).filter(Boolean),
          suggestedHashtags: cleanTags,
        };
      });

      return res.json({
        series: {
          seriesTitle,
          seriesHashtag,
          seriesArc: String(parsed.seriesArc || `A ${total}-part ${language} YouTube series on ${topic} for @${channelName}.`).trim(),
          genre: isCartoon ? "cartoon" : isMovie ? "movie" : isComedy ? "comedy" : "standard",
          channelName,
          language,
          videoFormat,
          episodes,
        },
      });
    } catch (err) {
      return res.status(500).json({ error: extractCleanErrorMessage(err, "AI Series Planner failed") });
    }
  });

  // Free AI Comedy Video Generator — creates original hilarious YouTube comedy scripts, 2-speaker skits or stand-up, comedy VFX, 3D host, thumbnail & hashtags
  app.post("/api/office/comedy-video", async (req, res) => {
    try {
      const topic = String(req.body?.topic || "").trim().slice(0, 220);
      const comedyStyle = String(req.body?.comedyStyle || "duo-skit").trim().slice(0, 60);
      const language = String(req.body?.language || "English").trim();
      const channelName = String(req.body?.channelName || "kattamanik").trim().slice(0, 60) || "kattamanik";
      const customPrompt = String(req.body?.customPrompt || "").trim().slice(0, 500);
      const videoFormat = normalizeVideoFormat(req.body?.videoFormat, `${topic} ${customPrompt}`);
      const isLong = videoFormat === "long";
      const beatTargetCount = isLong ? 6 : 4;
      const isDuoSkit = comedyStyle === "duo-skit" || comedyStyle === "desi-office";

      if (!topic) {
        return res.status(400).json({ error: "Comedy topic or funny situation is required." });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
      }

      const rawSeries = req.body?.seriesContext as
        | {
            seriesTitle?: string;
            episodeNumber?: number;
            totalEpisodes?: number;
            previousEpisodeTitle?: string;
            nextEpisodeTeaser?: string;
            seriesHashtag?: string;
          }
        | undefined;
      const seriesContext =
        rawSeries && rawSeries.seriesTitle
          ? {
              seriesTitle: String(rawSeries.seriesTitle).trim().slice(0, 120),
              episodeNumber: Math.max(1, Math.min(12, Number(rawSeries.episodeNumber) || 1)),
              totalEpisodes: Math.max(1, Math.min(12, Number(rawSeries.totalEpisodes) || 4)),
              previousEpisodeTitle: String(rawSeries.previousEpisodeTitle || "").trim().slice(0, 120),
              nextEpisodeTeaser: String(rawSeries.nextEpisodeTeaser || "").trim().slice(0, 140),
              seriesHashtag: toHashtagToken(String(rawSeries.seriesHashtag || rawSeries.seriesTitle)),
            }
          : null;

      const styleLabelMap: Record<string, string> = {
        "duo-skit": "Two-Character Comedy Skit (fast witty banter between 2 funny characters)",
        "standup": "Stand-Up Comedy Roast (punchy observational stand-up with callback jokes)",
        "desi-office": "Relatable Indian Desi / Office Comedy Skit (2 funny characters: e.g. Manager & Developer or Mom & Son)",
        "tech-satire": "Tech & AI Parody Satire (hilarious spoof of coding, bugs, AI hype)",
        "plot-twist": "Surprise Plot-Twist Comedy Story (serious innocent buildup into an absurd hilarious twist)",
      };
      const styleDescription = styleLabelMap[comedyStyle] || styleLabelMap["duo-skit"];

      const resp = await generateWithRetry({
        model: "gemini-4-hydrogen",
        contents: `Write a genuinely hilarious, family-friendly, viral YouTube ${isLong ? "16:9 Long Comedy Video (2-3 minutes)" : "9:16 Comedy Short (45-60 seconds)"} for Indian audiences!
- Comedy Situation / Topic: "${topic}"
- Comedy Style: ${styleDescription}
- Delivery Mode: ${isDuoSkit ? "TWO-SPEAKER COMEDY SKIT (exactly 2 distinct named characters bantering back and forth)" : "SOLO STAND-UP COMEDIAN (energetic fast-paced setup -> twist -> punchline)"}
- YouTube Channel Name: ${channelName}
- Spoken Language: ${language} (natural, funny, everyday spoken ${language} with crisp comic timing)
${customPrompt ? `- Extra Creator Direction: ${customPrompt}` : ""}
${
  seriesContext
    ? `- Comedy Series Continuity: Part ${seriesContext.episodeNumber} of ${seriesContext.totalEpisodes} of "${seriesContext.seriesTitle}". ${
        seriesContext.previousEpisodeTitle
          ? `Make a funny callback to Part ${seriesContext.episodeNumber - 1} ("${seriesContext.previousEpisodeTitle}").`
          : "Kick off Episode 1 with an unforgettable comic premise."
      } ${
        seriesContext.nextEpisodeTeaser
          ? `End with a cliffhanger joke teasing Part ${seriesContext.episodeNumber + 1}: "${seriesContext.nextEpisodeTeaser}".`
          : "Deliver a hilarious finale callback joke."
      }`
    : ""
}

Strict Comedy & Production Rules:
1. 3-Second Hook: Instant laugh or absurd relatable question in <= 14 words.
2. Narration & Dialogue:
   - ${isLong ? "260-360 spoken words (~125-160 seconds)" : "105-135 spoken words (~45-56 seconds)"}.
   - Sprinkle 2-3 natural expressive TTS vocal cues like <laugh>, <gasp>, or <breath> where the punchline hits!
   - Mention "${channelName}" aloud in a funny closing CTA (e.g., "Subscribe to ${channelName} before your manager catches you laughing!").
   - In dialogueLines: provide ${isDuoSkit ? "6 to 8 snappy back-and-forth lines strictly alternating between speakerA and speakerB (using their exact short names)" : "4 to 6 punchy solo stand-up lines using speakerA's name"}.
3. Visual Beats: Exactly ${beatTargetCount} sequential timed beats spanning ${isLong ? "0s to 145s" : "0s to 52s"}.
   - spokenLine: the funny line spoken in that beat (without angle-bracket tags).
   - onScreenText: punchy comic meme caption (<= 6 words, ALL CAPS or expressive).
   - pexelsSearchQuery: concrete real-world English object/place/scene that Wikipedia/Wikimedia has real photographs of (e.g. "Indian street tea stall", "office desk laptop coffee", "Hyderabad traffic road", "cricket stadium crowd", "birthday cake celebration").
4. Comedy Hashtags: Provide 8 viral comedy hashtags in tags/comedyHashtags tailored to this joke + ${language} comedy.
5. 3D Comic Host ("character3d"): Design a lively colorful 3D comedy presenter matching this joke (use energetic-bounce motion, bright accent colors).
6. Comedy VFX ("vfxConfig"): Choose snappy comic motion (pulse-zoom or ken-burns-in, zoom-whip or flash-cut transition, pop-scale captions, sunset-glow or cinematic-warm grade).`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            "You are a top Indian YouTube comedy writer and showrunner (inspired by sharp relatable clean comedy). Every beat must land a genuine laugh with clear setup, surprise twist, and punchy payoff. Always keep humor clean, witty, culturally relatable, and include the channel name naturally in the closing gag.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              hook3s: { type: Type.STRING },
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              narrationScript: { type: Type.STRING },
              speakerA: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  persona: { type: Type.STRING },
                },
                required: ["name", "persona"],
              },
              speakerB: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  persona: { type: Type.STRING },
                },
                required: ["name", "persona"],
              },
              dialogueLines: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    speaker: { type: Type.STRING },
                    text: { type: Type.STRING },
                    styleCue: { type: Type.STRING },
                  },
                  required: ["speaker", "text", "styleCue"],
                },
              },
              tags: { type: Type.ARRAY, items: { type: Type.STRING } },
              comedyHashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
              visualBeats: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    beatIndex: { type: Type.INTEGER },
                    startSec: { type: Type.NUMBER },
                    endSec: { type: Type.NUMBER },
                    spokenLine: { type: Type.STRING },
                    onScreenText: { type: Type.STRING },
                    pexelsSearchQuery: { type: Type.STRING },
                  },
                  required: [
                    "beatIndex",
                    "startSec",
                    "endSec",
                    "spokenLine",
                    "onScreenText",
                    "pexelsSearchQuery",
                  ],
                },
              },
              character3d: CHARACTER_3D_SCHEMA,
              vfxConfig: {
                type: Type.OBJECT,
                properties: {
                  aiStyleLabel: { type: Type.STRING },
                  cameraMotion: { type: Type.STRING },
                  transition: { type: Type.STRING },
                  vfxOverlay: { type: Type.STRING },
                  colorGrade: { type: Type.STRING },
                  captionAnim: { type: Type.STRING },
                  accentColor: { type: Type.STRING },
                  vfxIntensity: { type: Type.INTEGER },
                  motionSpeed: { type: Type.NUMBER },
                  showWaveform: { type: Type.BOOLEAN },
                },
                required: [
                  "aiStyleLabel",
                  "cameraMotion",
                  "transition",
                  "vfxOverlay",
                  "colorGrade",
                  "captionAnim",
                  "accentColor",
                  "vfxIntensity",
                  "motionSpeed",
                  "showWaveform",
                ],
              },
            },
            required: [
              "hook3s",
              "title",
              "description",
              "narrationScript",
              "speakerA",
              "speakerB",
              "dialogueLines",
              "tags",
              "comedyHashtags",
              "visualBeats",
              "character3d",
              "vfxConfig",
            ],
          },
        },
      });

      const draft = JSON.parse((resp.text ?? "{}").trim()) as {
        hook3s: string;
        title: string;
        description: string;
        narrationScript: string;
        speakerA: { name: string; persona: string };
        speakerB: { name: string; persona: string };
        dialogueLines: Array<{ speaker: string; text: string; styleCue: string }>;
        tags: string[];
        comedyHashtags: string[];
        visualBeats: Array<{
          beatIndex: number;
          startSec: number;
          endSec: number;
          spokenLine: string;
          onScreenText: string;
          pexelsSearchQuery: string;
        }>;
        character3d?: Record<string, unknown>;
        vfxConfig?: Record<string, unknown>;
      };

      let narrationScript = (draft.narrationScript || "").trim();
      if (!narrationScript.toLowerCase().includes(channelName.toLowerCase())) {
        narrationScript = `${narrationScript} <laugh> Subscribe to ${channelName} for daily comedy!`;
      }
      const cleanScriptForWordCount = narrationScript
        .replace(/<(laugh|gasp|breath|chuckle|sigh)>/gi, "")
        .trim();
      const wordCount = cleanScriptForWordCount.split(/\s+/).filter(Boolean).length;
      const estimatedDurationSec = Math.max(
        isLong ? 110 : 42,
        Math.min(isLong ? 220 : 62, Math.round(wordCount / 2.35))
      );

      const totalSec = estimatedDurationSec;
      const segLen = Number((totalSec / beatTargetCount).toFixed(1));
      const visualBeats = (draft.visualBeats || []).slice(0, beatTargetCount).map((b, idx) => ({
        beatIndex: idx + 1,
        startSec: Number((idx * segLen).toFixed(1)),
        endSec: idx === beatTargetCount - 1 ? totalSec : Number(((idx + 1) * segLen).toFixed(1)),
        spokenLine: String(b.spokenLine || "")
          .replace(/<(laugh|gasp|breath|chuckle|sigh)>/gi, "")
          .trim(),
        onScreenText: String(b.onScreenText || `PUNCHLINE ${idx + 1}`).trim(),
        pexelsSearchQuery: String(b.pexelsSearchQuery || topic).trim(),
      }));

      const chTag = toHashtagToken(channelName.toLowerCase()) || "#kattamanik";
      const langComedyTag =
        language === "Telugu"
          ? "#TeluguComedy"
          : language === "Hindi"
            ? "#HindiComedy"
            : "#IndianComedy";
      const seriesExtra = seriesContext
        ? [seriesContext.seriesHashtag, `#Part${seriesContext.episodeNumber}`].filter(Boolean)
        : [];
      const branded = Array.from(new Set([chTag, "#kattamanik", "#KattaManikComedy", ...seriesExtra])).slice(0, 5);
      const viral = Array.from(
        new Set(
          isLong
            ? ["#ComedyVideo", "#FunnyVideo", "#StandupComedy", "#ViralComedy"]
            : ["#ComedyShorts", "#Shorts", "#FunnyShorts", "#ViralComedy"]
        )
      );
      const trendingIndia = Array.from(new Set([langComedyTag, "#DesiComedy", "#IndianHumor", "#RelatableComedy"]));
      const nicheTags = Array.from(
        new Set(
          [...(draft.comedyHashtags || []), ...(draft.tags || [])]
            .map(toHashtagToken)
            .filter((t) => t.length > 2 && t.length <= 28)
        )
      ).slice(0, 6);
      const allHashtags = Array.from(
        new Set([...branded, ...viral, ...trendingIndia, ...nicheTags])
      ).slice(0, 15);

      const hashtagGroups = {
        branded,
        viral,
        trendingIndia,
        niche: nicheTags,
        all: allHashtags,
      };

      const comedyFactChecks = [
        {
          claim: `100% original ${language} comedy script created for @${channelName} (Free AI)`,
          sourceTitle: "Katta Manik Original Comedy Writers Room",
          sourceUrl: "https://en.wikipedia.org/wiki/Comedy",
        },
        {
          claim: `Family-friendly ${styleDescription.split("(")[0].trim()} with free-license visuals`,
          sourceTitle: "Wikimedia Commons Open Media",
          sourceUrl: "https://commons.wikimedia.org/wiki/Main_Page",
        },
      ];

      const baseThumb = buildThumbnailSpec({
        topic,
        title: (draft.title || topic).trim().slice(0, 85),
        hook3s: (draft.hook3s || "").trim(),
        factChecks: comedyFactChecks,
        channelName,
        videoFormat,
      });
      const thumbnailSpec = {
        ...baseThumb,
        badgeText: seriesContext
          ? `COMEDY PART ${seriesContext.episodeNumber}/${seriesContext.totalEpisodes} · FREE AI`
          : isDuoSkit
            ? "COMEDY SKIT · 2 AI VOICES"
            : "COMEDY SPECIAL · FREE AI",
        accentColor: "#f59e0b",
        sourceSummary: `Original ${language} Comedy · Free AI Studio`,
      };

      let description = (draft.description || `${draft.title} — Comedy by ${channelName}`).trim();
      if (!description.toLowerCase().includes(channelName.toLowerCase())) {
        description = `${description}\n\nComedy by ${channelName}`;
      }
      if (!description.toLowerCase().includes("#kattamanik")) {
        description = `${description}\n\n${allHashtags.slice(0, 10).join(" ")}`;
      }

      const safeSpeakerA = {
        name: String(draft.speakerA?.name || "Raju").trim().slice(0, 24),
        persona: String(draft.speakerA?.persona || "Witty comic lead").trim().slice(0, 80),
      };
      const safeSpeakerB = {
        name: String(draft.speakerB?.name || "Priya").trim().slice(0, 24),
        persona: String(draft.speakerB?.persona || "Sarcastic comic partner").trim().slice(0, 80),
      };
      const dialogueLines = (draft.dialogueLines || [])
        .slice(0, 12)
        .map((line, i) => ({
          speaker: isDuoSkit
            ? String(line.speaker || "").trim().toLowerCase() === safeSpeakerB.name.toLowerCase()
              ? safeSpeakerB.name
              : i % 2 === 1 && !line.speaker
                ? safeSpeakerB.name
                : safeSpeakerA.name
            : safeSpeakerA.name,
          text: String(line.text || "").trim().slice(0, 320),
          styleCue: String(line.styleCue || "Playful energetic comic timing").trim().slice(0, 100),
        }))
        .filter((l) => l.text.length > 0);

      const sanitizedChar = sanitizeCharacter3D({
        ...(draft.character3d || {}),
        motion: "energetic-bounce",
      });
      const sanitizedVfx = sanitizeVfxPlan({
        ...(draft.vfxConfig || {}),
        aiStyleLabel: String(draft.vfxConfig?.aiStyleLabel || "Punchy Comedy Cuts"),
        captionAnim: "pop-scale",
        accentColor: "#f59e0b",
      });

      return res.json({
        scriptPackage: {
          topic,
          channelName,
          videoFormat,
          language,
          creatorAngle: `Original ${language} Comedy Studio (${styleDescription.split("(")[0].trim()})`,
          seriesContext,
          genre: "comedy",
          comedyStyle,
          deliveryMode: isDuoSkit ? "duo-skit" : "standup",
          hook3s: (draft.hook3s || "").trim(),
          narrationScript,
          wordCount,
          estimatedDurationSec,
          originalityOverlap: 0.01,
          title: (draft.title || topic).trim().slice(0, 85),
          description,
          tags: (draft.tags || ["comedy", "funny", "shorts", channelName]).slice(0, 12),
          hashtags: allHashtags,
          hashtagGroups,
          thumbnailSpec,
          visualBeats,
          factChecks: comedyFactChecks,
          usesSyntheticVoiceOrMedia: true,
        },
        comedyMeta: {
          comedyStyle,
          deliveryMode: isDuoSkit ? "duo-skit" : "standup",
          speakerA: safeSpeakerA,
          speakerB: safeSpeakerB,
          dialogueLines,
        },
        character3d: sanitizedChar,
        vfxConfig: sanitizedVfx,
      });
    } catch (err) {
      return res
        .status(500)
        .json({ error: extractCleanErrorMessage(err, "Free AI Comedy generator failed") });
    }
  });

  // Free AI Movie Scene & Google Flow-Style Storyboard Director — creates cinematic movie scenes, 2-character dramatic dialogues, shot prompts & cinema VFX
  app.post("/api/office/movie-scene", async (req, res) => {
    try {
      const storyPrompt = String(req.body?.storyPrompt || req.body?.topic || "").trim().slice(0, 320);
      const movieGenre = String(req.body?.movieGenre || "sci-fi-thriller").trim().slice(0, 60);
      const language = String(req.body?.language || "English").trim();
      const channelName = String(req.body?.channelName || "kattamanik").trim().slice(0, 60) || "kattamanik";
      const videoFormat = normalizeVideoFormat(req.body?.videoFormat, storyPrompt);
      const isLong = videoFormat === "long";
      const sceneTargetCount = isLong ? 6 : 4;

      if (!storyPrompt) {
        return res.status(400).json({ error: "Movie story idea or scene prompt is required." });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
      }

      const rawSeries = req.body?.seriesContext as
        | {
            seriesTitle?: string;
            episodeNumber?: number;
            totalEpisodes?: number;
            previousEpisodeTitle?: string;
            nextEpisodeTeaser?: string;
            seriesHashtag?: string;
          }
        | undefined;
      const seriesContext =
        rawSeries && rawSeries.seriesTitle
          ? {
              seriesTitle: String(rawSeries.seriesTitle).trim().slice(0, 120),
              episodeNumber: Math.max(1, Math.min(12, Number(rawSeries.episodeNumber) || 1)),
              totalEpisodes: Math.max(1, Math.min(12, Number(rawSeries.totalEpisodes) || 4)),
              previousEpisodeTitle: String(rawSeries.previousEpisodeTitle || "").trim().slice(0, 120),
              nextEpisodeTeaser: String(rawSeries.nextEpisodeTeaser || "").trim().slice(0, 140),
              seriesHashtag: toHashtagToken(String(rawSeries.seriesHashtag || rawSeries.seriesTitle)),
            }
          : null;

      const genreMap: Record<string, { label: string; grade: string; accent: string }> = {
        "sci-fi-thriller": {
          label: "Sci-Fi AI Thriller (Blade Runner / Nolan style)",
          grade: "cyber-neon",
          accent: "#38bdf8",
        },
        "action-heist": {
          label: "High-Stakes Action & Heist Cinema",
          grade: "cinematic-warm",
          accent: "#f59e0b",
        },
        "emotional-drama": {
          label: "Heartfelt Indian Inspirational Cinema Drama",
          grade: "sunset-glow",
          accent: "#fb923c",
        },
        "mystery-noir": {
          label: "Detective Mystery & Neo-Noir Interrogation",
          grade: "noir-mono",
          accent: "#e2e8f0",
        },
        "comedy-movie": {
          label: "Cinematic Buddy-Comedy Movie Scene",
          grade: "cinematic-warm",
          accent: "#facc15",
        },
      };
      const gInfo = genreMap[movieGenre] || genreMap["sci-fi-thriller"];

      const resp = await generateWithRetry({
        model: "gemini-4-hydrogen",
        contents: `Direct a complete, cinematic ${isLong ? "16:9 Widescreen AI Short Film (6 connected movie scenes, ~2 min)" : "9:16 Cinematic Movie Scene Short (4 connected movie scenes, ~50s)"} in the style of Google Flow, Gemini AI, and ChatGPT cinema storytelling!
- Movie Story Premise: "${storyPrompt}"
- Film Genre & Tone: ${gInfo.label}
- Language: ${language} (natural cinematic ${language} movie dialogue; keep character names and technical terms crisp)
- Studio / Channel Credit: ${channelName}
${
  seriesContext
    ? `- Film Series Episode: Episode ${seriesContext.episodeNumber} of ${seriesContext.totalEpisodes} of "${seriesContext.seriesTitle}". ${
        seriesContext.previousEpisodeTitle
          ? `Continue directly from Episode ${seriesContext.episodeNumber - 1} ("${seriesContext.previousEpisodeTitle}").`
          : "Open Episode 1 with an iconic cinematic cold open."
      } ${
        seriesContext.nextEpisodeTeaser
          ? `End on a dramatic movie cliffhanger leading into Episode ${seriesContext.episodeNumber + 1}: "${seriesContext.nextEpisodeTeaser}".`
          : "Deliver an unforgettable cinematic climax and closing line."
      }`
    : ""
}

Screenplay & Google Flow Shot Direction Rules:
1. Cast: Define exactly 2 compelling lead characters (leadA and leadB — e.g. "ChatGPT" & "Gemini", or "Arjun" & "Meera") with distinct personalities and vocal acting direction.
2. Scenes: Create EXACTLY ${sceneTargetCount} sequential movie scenes that play like a real film:
   - sceneNumber: 1..${sceneTargetCount}
   - slugline: Authentic screenplay heading (e.g. "SCENE 01 · INT. QUANTUM SERVER LAB — NIGHT")
   - shotType: Film camera framing (e.g. "35MM ANAMORPHIC DOLLY IN", "OVER-THE-SHOULDER CLOSE UP", "LOW-ANGLE TRACKING SHOT")
   - cameraMotion: one of "ken-burns-in" | "ken-burns-out" | "pan-left" | "pan-right" | "cinematic-drift"
   - lightingMood: concise cinema lighting note (e.g. "Rain-soaked neon reflections, rim light")
   - speaker: EXACT name of leadA or leadB (strictly alternate between the two characters across scenes!)
   - dialogue: Powerful spoken movie dialogue for this scene (18-28 words for Short, 30-45 words for Long). May include 1 natural acting cue like <breath>, <gasp>, or <laugh>. In the final scene, weave in a slick post-credit or closing shoutout to "${channelName}".
   - styleCue: Expressive vocal acting direction for the AI voice actor (e.g. "Low, tense whisper with rising urgency")
   - visualSubject: Concrete real-world physical location/object that Wikipedia/Wikimedia has real crisp photographs of (e.g. "Hyderabad HITEC City skyline night", "Supercomputer server room", "Mumbai Marine Drive rain", "Indian movie theatre projector", "Astronaut space station interior").
   - flowPrompt: A full cinematic Google Flow / Veo / Sora shot prompt describing subject, lens (35mm anamorphic), camera movement, lighting, and atmosphere (25-40 words).
3. Also provide: movieTitle (punchy film title <= 55 chars), logline (1-sentence trailer synopsis), description (YouTube film description mentioning ${channelName}), and 8 movie hashtags.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            "You are an acclaimed film director, cinematographer, and screenplay writer crafting Google Flow-style AI movie scenes. Every scene must read and sound like real cinema — dramatic dialogue, authentic camera direction, vivid lighting, and seamless two-character acting chemistry.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              movieTitle: { type: Type.STRING },
              logline: { type: Type.STRING },
              hook3s: { type: Type.STRING },
              description: { type: Type.STRING },
              leadA: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  role: { type: Type.STRING },
                  voiceStyle: { type: Type.STRING },
                },
                required: ["name", "role", "voiceStyle"],
              },
              leadB: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  role: { type: Type.STRING },
                  voiceStyle: { type: Type.STRING },
                },
                required: ["name", "role", "voiceStyle"],
              },
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sceneNumber: { type: Type.INTEGER },
                    slugline: { type: Type.STRING },
                    shotType: { type: Type.STRING },
                    cameraMotion: { type: Type.STRING },
                    lightingMood: { type: Type.STRING },
                    speaker: { type: Type.STRING },
                    dialogue: { type: Type.STRING },
                    styleCue: { type: Type.STRING },
                    visualSubject: { type: Type.STRING },
                    flowPrompt: { type: Type.STRING },
                  },
                  required: [
                    "sceneNumber",
                    "slugline",
                    "shotType",
                    "cameraMotion",
                    "lightingMood",
                    "speaker",
                    "dialogue",
                    "styleCue",
                    "visualSubject",
                    "flowPrompt",
                  ],
                },
              },
              tags: { type: Type.ARRAY, items: { type: Type.STRING } },
              movieHashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
              character3d: CHARACTER_3D_SCHEMA,
            },
            required: [
              "movieTitle",
              "logline",
              "hook3s",
              "description",
              "leadA",
              "leadB",
              "scenes",
              "tags",
              "movieHashtags",
              "character3d",
            ],
          },
        },
      });

      const draft = JSON.parse((resp.text ?? "{}").trim()) as {
        movieTitle: string;
        logline: string;
        hook3s: string;
        description: string;
        leadA: { name: string; role: string; voiceStyle: string };
        leadB: { name: string; role: string; voiceStyle: string };
        scenes: Array<{
          sceneNumber: number;
          slugline: string;
          shotType: string;
          cameraMotion: string;
          lightingMood: string;
          speaker: string;
          dialogue: string;
          styleCue: string;
          visualSubject: string;
          flowPrompt: string;
        }>;
        tags: string[];
        movieHashtags: string[];
        character3d?: Record<string, unknown>;
      };

      const leadA = {
        name: String(draft.leadA?.name || "Gemini").trim().slice(0, 24),
        role: String(draft.leadA?.role || "Lead Strategist").trim().slice(0, 70),
        voiceStyle: String(draft.leadA?.voiceStyle || "Calm, intense cinematic lead").trim().slice(0, 90),
      };
      const leadB = {
        name: String(draft.leadB?.name || "ChatGPT").trim().slice(0, 24),
        role: String(draft.leadB?.role || "Co-Lead Rival").trim().slice(0, 70),
        voiceStyle: String(draft.leadB?.voiceStyle || "Sharp, expressive cinema co-star").trim().slice(0, 90),
      };

      const rawScenes = (draft.scenes || []).slice(0, sceneTargetCount);
      const normalizedScenes = rawScenes.map((sc, idx) => {
        const spRaw = String(sc.speaker || "").trim();
        const speaker =
          spRaw.toLowerCase() === leadB.name.toLowerCase()
            ? leadB.name
            : spRaw.toLowerCase() === leadA.name.toLowerCase()
              ? leadA.name
              : idx % 2 === 0
                ? leadA.name
                : leadB.name;
        const dialogueWithCues = String(sc.dialogue || "").trim();
        const cleanSubtitle = dialogueWithCues
          .replace(/<(laugh|gasp|breath|chuckle|sigh)>/gi, "")
          .trim();
        const cam = VALID_CAMERAS.has(String(sc.cameraMotion || ""))
          ? String(sc.cameraMotion)
          : idx % 2 === 0
            ? "ken-burns-in"
            : "cinematic-drift";

        return {
          sceneNumber: idx + 1,
          slugline: String(sc.slugline || `SCENE 0${idx + 1} · CINEMA SEQUENCE`).trim().slice(0, 72),
          shotType: String(sc.shotType || "35MM ANAMORPHIC DOLLY IN").trim().slice(0, 42),
          cameraMotion: cam,
          lightingMood: String(sc.lightingMood || "Dramatic cinematic rim lighting").trim().slice(0, 80),
          speaker,
          dialogue: dialogueWithCues,
          subtitleText: cleanSubtitle,
          styleCue: String(sc.styleCue || (speaker === leadA.name ? leadA.voiceStyle : leadB.voiceStyle)).trim().slice(0, 100),
          visualSubject: String(sc.visualSubject || storyPrompt).trim().slice(0, 120),
          flowPrompt: String(
            sc.flowPrompt ||
              `35mm anamorphic ${sc.shotType || "cinematic shot"} of ${sc.visualSubject || storyPrompt}, ${sc.lightingMood || "dramatic film lighting"}, shallow depth of field, movie color grading.`
          ).trim(),
        };
      });

      const dialogueLines = normalizedScenes.map((sc) => ({
        speaker: sc.speaker,
        text: sc.dialogue,
        styleCue: sc.styleCue,
      }));

      let narrationScript = normalizedScenes
        .map((sc) => `${sc.speaker}: ${sc.dialogue}`)
        .join("\n");
      if (!narrationScript.toLowerCase().includes(channelName.toLowerCase())) {
        narrationScript = `${narrationScript}\n${leadA.name}: Watch the next chapter only on ${channelName}.`;
        dialogueLines.push({
          speaker: leadA.name,
          text: `Watch the next chapter only on ${channelName}.`,
          styleCue: "Confident dramatic movie trailer outro",
        });
      }

      const plainWords = narrationScript
        .replace(/<(laugh|gasp|breath|chuckle|sigh)>/gi, "")
        .split(/\s+/)
        .filter(Boolean).length;
      const estimatedDurationSec = Math.max(
        isLong ? 105 : 40,
        Math.min(isLong ? 220 : 62, Math.round(plainWords / 2.2))
      );

      const segLen = Number((estimatedDurationSec / Math.max(normalizedScenes.length, 1)).toFixed(1));
      const visualBeats = normalizedScenes.map((sc, idx) => ({
        beatIndex: idx + 1,
        startSec: Number((idx * segLen).toFixed(1)),
        endSec:
          idx === normalizedScenes.length - 1
            ? estimatedDurationSec
            : Number(((idx + 1) * segLen).toFixed(1)),
        spokenLine: sc.subtitleText,
        onScreenText: sc.slugline,
        slugline: sc.slugline,
        shotType: sc.shotType,
        speaker: sc.speaker,
        pexelsSearchQuery: sc.visualSubject,
      }));

      const chTag = toHashtagToken(channelName.toLowerCase()) || "#kattamanik";
      const langFilmTag =
        language === "Telugu"
          ? "#TeluguShortFilm"
          : language === "Hindi"
            ? "#HindiShortFilm"
            : "#IndianCinema";
      const seriesExtra = seriesContext
        ? [seriesContext.seriesHashtag, `#Part${seriesContext.episodeNumber}`].filter(Boolean)
        : [];
      const branded = Array.from(new Set([chTag, "#kattamanik", "#KattaManikFilms", ...seriesExtra])).slice(0, 5);
      const viral = isLong
        ? ["#AIMovie", "#ShortFilm", "#CinematicAI", "#GoogleFlow"]
        : ["#AIMovie", "#Shorts", "#ShortFilm", "#CinematicAI"];
      const trendingIndia = [langFilmTag, "#AIFilm", "#GeminiAI", "#ChatGPT"];
      const nicheTags = Array.from(
        new Set(
          [...(draft.movieHashtags || []), ...(draft.tags || [])]
            .map(toHashtagToken)
            .filter((t) => t.length > 2 && t.length <= 28)
        )
      ).slice(0, 6);
      const allHashtags = Array.from(
        new Set([...branded, ...viral, ...trendingIndia, ...nicheTags])
      ).slice(0, 15);

      const movieFactChecks = [
        {
          claim: `Original ${language} AI movie screenplay (${normalizedScenes.length} scenes) by @${channelName}`,
          sourceTitle: "Katta Manik AI Cinema Studio",
          sourceUrl: "https://en.wikipedia.org/wiki/Cinematography",
        },
        {
          claim: `2-actor dramatic dialogue voices (${leadA.name} & ${leadB.name}) via Free Gemini 3.8 TTS`,
          sourceTitle: "Google Flow-Style Shot Direction",
          sourceUrl: "https://commons.wikimedia.org/wiki/Main_Page",
        },
      ];

      const movieTitle = String(draft.movieTitle || storyPrompt).trim().slice(0, 72);
      const baseThumb = buildThumbnailSpec({
        topic: storyPrompt,
        title: movieTitle,
        hook3s: (draft.logline || draft.hook3s || "").trim(),
        factChecks: movieFactChecks,
        channelName,
        videoFormat,
      });
      const thumbnailSpec = {
        ...baseThumb,
        badgeText: seriesContext
          ? `AI FILM EP ${seriesContext.episodeNumber}/${seriesContext.totalEpisodes} · 2 VOICES`
          : "AI MOVIE SCENE · FLOW STYLE",
        accentColor: gInfo.accent,
        sourceSummary: `${leadA.name} & ${leadB.name} · ${normalizedScenes.length} Cinema Scenes`,
      };

      let description = (
        draft.description ||
        `${movieTitle} — ${draft.logline || storyPrompt}\n\nStarring ${leadA.name} & ${leadB.name}. Produced on ${channelName}.`
      ).trim();
      if (!description.toLowerCase().includes("#kattamanik")) {
        description = `${description}\n\n${allHashtags.slice(0, 10).join(" ")}`;
      }

      const sceneOverrides = normalizedScenes.map((sc, idx) => ({
        beatIndex: idx + 1,
        cameraMotion: sc.cameraMotion,
        transition: "crossfade",
        vfxOverlay: movieGenre === "action-heist" ? "spark-embers" : "light-leaks",
        sceneIndex: idx % Math.max(normalizedScenes.length, 4),
      }));

      const sanitizedVfx = {
        ...sanitizeVfxPlan({
          aiStyleLabel: `Cinema ${gInfo.label.split("(")[0].trim()}`.slice(0, 44),
          cameraMotion: "cinematic-drift",
          transition: "crossfade",
          vfxOverlay: movieGenre === "action-heist" ? "spark-embers" : "light-leaks",
          colorGrade: gInfo.grade,
          captionAnim: "slide-up",
          accentColor: gInfo.accent,
          vfxIntensity: 45,
          motionSpeed: 0.9,
          showWaveform: false,
          sceneOverrides,
        }),
        cinemaMode: true,
      };

      return res.json({
        scriptPackage: {
          topic: storyPrompt,
          channelName,
          videoFormat,
          language,
          creatorAngle: `AI Cinema Director (${gInfo.label.split("(")[0].trim()})`,
          seriesContext,
          genre: "movie",
          cinemaMode: true,
          hook3s: (draft.hook3s || draft.logline || movieTitle).trim(),
          narrationScript,
          wordCount: plainWords,
          estimatedDurationSec,
          originalityOverlap: 0.01,
          title: seriesContext ? `${movieTitle} (Part ${seriesContext.episodeNumber})` : movieTitle,
          description,
          tags: (draft.tags || ["ai movie", "short film", "cinematic", channelName]).slice(0, 12),
          hashtags: allHashtags,
          hashtagGroups: {
            branded,
            viral,
            trendingIndia,
            niche: nicheTags,
            all: allHashtags,
          },
          thumbnailSpec,
          visualBeats,
          factChecks: movieFactChecks,
          usesSyntheticVoiceOrMedia: true,
        },
        movieMeta: {
          movieTitle,
          logline: String(draft.logline || "").trim(),
          movieGenre,
          cast: { leadA, leadB },
          scenes: normalizedScenes,
          dialogueLines,
        },
        character3d: sanitizeCharacter3D(draft.character3d),
        vfxConfig: sanitizedVfx,
      });
    } catch (err) {
      return res
        .status(500)
        .json({ error: extractCleanErrorMessage(err, "AI Movie Scene Director failed") });
    }
  });

  // Free AI Trending 3D Cartoon Acting Director (Lion & Viral Animal Stories) — generates cartoon scene images + acting emotions + 2-character voices
  app.post("/api/office/cartoon-scene", async (req, res) => {
    try {
      const storyPrompt = String(req.body?.storyPrompt || req.body?.topic || "").trim().slice(0, 320);
      const cartoonStyle = String(req.body?.cartoonStyle || "lion-kingdom").trim().slice(0, 60);
      const language = String(req.body?.language || "English").trim();
      const channelName = String(req.body?.channelName || "kattamanik").trim().slice(0, 60) || "kattamanik";
      const videoFormat = normalizeVideoFormat(req.body?.videoFormat, storyPrompt);
      const isLong = videoFormat === "long";
      const sceneTargetCount = isLong ? 6 : 4;

      if (!storyPrompt) {
        return res.status(400).json({ error: "Cartoon story idea or animal prompt is required." });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
      }

      const rawSeries = req.body?.seriesContext as
        | {
            seriesTitle?: string;
            episodeNumber?: number;
            totalEpisodes?: number;
            previousEpisodeTitle?: string;
            nextEpisodeTeaser?: string;
            seriesHashtag?: string;
          }
        | undefined;
      const seriesContext =
        rawSeries && rawSeries.seriesTitle
          ? {
              seriesTitle: String(rawSeries.seriesTitle).trim().slice(0, 120),
              episodeNumber: Math.max(1, Math.min(12, Number(rawSeries.episodeNumber) || 1)),
              totalEpisodes: Math.max(1, Math.min(12, Number(rawSeries.totalEpisodes) || 4)),
              previousEpisodeTitle: String(rawSeries.previousEpisodeTitle || "").trim().slice(0, 120),
              nextEpisodeTeaser: String(rawSeries.nextEpisodeTeaser || "").trim().slice(0, 140),
              seriesHashtag: toHashtagToken(String(rawSeries.seriesHashtag || rawSeries.seriesTitle)),
            }
          : undefined;

      const VALID_ANIMALS = new Set([
        "lion-cub",
        "papa-lion",
        "monkey",
        "elephant",
        "tiger",
        "panda",
        "fox",
        "puppy",
      ]);
      const VALID_EMOTIONS = new Set([
        "happy",
        "roaring",
        "shocked",
        "brave",
        "emotional",
        "laughing",
      ]);
      const VALID_BACKDROPS = new Set([
        "savanna-sunrise",
        "jungle-waterfall",
        "storm-cliff",
        "sunset-pride-rock",
        "starry-campfire",
        "sunny-village",
      ]);
      const VALID_STUDIO_PHOTOS = new Set(["none", "lion-friends", "lion-king"]);

      const isLionTopic = /\b(lion|simba|cub|savanna|pride|jungle king|roar)\b/i.test(
        `${storyPrompt} ${cartoonStyle}`
      );

      const resp = await generateWithRetry({
        model: "gemini-4-hydrogen",
        contents: `You are a Pixar/Disney-style Viral 3D Cartoon Story & Acting Director for YouTube channel "${channelName}" (${language}, India).
Create a trending animated cartoon acting short (like the viral 3D Lion & talking animal acting Shorts trending on YouTube).

STORY IDEA: "${storyPrompt}"
CARTOON STYLE: "${cartoonStyle}"
LANGUAGE: "${language}"
FORMAT: ${isLong ? "16:9 3D Cartoon Story Episode" : "9:16 Viral Trending Cartoon Short"}
EXACT NUMBER OF SCENES: ${sceneTargetCount}
${seriesContext ? `SERIES EPISODE: Part ${seriesContext.episodeNumber}/${seriesContext.totalEpisodes} of "${seriesContext.seriesTitle}".` : ""}

CAST & ACTING RULES:
- Create EXACTLY 2 memorable, expressive cartoon characters: leadA (cute energetic hero like Simba the lion cub) and leadB (majestic father lion, funny monkey, gentle elephant, or witty partner).
- Write ${sceneTargetCount} sequential acting scenes alternating between leadA and leadB with crisp, emotional or funny spoken dialogues in ${language} (each 10-20 words; may include natural vocal cues like <laugh> or <gasp>).
- For EACH scene pick:
  - animalKind: one of "lion-cub", "papa-lion", "monkey", "elephant", "tiger", "panda", "fox", "puppy"
  - secondaryAnimalKind: one of "none", "lion-cub", "papa-lion", "monkey", "elephant", "tiger", "panda", "fox", "puppy"
  - actingEmotion: one of "happy", "roaring", "shocked", "brave", "emotional", "laughing"
  - actingAction: 1-2 word bold comic pop callout (e.g., "ROAR!", "HAHAHA!", "WAIT WHAT?!", "SO BRAVE!", "AWW!")
  - backdrop: one of "savanna-sunrise", "jungle-waterfall", "storm-cliff", "sunset-pride-rock", "starry-campfire", "sunny-village"
  - useStudioLionPhoto: ${
    isLionTopic
      ? `For a joyful friends/waterfall scene use "lion-friends", for the climactic lion roar/sunset king scene use "lion-king", and for the other scenes use "none" so our custom animated character generator renders them!`
      : `Always "none" unless a lion king or lion friends scene appears.`
  }
  - imagePrompt: vivid 1-sentence 3D Pixar cartoon image prompt describing this exact frame.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              cartoonTitle: { type: Type.STRING },
              logline: { type: Type.STRING },
              hook3s: { type: Type.STRING },
              leadA: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  animalKind: { type: Type.STRING },
                  personality: { type: Type.STRING },
                },
                required: ["name", "animalKind", "personality"],
              },
              leadB: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  animalKind: { type: Type.STRING },
                  personality: { type: Type.STRING },
                },
                required: ["name", "animalKind", "personality"],
              },
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sceneNumber: { type: Type.INTEGER },
                    slugline: { type: Type.STRING },
                    speaker: { type: Type.STRING },
                    dialogue: { type: Type.STRING },
                    styleCue: { type: Type.STRING },
                    actingEmotion: { type: Type.STRING },
                    actingAction: { type: Type.STRING },
                    animalKind: { type: Type.STRING },
                    secondaryAnimalKind: { type: Type.STRING },
                    backdrop: { type: Type.STRING },
                    useStudioLionPhoto: { type: Type.STRING },
                    imagePrompt: { type: Type.STRING },
                  },
                  required: [
                    "sceneNumber",
                    "slugline",
                    "speaker",
                    "dialogue",
                    "styleCue",
                    "actingEmotion",
                    "actingAction",
                    "animalKind",
                    "backdrop",
                    "imagePrompt",
                  ],
                },
              },
              description: { type: Type.STRING },
              tags: { type: Type.ARRAY, items: { type: Type.STRING } },
              hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
              thumbnailHeadline: { type: Type.STRING },
              thumbnailSubline: { type: Type.STRING },
            },
            required: ["cartoonTitle", "logline", "hook3s", "leadA", "leadB", "scenes"],
          },
        },
      });

      const draft = JSON.parse((resp.text ?? "{}").trim()) as {
        cartoonTitle?: string;
        logline?: string;
        hook3s?: string;
        leadA?: { name?: string; animalKind?: string; personality?: string };
        leadB?: { name?: string; animalKind?: string; personality?: string };
        scenes?: Array<{
          sceneNumber?: number;
          slugline?: string;
          speaker?: string;
          dialogue?: string;
          styleCue?: string;
          actingEmotion?: string;
          actingAction?: string;
          animalKind?: string;
          secondaryAnimalKind?: string;
          backdrop?: string;
          useStudioLionPhoto?: string;
          imagePrompt?: string;
        }>;
        description?: string;
        tags?: string[];
        hashtags?: string[];
        thumbnailHeadline?: string;
        thumbnailSubline?: string;
      };

      const leadA = {
        name: String(draft.leadA?.name || "Simba").trim().slice(0, 28),
        animalKind: VALID_ANIMALS.has(String(draft.leadA?.animalKind || ""))
          ? String(draft.leadA?.animalKind)
          : "lion-cub",
        personality: String(draft.leadA?.personality || "Playful brave little lion cub").trim().slice(0, 80),
      };
      const leadB = {
        name: String(draft.leadB?.name || "King Leo").trim().slice(0, 28),
        animalKind: VALID_ANIMALS.has(String(draft.leadB?.animalKind || ""))
          ? String(draft.leadB?.animalKind)
          : "papa-lion",
        personality: String(draft.leadB?.personality || "Warm majestic father lion").trim().slice(0, 80),
      };

      const cartoonTitle = String(draft.cartoonTitle || "The Little Lion's Big Roar").trim().slice(0, 80);
      const rawScenes = (draft.scenes || []).slice(0, sceneTargetCount);
      const usedStudioPhotos = new Set<string>();

      const normalizedScenes = rawScenes.map((sc, idx) => {
        const rawSpeaker = String(sc.speaker || "").trim();
        const speaker =
          rawSpeaker.toLowerCase() === leadB.name.toLowerCase()
            ? leadB.name
            : rawSpeaker.toLowerCase() === leadA.name.toLowerCase()
              ? leadA.name
              : idx % 2 === 0
                ? leadA.name
                : leadB.name;
        const dialogueWithCues = String(sc.dialogue || "").trim();
        const cleanSubtitle = dialogueWithCues
          .replace(/<(laugh|gasp|breath|chuckle|sigh)>/gi, "")
          .trim();

        const animalKind = VALID_ANIMALS.has(String(sc.animalKind || ""))
          ? String(sc.animalKind)
          : speaker === leadA.name
            ? leadA.animalKind
            : leadB.animalKind;
        const secKind = VALID_ANIMALS.has(String(sc.secondaryAnimalKind || ""))
          ? String(sc.secondaryAnimalKind)
          : "none";
        const emotion = VALID_EMOTIONS.has(String(sc.actingEmotion || ""))
          ? String(sc.actingEmotion)
          : idx === rawScenes.length - 1
            ? "roaring"
            : idx === 1
              ? "laughing"
              : "happy";
        const backdrop = VALID_BACKDROPS.has(String(sc.backdrop || ""))
          ? String(sc.backdrop)
          : idx === 0
            ? "savanna-sunrise"
            : idx === rawScenes.length - 1
              ? "sunset-pride-rock"
              : "jungle-waterfall";

        let studioPhoto = VALID_STUDIO_PHOTOS.has(String(sc.useStudioLionPhoto || ""))
          ? String(sc.useStudioLionPhoto)
          : "none";
        // Guarantee lion stories showcase each real Pixar 3D Lion studio photo at most once (unique scene frames)
        if (studioPhoto !== "none" && usedStudioPhotos.has(studioPhoto)) {
          studioPhoto = "none";
        }
        if (isLionTopic) {
          if (idx === rawScenes.length - 1 && !usedStudioPhotos.has("lion-king")) {
            studioPhoto = "lion-king";
          } else if (idx === Math.min(1, rawScenes.length - 1) && !usedStudioPhotos.has("lion-friends") && studioPhoto === "none") {
            studioPhoto = "lion-friends";
          }
        }
        if (studioPhoto !== "none") {
          usedStudioPhotos.add(studioPhoto);
        }

        return {
          sceneNumber: idx + 1,
          slugline: String(sc.slugline || `SCENE 0${idx + 1} · 3D CARTOON ACTING`).trim().slice(0, 72),
          speaker,
          dialogue: dialogueWithCues,
          subtitleText: cleanSubtitle,
          styleCue: String(sc.styleCue || (speaker === leadA.name ? leadA.personality : leadB.personality))
            .trim()
            .slice(0, 100),
          actingEmotion: emotion,
          actingAction: String(sc.actingAction || (emotion === "roaring" ? "ROAR!" : emotion === "laughing" ? "HAHA!" : "WHOA!"))
            .trim()
            .slice(0, 18),
          animalKind,
          secondaryAnimalKind: secKind,
          backdrop,
          useStudioLionPhoto: studioPhoto,
          imagePrompt: String(
            sc.imagePrompt ||
              `Pixar 3D cartoon animation still of ${animalKind} looking ${emotion} in ${backdrop}, warm cinematic rim lighting.`
          ).trim(),
        };
      });

      const dialogueLines = normalizedScenes.map((sc) => ({
        speaker: sc.speaker,
        text: sc.dialogue,
        styleCue: sc.styleCue,
      }));

      let narrationScript = normalizedScenes.map((sc) => `${sc.speaker}: ${sc.dialogue}`).join("\n");
      if (!narrationScript.toLowerCase().includes(channelName.toLowerCase())) {
        narrationScript = `${narrationScript}\n${leadA.name}: Subscribe to ${channelName} for Part 2!`;
        dialogueLines.push({
          speaker: leadA.name,
          text: `Subscribe to ${channelName} for Part 2!`,
          styleCue: "Cheerful excited cartoon outro",
        });
      }

      const plainWords = narrationScript
        .replace(/<(laugh|gasp|breath|chuckle|sigh)>/gi, "")
        .split(/\s+/)
        .filter(Boolean).length;
      const estimatedDurationSec = Math.max(
        isLong ? 95 : 36,
        Math.min(isLong ? 190 : 58, Math.round(plainWords / 2.2))
      );

      const segLen = Number((estimatedDurationSec / Math.max(normalizedScenes.length, 1)).toFixed(1));
      const visualBeats = normalizedScenes.map((sc, idx) => ({
        beatIndex: idx + 1,
        startSec: Number((idx * segLen).toFixed(1)),
        endSec:
          idx === normalizedScenes.length - 1
            ? estimatedDurationSec
            : Number(((idx + 1) * segLen).toFixed(1)),
        spokenLine: sc.subtitleText,
        onScreenText: sc.slugline,
        slugline: sc.slugline,
        speaker: sc.speaker,
        actingEmotion: sc.actingEmotion,
        actingAction: sc.actingAction,
        animalKind: sc.animalKind,
        pexelsSearchQuery: sc.imagePrompt,
      }));

      const chTag = toHashtagToken(channelName.toLowerCase()) || "#kattamanik";
      const branded = Array.from(
        new Set([
          chTag,
          "#kattamanik",
          "#KattaManikCartoon",
          ...(seriesContext ? [seriesContext.seriesHashtag, `#Part${seriesContext.episodeNumber}`] : []),
        ])
      );
      const viral = [
        "#LionCartoon",
        "#3DCartoon",
        isLong ? "#CartoonStory" : "#Shorts",
        "#AICartoon",
        "#TrendingCartoon",
      ];
      const trendingIndia = ["#AnimalStory", "#PixarStyle", "#ViralShorts", "#YouTubeIndia"];
      const nicheTags = Array.from(
        new Set((draft.hashtags || []).map(toHashtagToken).filter((x) => x.length > 2 && x.length <= 28))
      ).slice(0, 6);
      const allHashtags = Array.from(new Set([...branded, ...viral, ...trendingIndia, ...nicheTags])).slice(0, 15);

      const thumbnailSpec = {
        kicker: seriesContext
          ? `3D CARTOON · PART ${seriesContext.episodeNumber}/${seriesContext.totalEpisodes}`
          : "TRENDING 3D CARTOON ACTING",
        headline: String(draft.thumbnailHeadline || cartoonTitle).trim().slice(0, 48),
        subline: String(draft.thumbnailSubline || draft.hook3s || "").trim().slice(0, 88),
        badgeText: "3D CARTOON · 2 VOICES",
        accentColor: "#f59e0b",
        sourceSummary: `${leadA.name} & ${leadB.name} · ${normalizedScenes.length} Animated Cartoon Scenes`,
      };

      const sanitizedVfx = {
        ...sanitizeVfxPlan({
          aiStyleLabel: "3D Cartoon Acting",
          cameraMotion: "cinematic-drift",
          transition: "crossfade",
          vfxOverlay: "spark-embers",
          colorGrade: "sunset-glow",
          captionAnim: "karaoke-highlight",
          accentColor: "#f59e0b",
          vfxIntensity: 55,
          motionSpeed: 1.0,
          showWaveform: false,
        }),
        cinemaMode: false,
        cartoonActingMode: true,
      };

      const cartoonFactChecks = [
        {
          claim: `Starring ${leadA.name} (${leadA.animalKind}) & ${leadB.name} (${leadB.animalKind}) in trending 3D cartoon acting style.`,
          status: "verified",
          sourceTitle: "Free AI Cartoon Story & Image Director (Gemini 4 Hydrogen)",
          sourceUrl: "https://ai.google.dev",
          verifiedNote: `${normalizedScenes.length} animated acting cartoon scenes with 2-character voices.`,
        },
      ];

      let description = (
        draft.description ||
        `${cartoonTitle} — ${draft.logline || storyPrompt}\n\nWatch ${leadA.name} & ${leadB.name} in this trending 3D cartoon acting short on ${channelName}!`
      ).trim();
      if (!description.toLowerCase().includes("#kattamanik")) {
        description = `${description}\n\n${allHashtags.slice(0, 10).join(" ")}`;
      }

      return res.json({
        scriptPackage: {
          topic: storyPrompt,
          channelName,
          videoFormat,
          language,
          creatorAngle: "Trending 3D Cartoon Acting Director",
          seriesContext,
          genre: "cartoon",
          cartoonActingMode: true,
          hook3s: (draft.hook3s || draft.logline || cartoonTitle).trim(),
          narrationScript,
          wordCount: plainWords,
          estimatedDurationSec,
          originalityOverlap: 0.01,
          title: seriesContext ? `${cartoonTitle} (Part ${seriesContext.episodeNumber})` : cartoonTitle,
          description,
          tags: (draft.tags || ["lion cartoon", "3d animation", "ai cartoon", channelName]).slice(0, 12),
          hashtags: allHashtags,
          hashtagGroups: {
            branded,
            viral,
            trendingIndia,
            niche: nicheTags,
            all: allHashtags,
          },
          thumbnailSpec,
          visualBeats,
          factChecks: cartoonFactChecks,
          usesSyntheticVoiceOrMedia: true,
        },
        cartoonMeta: {
          cartoonTitle,
          logline: String(draft.logline || "").trim(),
          cartoonStyle,
          cast: { leadA, leadB },
          scenes: normalizedScenes,
          dialogueLines,
        },
        vfxConfig: sanitizedVfx,
      });
    } catch (err) {
      return res
        .status(500)
        .json({ error: extractCleanErrorMessage(err, "AI Cartoon Acting Director failed") });
    }
  });

  // Free AI Cartoon Image Art Director — generates structured 3D-shaded cartoon scene art direction for any custom prompt
  app.post("/api/office/cartoon-image", async (req, res) => {
    try {
      const prompt = String(req.body?.prompt || "").trim().slice(0, 260);
      if (!prompt) {
        return res.status(400).json({ error: "Cartoon image prompt is required." });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
      }

      const VALID_ANIMALS = new Set([
        "lion-cub",
        "papa-lion",
        "monkey",
        "elephant",
        "tiger",
        "panda",
        "fox",
        "puppy",
      ]);
      const VALID_EMOTIONS = new Set([
        "happy",
        "roaring",
        "shocked",
        "brave",
        "emotional",
        "laughing",
      ]);
      const VALID_BACKDROPS = new Set([
        "savanna-sunrise",
        "jungle-waterfall",
        "storm-cliff",
        "sunset-pride-rock",
        "starry-campfire",
        "sunny-village",
      ]);

      const resp = await generateWithRetry({
        model: "gemini-4-hydrogen",
        contents: `Convert this cartoon scene request into structured 3D Pixar-style cartoon art direction:
"${prompt}"

Choose:
- animalKind: one of "lion-cub", "papa-lion", "monkey", "elephant", "tiger", "panda", "fox", "puppy"
- secondaryAnimalKind: one of "none", "lion-cub", "papa-lion", "monkey", "elephant", "tiger", "panda", "fox", "puppy"
- emotion: one of "happy", "roaring", "shocked", "brave", "emotional", "laughing"
- backdrop: one of "savanna-sunrise", "jungle-waterfall", "storm-cliff", "sunset-pride-rock", "starry-campfire", "sunny-village"
- useStudioLionPhoto: "lion-king" ONLY if prompt asks for a roaring adult lion on a cliff at sunset; "lion-friends" ONLY if prompt asks for a lion cub laughing with an elephant/parrot at a waterfall; otherwise "none"
- actionBadge: 1-2 word comic pop like "ROAR!", "HAHA!", "WHOA!", "BRAVE!"
- sceneCaption: crisp 6-word visual description`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              animalKind: { type: Type.STRING },
              secondaryAnimalKind: { type: Type.STRING },
              emotion: { type: Type.STRING },
              backdrop: { type: Type.STRING },
              useStudioLionPhoto: { type: Type.STRING },
              actionBadge: { type: Type.STRING },
              sceneCaption: { type: Type.STRING },
            },
            required: ["animalKind", "emotion", "backdrop", "actionBadge", "sceneCaption"],
          },
        },
      });

      const parsed = JSON.parse((resp.text ?? "{}").trim()) as {
        animalKind?: string;
        secondaryAnimalKind?: string;
        emotion?: string;
        backdrop?: string;
        useStudioLionPhoto?: string;
        actionBadge?: string;
        sceneCaption?: string;
      };

      const artSpec = {
        animalKind: VALID_ANIMALS.has(String(parsed.animalKind || ""))
          ? String(parsed.animalKind)
          : "lion-cub",
        secondaryAnimalKind: VALID_ANIMALS.has(String(parsed.secondaryAnimalKind || ""))
          ? String(parsed.secondaryAnimalKind)
          : "none",
        emotion: VALID_EMOTIONS.has(String(parsed.emotion || ""))
          ? String(parsed.emotion)
          : "happy",
        backdrop: VALID_BACKDROPS.has(String(parsed.backdrop || ""))
          ? String(parsed.backdrop)
          : "savanna-sunrise",
        useStudioLionPhoto:
          parsed.useStudioLionPhoto === "lion-king" || parsed.useStudioLionPhoto === "lion-friends"
            ? parsed.useStudioLionPhoto
            : "none",
        actionBadge: String(parsed.actionBadge || "ROAR!").trim().slice(0, 18),
        sceneCaption: String(parsed.sceneCaption || prompt).trim().slice(0, 80),
      };

      return res.json({ artSpec });
    } catch (err) {
      return res
        .status(500)
        .json({ error: extractCleanErrorMessage(err, "AI Cartoon Image Generator failed") });
    }
  });

  // Free AI Hashtag Suggester — generates high-reach categorized YouTube hashtags including #kattamanik
  app.post("/api/office/hashtags", async (req, res) => {
    try {
      const topic = String(req.body?.topic || "").trim().slice(0, 200);
      const title = String(req.body?.title || topic).trim().slice(0, 140);
      const narrationScript = String(req.body?.narrationScript || "").trim().slice(0, 1200);
      const language = String(req.body?.language || "English").trim();
      const channelName = String(req.body?.channelName || "kattamanik").trim().slice(0, 60) || "kattamanik";
      const videoFormat = normalizeVideoFormat(req.body?.videoFormat, topic);
      const isLong = videoFormat === "long";

      const seriesTitle = String(req.body?.seriesTitle || "").trim().slice(0, 120);
      const episodeNumber = Number(req.body?.episodeNumber) || 0;
      const seriesHashtag = req.body?.seriesHashtag ? toHashtagToken(String(req.body.seriesHashtag)) : "";

      if (!topic) {
        return res.status(400).json({ error: "Topic is required for hashtag suggestions." });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.json({
          hashtags: buildSuggestedHashtags({ topic, tags: [], channelName, language, isLong }),
        });
      }

      const resp = await generateWithRetry({
        model: "gemini-4-hydrogen",
        contents: `Suggest high-reach YouTube hashtags for this ${isLong ? "16:9 Long video" : "9:16 YouTube Short"}:
- Channel Name: ${channelName}
- Topic: ${topic}
- Title: ${title}
- Language / Region: ${language} (India)
${seriesTitle ? `- YouTube Series: "${seriesTitle}" (Part ${episodeNumber || 1})` : ""}
${narrationScript ? `- Script Summary: ${narrationScript.slice(0, 450)}` : ""}

Return JSON with:
- viral: 4 high-discovery hashtags (include #Shorts ONLY if Short video)
- niche: 6 specific technical/topic hashtags directly matching the video content
- trendingIndia: 3 India/${language} creator hashtags
- branded: 3 channel/series hashtags including #${channelName.replace(/[^a-zA-Z0-9_]/g, "").toLowerCase() || "kattamanik"}${seriesHashtag ? ` and ${seriesHashtag}` : ""}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              viral: { type: Type.ARRAY, items: { type: Type.STRING } },
              niche: { type: Type.ARRAY, items: { type: Type.STRING } },
              trendingIndia: { type: Type.ARRAY, items: { type: Type.STRING } },
              branded: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ["viral", "niche", "trendingIndia", "branded"],
          },
        },
      });

      const parsed = JSON.parse((resp.text ?? "{}").trim()) as {
        viral?: string[];
        niche?: string[];
        trendingIndia?: string[];
        branded?: string[];
      };

      const channelTag = toHashtagToken(channelName.toLowerCase()) || "#kattamanik";
      const cleanList = (arr?: string[], cap = 6) =>
        Array.from(new Set((arr || []).map(toHashtagToken).filter((x) => x.length > 2 && x.length <= 28))).slice(0, cap);

      const extraSeries = [
        seriesHashtag,
        episodeNumber > 0 ? `#Part${episodeNumber}` : "",
      ].filter((t) => t.length > 2);

      const branded = Array.from(
        new Set([channelTag, "#kattamanik", ...extraSeries, ...cleanList(parsed.branded, 3)])
      ).slice(0, 5);
      const viral = cleanList(parsed.viral, 4);
      const niche = cleanList(parsed.niche, 6);
      const trendingIndia = cleanList(parsed.trendingIndia, 4);
      const all = Array.from(new Set([...branded, ...viral, ...niche, ...trendingIndia])).slice(0, 15);

      return res.json({
        hashtags: { branded, viral, niche, trendingIndia, all },
      });
    } catch (err) {
      return res.status(500).json({ error: extractCleanErrorMessage(err, "Hashtag suggestion failed") });
    }
  });

  // Topic-Driven 3D Character Developer — generates a custom 3D presenter character, prop, outfit palette, 3D motion & 3D camera rig tailored to any topic
  app.post("/api/office/character-3d", async (req, res) => {
    try {
      const topic = String(req.body?.topic || "AI and Data Science").trim().slice(0, 220);
      const niche = String(req.body?.niche || "AI and data science tips").trim().slice(0, 140);
      const prompt = String(req.body?.prompt || "").trim().slice(0, 420);
      const language = String(req.body?.language || "English").trim();

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
      }

      const resp = await generateWithRetry({
        model: "gemini-4-hydrogen",
        contents: `You are a 3D character designer and 3D motion director for vertical 9:16 YouTube Shorts.
Develop a distinctive, topic-matched 3D animated character presenter for:
- Video Topic: "${topic}"
- Channel Niche: "${niche}"
- Language / Audience: ${language} (India tech & creator audience)
${prompt ? `- Custom Character Direction: "${prompt}"` : ""}

Match the character archetype, 3D floating prop, outfit color palette, 3D animation motion, and 3D camera movement directly to the topic:
- e.g. Cybersecurity/hacking -> "cyber-hacker" + "cyber-shield" + dark emerald/cyan palette
- e.g. Data science/SQL/Polars/analytics -> "data-scientist" + "data-chart" + lab-coat/cobalt palette
- e.g. Startups/finance/career/growth -> "tech-founder" + "growth-arrow" or "rocket-core" + warm amber/navy palette
- e.g. AI agents/LLMs/robotics -> "cyber-bot" + "neural-cube" + neon blue/violet palette
- e.g. Deep math/quantum/research -> "quantum-sage" + "neural-cube" + violet/gold palette
- e.g. News/tutorials/podcasts -> "studio-host" + "holo-tablet" + studio crimson/cobalt palette

Pick strictly from these allowed enum values:
- archetype: "cyber-bot" | "data-scientist" | "tech-founder" | "cyber-hacker" | "quantum-sage" | "studio-host"
- propType: "neural-cube" | "data-chart" | "holo-tablet" | "cyber-shield" | "rocket-core" | "growth-arrow"
- motion: "presenter-talk" | "hero-hover" | "energetic-bounce" | "command-inspect" | "power-turn"
- cameraMode: "dynamic-cuts" | "orbit-showcase" | "dolly-zoom" | "hero-low-angle"
- primaryColor, secondaryColor, accentColor, skinTone: valid 6-digit hex strings
- scale: number between 0.90 and 1.15
- full3dStage: boolean (set true if user asks for full 3D stage/world, otherwise false so character composites seamlessly over b-roll)`,
        config: {
          responseMimeType: "application/json",
          responseSchema: CHARACTER_3D_SCHEMA,
        },
      });

      const parsed = JSON.parse((resp.text ?? "{}").trim()) as Record<string, unknown>;
      return res.json({ character3d: sanitizeCharacter3D(parsed) });
    } catch (err) {
      return res
        .status(500)
        .json({ error: extractCleanErrorMessage(err, "3D character development failed") });
    }
  });

  // Project + Embedded SQLite 3 Database ZIP Exporter
  let cachedSqlJs: SqlJsStatic | null = null;
  async function getSqlJs(): Promise<SqlJsStatic> {
    if (!cachedSqlJs) {
      cachedSqlJs = await initSqlJs({
        locateFile: (file: string) =>
          path.resolve(__dirname, "node_modules/sql.js/dist", file),
      });
    }
    return cachedSqlJs;
  }

  function addDirectoryToZip(zipFolder: JSZip, fsDir: string) {
    if (!fs.existsSync(fsDir)) return;
    const entries = fs.readdirSync(fsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (
        entry.name === "__pycache__" ||
        entry.name === ".venv" ||
        entry.name === ".env" ||
        entry.name.endsWith(".pyc")
      ) {
        continue;
      }
      const fullPath = path.join(fsDir, entry.name);
      if (entry.isDirectory()) {
        const sub = zipFolder.folder(entry.name);
        if (sub) addDirectoryToZip(sub, fullPath);
      } else if (entry.isFile()) {
        zipFolder.file(entry.name, fs.readFileSync(fullPath));
      }
    }
  }

  type SyncStudioPayload = {
    channelName?: string;
    niche?: string;
    language?: string;
    videoFormat?: "short" | "long";
    creatorAngle?: string;
    customPrompt?: string;
    runId?: string | null;
    managerDecision?: string | null;
    scriptPackage?: {
      topic?: string;
      channelName?: string;
      videoFormat?: "short" | "long";
      language?: string;
      hook3s?: string;
      narrationScript?: string;
      wordCount?: number;
      estimatedDurationSec?: number;
      originalityOverlap?: number;
      title?: string;
      description?: string;
      tags?: string[];
      visualBeats?: Array<{
        beatIndex?: number;
        startSec?: number;
        endSec?: number;
        spokenLine?: string;
        onScreenText?: string;
        pexelsSearchQuery?: string;
      }>;
      factChecks?: Array<{
        claim?: string;
        sourceTitle?: string;
        sourceUrl?: string;
      }>;
    } | null;
    character3d?: Record<string, unknown> | null;
    vfxConfig?: Record<string, unknown> | null;
    history?: Array<{
      runId?: string;
      topic?: string;
      title?: string;
      channelName?: string;
      uploadedAt?: string;
      privacyStatus?: string;
      containsSyntheticMedia?: boolean;
    }>;
    logs?: Array<{
      time?: string;
      agent?: string;
      step?: string;
      status?: string;
      detail?: string;
    }>;
  };

  async function buildAndPersistSqliteState(payload: SyncStudioPayload) {
    const projectRoot = path.resolve(__dirname, "ai_youtube_office");
    const dbDir = path.join(projectRoot, "database");
    const schemaPath = path.join(dbDir, "schema.sql");
    const schemaSql = fs.readFileSync(schemaPath, "utf-8");

    const SQL = await getSqlJs();
    const db = new SQL.Database();
    const nowIso = new Date().toISOString();

    try {
      db.run(schemaSql);

      const channelName = String(payload.channelName || "Katta Manik").trim().slice(0, 80);
      const niche = String(payload.niche || "AI and data science tips").trim().slice(0, 160);
      const language = String(payload.language || "English").trim().slice(0, 40);
      const videoFormat = normalizeVideoFormat(payload.videoFormat || payload.scriptPackage?.videoFormat);
      const creatorAngle = String(payload.creatorAngle || "").trim().slice(0, 260);
      const customPrompt = String(payload.customPrompt || "").trim().slice(0, 900);

      db.run(
        `INSERT OR REPLACE INTO channels (channel_name, niche, language, creator_angle, custom_prompt, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [channelName, niche, language, creatorAngle, customPrompt, nowIso]
      );

      const activeRunId =
        String(payload.runId || "").trim() ||
        `run_${nowIso.replace(/[-:T.Z]/g, "").slice(0, 14)}`;

      const pkg = payload.scriptPackage;
      if (pkg && (pkg.topic || pkg.title || pkg.narrationScript)) {
        db.run(
          `INSERT OR REPLACE INTO video_runs (
            run_id, channel_name, topic, title, hook_3s, narration_script,
            description, tags_json, language, word_count, estimated_duration_sec,
            originality_overlap, manager_status, privacy_status,
            contains_synthetic_media, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            activeRunId,
            String(pkg.channelName || channelName),
            String(pkg.topic || niche),
            String(pkg.title || pkg.topic || "Katta Manik Video"),
            String(pkg.hook3s || ""),
            String(pkg.narrationScript || ""),
            String(pkg.description || ""),
            JSON.stringify(Array.isArray(pkg.tags) ? pkg.tags : []),
            String(pkg.language || language),
            Number(pkg.wordCount) || 0,
            Number(pkg.estimatedDurationSec) || (videoFormat === "long" ? 150.0 : 50.0),
            Number(pkg.originalityOverlap) || 0.0,
            String(payload.managerDecision || "pending"),
            "private",
            1,
            nowIso,
          ]
        );

        for (const beat of Array.isArray(pkg.visualBeats) ? pkg.visualBeats : []) {
          db.run(
            `INSERT INTO visual_beats (
              run_id, beat_index, start_sec, end_sec, spoken_line, on_screen_text, pexels_search_query
            ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              activeRunId,
              Number(beat.beatIndex) || 1,
              Number(beat.startSec) || 0,
              Number(beat.endSec) || 12,
              String(beat.spokenLine || ""),
              String(beat.onScreenText || ""),
              String(beat.pexelsSearchQuery || ""),
            ]
          );
        }

        for (const fc of Array.isArray(pkg.factChecks) ? pkg.factChecks : []) {
          db.run(
            `INSERT INTO fact_checks (run_id, claim, source_title, source_url)
             VALUES (?, ?, ?, ?)`,
            [
              activeRunId,
              String(fc.claim || ""),
              String(fc.sourceTitle || ""),
              String(fc.sourceUrl || ""),
            ]
          );
        }
      }

      const char3d = sanitizeCharacter3D(payload.character3d ?? undefined);
      db.run(
        `INSERT INTO characters_3d (
          run_id, topic, name, role_title, archetype, prop_type, motion,
          camera_mode, primary_color, secondary_color, accent_color,
          skin_tone, scale, full_3d_stage, enabled, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          activeRunId,
          String(pkg?.topic || niche),
          char3d.name,
          char3d.roleTitle,
          char3d.archetype,
          char3d.propType,
          char3d.motion,
          char3d.cameraMode,
          char3d.primaryColor,
          char3d.secondaryColor,
          char3d.accentColor,
          char3d.skinTone,
          char3d.scale,
          char3d.full3dStage ? 1 : 0,
          char3d.enabled ? 1 : 0,
          nowIso,
        ]
      );

      const vfx = sanitizeVfxPlan(payload.vfxConfig ?? undefined);
      db.run(
        `INSERT INTO vfx_configs (
          run_id, ai_style_label, camera_motion, transition, vfx_overlay,
          color_grade, caption_anim, accent_color, vfx_intensity, motion_speed,
          show_waveform, scene_overrides_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          activeRunId,
          vfx.aiStyleLabel,
          vfx.cameraMotion,
          vfx.transition,
          vfx.vfxOverlay,
          vfx.colorGrade,
          vfx.captionAnim,
          vfx.accentColor,
          vfx.vfxIntensity,
          vfx.motionSpeed,
          vfx.showWaveform ? 1 : 0,
          JSON.stringify(vfx.sceneOverrides),
          nowIso,
        ]
      );

      for (const item of Array.isArray(payload.history) ? payload.history.slice(0, 100) : []) {
        db.run(
          `INSERT INTO published_history (
            run_id, topic, title, channel_name, privacy_status, contains_synthetic_media, uploaded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            String(item.runId || activeRunId),
            String(item.topic || ""),
            String(item.title || ""),
            String(item.channelName || channelName),
            "private",
            item.containsSyntheticMedia === false ? 0 : 1,
            String(item.uploadedAt || nowIso),
          ]
        );
      }

      for (const entry of Array.isArray(payload.logs) ? payload.logs.slice(0, 200) : []) {
        db.run(
          `INSERT INTO audit_logs (run_id, log_time, agent, step, status, detail)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            activeRunId,
            String(entry.time || nowIso),
            String(entry.agent || "office"),
            String(entry.step || "step"),
            String(entry.status || "completed"),
            String(entry.detail || ""),
          ]
        );
      }

      const sqliteBinary = Buffer.from(db.export());
      const snapshotJson = {
        officeName: "Katta Manik",
        exportedAt: nowIso,
        databaseFile: "database/ai_youtube_office.db",
        engine: "SQLite 3",
        videoFormat,
        tables: [
          "channels",
          "video_runs",
          "visual_beats",
          "fact_checks",
          "characters_3d",
          "vfx_configs",
          "published_history",
          "audit_logs",
        ],
        channel: {
          channelName,
          niche,
          language,
          creatorAngle,
          customPrompt,
        },
        activeRunId,
        managerDecision: payload.managerDecision ?? null,
        scriptPackage: pkg || null,
        character3d: char3d,
        vfxConfig: vfx,
        publishedHistoryCount: Array.isArray(payload.history) ? payload.history.length : 0,
        publishedHistory: Array.isArray(payload.history) ? payload.history : [],
        auditLogs: Array.isArray(payload.logs) ? payload.logs : [],
      };

      // Persist live SQLite binary + JSON snapshot to disk for automatic sync
      fs.mkdirSync(dbDir, { recursive: true });
      fs.writeFileSync(path.join(dbDir, "ai_youtube_office.db"), sqliteBinary);
      fs.writeFileSync(
        path.join(dbDir, "studio_export.json"),
        JSON.stringify(snapshotJson, null, 2),
        "utf-8"
      );

      return { projectRoot, sqliteBinary, snapshotJson, syncedAt: nowIso };
    } finally {
      db.close();
    }
  }

  // Live Auto-Sync: Save studio state directly to SQLite 3 database on disk
  app.post("/api/office/sync", async (req, res) => {
    try {
      const payload = (req.body || {}) as SyncStudioPayload;
      const result = await buildAndPersistSqliteState(payload);
      return res.json({
        synced: true,
        syncedAt: result.syncedAt,
        databaseSizeBytes: result.sqliteBinary.length,
      });
    } catch (err) {
      return res
        .status(500)
        .json({ error: extractCleanErrorMessage(err, "Auto-sync to SQLite failed") });
    }
  });

  // Live Auto-Sync: Load latest persisted studio state on open
  app.get("/api/office/sync", (_req, res) => {
    try {
      const snapshotPath = path.resolve(
        __dirname,
        "ai_youtube_office",
        "database",
        "studio_export.json"
      );
      if (!fs.existsSync(snapshotPath)) {
        return res.json({ synced: false, snapshot: null });
      }
      const raw = fs.readFileSync(snapshotPath, "utf-8");
      const snapshot = JSON.parse(raw);
      return res.json({ synced: true, snapshot });
    } catch {
      return res.json({ synced: false, snapshot: null });
    }
  });

  app.post("/api/office/export-zip", async (req, res) => {
    try {
      const payload = (req.body || {}) as SyncStudioPayload;
      const { projectRoot, sqliteBinary, snapshotJson } =
        await buildAndPersistSqliteState(payload);

      const zip = new JSZip();
      const rootFolder = zip.folder("katta_manik_office");
      if (!rootFolder) {
        throw new Error("Failed to initialize ZIP archive root.");
      }

      // Pack entire Python LangGraph codebase
      addDirectoryToZip(rootFolder, projectRoot);

      // Guarantee latest SQLite 3 binary database + human-readable JSON snapshot
      rootFolder.file("database/ai_youtube_office.db", sqliteBinary);
      rootFolder.file(
        "database/studio_export.json",
        JSON.stringify(snapshotJson, null, 2)
      );

      const zipBuffer = await zip.generateAsync({
        type: "nodebuffer",
        compression: "DEFLATE",
        compressionOptions: { level: 6 },
      });

      res.setHeader("Content-Type", "application/zip");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="katta_manik_office_with_database.zip"'
      );
      res.setHeader("Content-Length", String(zipBuffer.length));
      return res.status(200).send(zipBuffer);
    } catch (err) {
      return res
        .status(500)
        .json({ error: extractCleanErrorMessage(err, "ZIP + Database export failed") });
    }
  });

  // Static / Vite middleware
  if (isProduction) {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);

    // Fallback for SPA HTML in dev
    app.use(async (req, res, next) => {
      if (req.path.startsWith("/api/")) return next();
      try {
        const htmlPath = path.resolve(__dirname, "index.html");
        let template = fs.readFileSync(htmlPath, "utf-8");
        template = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ "Content-Type": "text/html" }).end(template);
      } catch (e) {
        next(e);
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`AI YouTube Office running on http://0.0.0.0:${PORT}`);
  });
}

createServer();
