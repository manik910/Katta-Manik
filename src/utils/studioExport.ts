import {
  ThreeCharacterStage,
  type Character3DConfig,
} from './character3dEngine';
import {
  DEFAULT_VFX_CONFIG,
  renderShortFrame,
  type VfxConfig,
} from './vfxEngine';

export interface ExportBeat {
  beatIndex: number;
  startSec: number;
  endSec: number;
  spokenLine: string;
  onScreenText: string;
  slugline?: string;
  shotType?: string;
  speaker?: string;
  actingEmotion?: 'happy' | 'roaring' | 'shocked' | 'brave' | 'emotional' | 'laughing';
  actingAction?: string;
  animalKind?: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number
) {
  const imgRatio = img.width / img.height;
  const targetRatio = width / height;
  let drawW = width;
  let drawH = height;
  let offsetX = 0;
  let offsetY = 0;

  if (imgRatio > targetRatio) {
    drawW = height * imgRatio;
    offsetX = (width - drawW) / 2;
  } else {
    drawH = width / imgRatio;
    offsetY = (height - drawH) / 2;
  }
  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportThumbnailJpeg(options: {
  backgroundSrc: string;
  nicheKicker: string;
  titleText: string;
  subline?: string;
  badgeText?: string;
  sourceSummary?: string;
  accentColor?: string;
  channelName?: string;
  videoFormat?: 'short' | 'long';
  filename?: string;
}): Promise<void> {
  const isLong = options.videoFormat === 'long';
  const width = isLong ? 1280 : 1080;
  const height = isLong ? 720 : 1920;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  try {
    const img = await loadImage(options.backgroundSrc);
    drawCoverImage(ctx, img, width, height);
  } catch {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, width, height);
  }

  const accent = options.accentColor || '#38bdf8';
  const padX = isLong ? 72 : 84;

  // Cinematic dark scrim for crisp readability over real-world photography
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, 'rgba(6, 10, 20, 0.56)');
  grad.addColorStop(0.42, 'rgba(6, 10, 20, 0.68)');
  grad.addColorStop(0.78, 'rgba(6, 10, 20, 0.88)');
  grad.addColorStop(1, 'rgba(6, 10, 20, 0.96)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle side vignette
  const sideGrad = ctx.createLinearGradient(0, 0, width, 0);
  sideGrad.addColorStop(0, 'rgba(6, 10, 20, 0.52)');
  sideGrad.addColorStop(0.65, 'rgba(6, 10, 20, 0.08)');
  sideGrad.addColorStop(1, 'rgba(6, 10, 20, 0.36)');
  ctx.fillStyle = sideGrad;
  ctx.fillRect(0, 0, width, height);

  const brandName = (options.channelName || 'kattamanik').trim();
  const handle = brandName.startsWith('@') ? brandName : `@${brandName}`;

  // Top Accent Stripe
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, width, isLong ? 8 : 12);

  // Top Header Row: Verified Badge + Format Tag
  const badgeLabel = (options.badgeText || 'FACT-CHECKED · VERIFIED').toUpperCase();
  ctx.font = `700 ${isLong ? 22 : 28}px "JetBrains Mono", monospace`;
  const badgeW = Math.min(width - padX * 2 - 200, ctx.measureText(badgeLabel).width + 36);
  const topY = isLong ? 54 : 96;
  ctx.fillStyle = accent;
  ctx.fillRect(padX, topY, badgeW, isLong ? 42 : 54);
  ctx.fillStyle = '#060a14';
  ctx.fillText(badgeLabel, padX + 18, topY + (isLong ? 29 : 37));

  ctx.fillStyle = '#e2e8f0';
  ctx.font = `600 ${isLong ? 22 : 28}px "JetBrains Mono", monospace`;
  const fmtText = isLong ? '16:9 HD VIDEO' : '9:16 SHORTS';
  const fmtW = ctx.measureText(fmtText).width;
  ctx.fillText(fmtText, width - padX - fmtW, topY + (isLong ? 29 : 37));

  // Niche Kicker
  ctx.fillStyle = accent;
  ctx.font = `700 ${isLong ? 26 : 36}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillText(options.nicheKicker.toUpperCase().slice(0, 44), padX, isLong ? 174 : 520);

  // Dynamic Topic / Script Headline with drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${isLong ? 66 : 86}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const lines = wrapCanvasText(
    ctx,
    options.titleText,
    width - padX * 2,
    isLong ? 3 : 4
  );
  let y = isLong ? 256 : 630;
  for (const line of lines) {
    ctx.fillText(line, padX, y);
    y += isLong ? 80 : 104;
  }
  ctx.restore();

  // Accent bar + Script Hook Subline
  ctx.fillStyle = accent;
  ctx.fillRect(padX, y - (isLong ? 40 : 54), isLong ? 120 : 160, isLong ? 6 : 8);

  if (options.subline) {
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `500 ${isLong ? 28 : 38}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const subLines = wrapCanvasText(ctx, options.subline, width - padX * 2, 2);
    let sy = y + (isLong ? 12 : 20);
    for (const sline of subLines) {
      ctx.fillText(sline, padX, sy);
      sy += isLong ? 38 : 50;
    }
  }

  // Verified Fact-Check Sources Bar
  const sourceY = height - (isLong ? 142 : 230);
  if (options.sourceSummary) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(padX, sourceY - (isLong ? 32 : 42), width - padX * 2, isLong ? 46 : 60);
    ctx.fillStyle = accent;
    ctx.fillRect(padX, sourceY - (isLong ? 32 : 42), 6, isLong ? 46 : 60);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `500 ${isLong ? 21 : 28}px "JetBrains Mono", monospace`;
    ctx.fillText(
      options.sourceSummary.slice(0, isLong ? 84 : 58),
      padX + 20,
      sourceY - (isLong ? 2 : 4)
    );
  }

  // Prominent YouTube Channel Branding Bar (@kattamanik)
  const barH = isLong ? 74 : 112;
  const barY = height - barH;
  ctx.fillStyle = '#090e1a';
  ctx.fillRect(0, barY, width, barH);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.fillRect(0, barY, width, 2);

  // Red YouTube play emblem
  const ytW = isLong ? 54 : 74;
  const ytH = isLong ? 36 : 50;
  const ytY = barY + (barH - ytH) / 2;
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(padX, ytY, ytW, ytH);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(padX + ytW * 0.4, ytY + ytH * 0.26);
  ctx.lineTo(padX + ytW * 0.4, ytY + ytH * 0.74);
  ctx.lineTo(padX + ytW * 0.72, ytY + ytH * 0.5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${isLong ? 32 : 44}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillText(brandName, padX + ytW + 20, barY + barH * 0.64);

  ctx.fillStyle = accent;
  ctx.font = `600 ${isLong ? 22 : 30}px "JetBrains Mono", monospace`;
  const rightMeta = `${handle} · SUBSCRIBE`;
  const rightMetaW = ctx.measureText(rightMeta).width;
  ctx.fillText(rightMeta, width - padX - rightMetaW, barY + barH * 0.62);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode JPEG thumbnail'))),
      'image/jpeg',
      0.92
    );
  });
  triggerBlobDownload(
    blob,
    options.filename || (isLong ? `${brandName}_thumbnail_1280x720.jpg` : `${brandName}_thumbnail_1080x1920.jpg`)
  );
}

