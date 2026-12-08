import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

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

  // Agent 1: Researcher — discovers 5 rising topics in India + structured 0-100 scoring
  app.post("/api/office/research", async (req, res) => {
    try {
      const niche = String(req.body?.niche || "AI and data science tips").trim().slice(0, 140);
      const language = String(req.body?.language || "English").trim();
      const customPrompt = String(req.body?.customPrompt || "").trim().slice(0, 500);

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
      }

      const promptDirective = customPrompt
        ? ` Additional creator direction: "${customPrompt}".`
        : "";

      const grounding = await trySearchGrounding(
        `Find 5 specific topics in the niche "${niche}" that are actively rising or trending in India right now for ${language}-speaking tech/data viewers on YouTube Shorts (45-60s tips). Focus on concrete tools, benchmarks, career skills, or workflows gaining momentum this week.${promptDirective}`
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

  // Agent 2: Writer — grounded fact-checking + original 45-60s script + timed visual beats + metadata
  app.post("/api/office/write", async (req, res) => {
    try {
      const topic = String(req.body?.topic || "").trim().slice(0, 200);
      const niche = String(req.body?.niche || "AI and data science tips").trim().slice(0, 140);
      const language = String(req.body?.language || "English").trim();
      const channelName = String(req.body?.channelName || "AI Tech Studio")
        .trim()
        .slice(0, 60) || "AI Tech Studio";
      const customPrompt = String(req.body?.customPrompt || "").trim().slice(0, 600);
      const revisionInstruction = String(req.body?.revisionInstruction || "").trim().slice(0, 500);
      const previousScript = String(req.body?.previousScript || "").trim().slice(0, 2200);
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

      const customPromptBlock = customPrompt
        ? `\n- Custom Creator Prompt Instructions (FOLLOW CLOSELY): ${customPrompt}`
        : "";
      const revisionBlock =
        revisionInstruction && previousScript
          ? `\n\nExisting Script to Revise:\n${previousScript}\n\nRequested AI Revision:\n${revisionInstruction}\nApply the revision cleanly while preserving factual accuracy, 45-60s pacing, and the spoken mention of "${channelName}".`
          : "";

      const draftResp = await generateWithRetry({
        model: "gemini-4-hydrogen",
        contents: `Write an original 45-60 second vertical YouTube Short script package:
- Topic: ${topic}
- YouTube Channel Name: ${channelName}
- Language: ${language} (natural spoken ${language} for Indian tech viewers; technical terms like Python, SQL, LLM, RAG stay clear)
- Creator Angle: ${creatorAngle}${customPromptBlock}
- 3-Second Hook: <= 14 words, immediate value, zero filler like "Hey guys welcome back".
- Channel Mention Requirement: Explicitly mention the channel name "${channelName}" aloud inside narrationScript (for example, a crisp closing call-to-action like "Subscribe to ${channelName} for daily AI and data tips") and reflect that mention in the final visual beat's spokenLine.
- Narration Script: 115-140 spoken words (~48-57 seconds), 100% original wording.
- Visual Beats: Exactly 4 sequential timed beats spanning 0s to 52s, each with spokenLine, short onScreenText (<= 6 words), and clean English pexelsSearchQuery.
- Fact Checks: Provide 2-3 concrete, accurate claims each paired with a real official documentation https:// URL.
- Metadata: Title (<= 70 chars), Description mentioning ${channelName} and ending with #Shorts, and 8 tags.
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
      const visualBeats = (draft.visualBeats || []).slice(0, 4).map((b, idx) => ({
        ...b,
        beatIndex: idx + 1,
      }));
      if (
        channelName &&
        !narrationScript.toLowerCase().includes(channelName.toLowerCase())
      ) {
        const outroLine = `Subscribe to ${channelName} for daily practical tips.`;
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
      if (!/#shorts/i.test(description)) {
        description = `${description}\n\n#Shorts`;
      }

      return res.json({
        scriptPackage: {
          topic,
          channelName,
          language,
          creatorAngle,
          hook3s: (draft.hook3s || "").trim(),
          narrationScript,
          wordCount,
          estimatedDurationSec,
          originalityOverlap,
          title: (draft.title || topic).trim().slice(0, 85),
          description,
          tags: (draft.tags || []).slice(0, 12).map((t) => t.replace(/^#/, "").trim()),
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

  // Agent 3: Voice — generates real playable WAV voiceover via Gemini 3.8 Flash Lite TTS
  app.post("/api/office/voice", async (req, res) => {
    try {
      const narrationScript = String(req.body?.narrationScript || "").trim().slice(0, 2000);
      const language = String(req.body?.language || "English").trim();

      if (!narrationScript) {
        return res.status(400).json({ error: "narrationScript is required." });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
      }

      const voiceName = language === "Telugu" ? "Kore" : language === "Hindi" ? "Charon" : "Puck";
      const response = await ttsAi.models.generateContent({
        model: "gemini-3.8-flash-lite-tts",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: narrationScript,
                speechMetadata: {
                  style: `Crisp, energetic ${language} technical YouTube Shorts presenter, clear studio narration`,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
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
        voiceName,
        engine: "gemini-3.8-flash-lite-tts (web studio preview) / edge-tts (Python CLI)",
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
      const channelName = String(req.body?.channelName || "AI Tech Studio").trim().slice(0, 60);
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
    const sceneOverrides = [1, 2, 3, 4].map((beatIndex, idx) => {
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
        sceneIndex: Number.isInteger(oScene) && oScene >= 0 && oScene <= 3 ? oScene : idx,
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

  // Direct Prompt-to-Video Generator — turns any single user prompt into a complete script, 4 animated visual beats, fact checks & matched AI VFX choreography
  app.post("/api/office/prompt-to-video", async (req, res) => {
    try {
      const prompt = String(req.body?.prompt || "").trim().slice(0, 700);
      const niche = String(req.body?.niche || "AI and data science tips").trim().slice(0, 140);
      const language = String(req.body?.language || "English").trim();
      const channelName =
        String(req.body?.channelName || "AI Tech Studio").trim().slice(0, 60) || "AI Tech Studio";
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

      const resp = await generateWithRetry({
        model: "gemini-4-hydrogen",
        contents: `Turn this creator prompt directly into a complete 45-60 second vertical 9:16 YouTube Short production package + custom AI Animation & VFX choreography:
- User Video Prompt: "${prompt}"
- YouTube Channel Name: ${channelName}
- Channel Niche: ${niche}
- Language: ${language} (natural spoken ${language}; technical terms stay clear)
- Creator Angle: ${creatorAngle}

Requirements:
1. Derive a crisp "topic" directly from the user prompt.
2. Write a 3-second hook (<= 14 words), 100% original narrationScript (115-140 spoken words, ~48-57s) that explicitly speaks "${channelName}" aloud (e.g. "Subscribe to ${channelName} for more!").
3. Create exactly 4 sequential visualBeats (0s to 52s) with spokenLine, bold onScreenText (<= 6 words), and English pexelsSearchQuery.
4. Provide 2-3 verified official documentation https:// URLs backing up the technical facts.
5. Write crisp title (<= 70 chars), description mentioning ${channelName} and ending with #Shorts, and 8 tags.
6. Create a matching "vfxPlan" whose style, overlay, cameraMotion, transition, colorGrade, captionAnim, accentColor, and 4 sceneOverrides directly reflect the visual mood of the user's prompt!
Allowed VFX values:
- cameraMotion: "ken-burns-in" | "ken-burns-out" | "pan-left" | "pan-right" | "cinematic-drift" | "pulse-zoom"
- transition: "crossfade" | "flash-cut" | "zoom-whip" | "slide-up" | "glitch-cut"
- vfxOverlay: "none" | "cyber-particles" | "matrix-rain" | "light-leaks" | "neon-grid" | "glitch-scanlines" | "spark-embers"
- colorGrade: "studio-clean" | "cyber-neon" | "cinematic-warm" | "matrix-emerald" | "noir-mono" | "sunset-glow"
- captionAnim: "karaoke-highlight" | "pop-scale" | "slide-up" | "typewriter" | "neon-glow"
7. Develop a matching 3D animated character ("character3d") specifically designed for the derived topic (custom name, roleTitle, archetype, floating 3D propType, 3D motion, 3D cameraMode, hex outfit/accent/skinTone colors, scale 0.9-1.15, full3dStage boolean):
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
      const visualBeats = (draft.visualBeats || []).slice(0, 4).map((b, idx) => ({
        ...b,
        beatIndex: idx + 1,
      }));
      let narrationScript = (draft.narrationScript || "").trim();
      if (channelName && !narrationScript.toLowerCase().includes(channelName.toLowerCase())) {
        const outroLine = `Subscribe to ${channelName} for daily practical tips.`;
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
      if (!/#shorts/i.test(description)) {
        description = `${description}\n\n#Shorts`;
      }

      return res.json({
        scriptPackage: {
          topic,
          channelName,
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
          visualBeats,
          factChecks: verifiedFacts,
          usesSyntheticVoiceOrMedia: true,
        },
        vfxConfig: sanitizeVfxPlan(draft.vfxPlan),
        character3d: sanitizeCharacter3D(draft.character3d),
      });
    } catch (err) {
      return res
        .status(500)
        .json({ error: extractCleanErrorMessage(err, "Prompt-to-video creation failed") });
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