export async function exportVoiceoverWav(audioDataUrl: string, filename = 'voiceover.wav') {
  const res = await fetch(audioDataUrl);
  const blob = await res.blob();
  triggerBlobDownload(blob, filename);
}

export interface StudioDatabaseSnapshot {
  channelName: string;
  niche: string;
  language: string;
  videoFormat?: 'short' | 'long';
  creatorAngle?: string;
  customPrompt?: string;
  runId?: string | null;
  managerDecision?: string | null;
  scriptPackage?: Record<string, unknown> | null;
  character3d?: Character3DConfig | null;
  vfxConfig?: VfxConfig | null;
  history?: Array<Record<string, unknown>>;
  logs?: Array<Record<string, unknown>>;
}

export async function downloadProjectZipWithDatabase(
  snapshot: StudioDatabaseSnapshot,
  filename = 'katta_manik_office_with_database.zip'
): Promise<void> {
  const res = await fetch('/api/office/export-zip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(snapshot),
  });
  if (!res.ok) {
    let errMsg = 'Failed to build ZIP archive with database.';
    try {
      const data = await res.json();
      if (data?.error) errMsg = data.error;
    } catch {
      // Non-JSON error response
    }
    throw new Error(errMsg);
  }
  const zipBlob = await res.blob();
  triggerBlobDownload(zipBlob, filename);
}

export async function renderShortVideoBlob(options: {
  sceneUrls: string[];
  beats: ExportBeat[];
  audioDataUrl?: string | null;
  durationSec: number;
  channelName?: string;
  videoFormat?: 'short' | 'long';
  vfxConfig?: VfxConfig;
  character3d?: Character3DConfig;
  onProgress?: (pct: number) => void;
}): Promise<Blob> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder is not supported in this browser.');
  }

  const isLong = options.videoFormat === 'long';
  const width = isLong ? 1280 : 720;
  const height = isLong ? 720 : 1280;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const brandName = (options.channelName || 'kattamanik').trim();
  const activeVfx = options.vfxConfig || DEFAULT_VFX_CONFIG;

  const images = await Promise.all(
    options.sceneUrls.map((src) => loadImage(src).catch(() => null))
  );

  let audioCtx: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;
  let totalDurSec = Math.max(6, options.durationSec || 45);
  const tracks: MediaStreamTrack[] = [...canvas.captureStream(30).getVideoTracks()];

  if (options.audioDataUrl) {
    try {
      const audioResp = await fetch(options.audioDataUrl);
      const arrayBuf = await audioResp.arrayBuffer();
      audioCtx = new AudioContext();
      const audioBuffer = await audioCtx.decodeAudioData(arrayBuf);
      totalDurSec = Math.max(4, audioBuffer.duration || totalDurSec);
      const dest = audioCtx.createMediaStreamDestination();
      audioSource = audioCtx.createBufferSource();
      audioSource.buffer = audioBuffer;
      audioSource.connect(dest);
      tracks.push(...dest.stream.getAudioTracks());
    } catch {
      // Fallback to video-only render if audio decoding fails
      if (audioCtx) {
        await audioCtx.close().catch(() => {});
        audioCtx = null;
      }
      audioSource = null;
    }
  }

  const combinedStream = new MediaStream(tracks);
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
    ? 'video/webm;codecs=vp9,opus'
    : 'video/webm';

  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: 4_500_000,
  });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };

  const stopPromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
  });

  let threeStage: ThreeCharacterStage | null = null;
  if (options.character3d?.enabled) {
    try {
      threeStage = new ThreeCharacterStage(width, height, options.character3d);
    } catch {
      threeStage = null;
    }
  }

  try {
    recorder.start(250);
    if (audioSource) audioSource.start(0);
    const startedAt = performance.now();
    const beatCount = Math.max(options.beats.length, 1);

    await new Promise<void>((resolve) => {
      const drawFrame = () => {
        const elapsedSec = (performance.now() - startedAt) / 1000;
        const ratio = Math.min(1, elapsedSec / totalDurSec);
        options.onProgress?.(Math.round(ratio * 100));

        const exactBeat = ratio * beatCount;
        const beatIdx = Math.min(beatCount - 1, Math.floor(exactBeat));
        const beatProgress = Math.max(0, Math.min(1, exactBeat - beatIdx));
        const characterCanvas = threeStage
          ? threeStage.renderAt(
              elapsedSec,
              beatIdx,
              true,
              activeVfx.motionSpeed,
              options.beats[beatIdx]?.spokenLine || '',
              beatProgress
            )
          : null;

        renderShortFrame({
          ctx,
          width,
          height,
          elapsedSec,
          totalDurSec,
          images,
          beats: options.beats,
          channelName: brandName,
          vfx: activeVfx,
          isPlaying: true,
          characterCanvas,
          characterFullStage: Boolean(
            threeStage && options.character3d?.enabled && options.character3d?.full3dStage
          ),
        });

        if (elapsedSec < totalDurSec) {
          requestAnimationFrame(drawFrame);
        } else {
          resolve();
        }
      };
      requestAnimationFrame(drawFrame);
    });

    recorder.stop();
    if (audioSource) {
      try {
        audioSource.stop();
      } catch {
        // Already stopped
      }
    }
    const videoBlob = await stopPromise;
    if (audioCtx) await audioCtx.close();

    return videoBlob;
  } finally {
    if (threeStage) {
      threeStage.dispose();
    }
  }
}

export async function renderAndDownloadShortVideo(options: {
  sceneUrls: string[];
  beats: ExportBeat[];
  audioDataUrl?: string | null;
  durationSec: number;
  channelName?: string;
  videoFormat?: 'short' | 'long';
  vfxConfig?: VfxConfig;
  character3d?: Character3DConfig;
  filename?: string;
  onProgress?: (pct: number) => void;
}): Promise<void> {
  const videoBlob = await renderShortVideoBlob(options);
  triggerBlobDownload(videoBlob, options.filename || 'ai_youtube_short_9x16.webm');
}
