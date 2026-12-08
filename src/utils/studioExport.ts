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
  channelName?: string;
  filename?: string;
}): Promise<void> {
  const width = 1080;
  const height = 1920;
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

  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, 'rgba(10, 15, 28, 0.45)');
  grad.addColorStop(0.5, 'rgba(10, 15, 28, 0.72)');
  grad.addColorStop(1, 'rgba(10, 15, 28, 0.90)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const brandName = (options.channelName || 'AI Tech Studio').trim();

  ctx.fillStyle = '#93c5fd';
  ctx.font = '600 40px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(options.nicheKicker.slice(0, 44), 84, 650);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 84px "Plus Jakarta Sans", system-ui, sans-serif';
  const lines = wrapCanvasText(ctx, options.titleText, width - 168, 4);
  let y = 760;
  for (const line of lines) {
    ctx.fillText(line, 84, y);
    y += 108;
  }

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 36px "JetBrains Mono", monospace';
  ctx.fillText(`@${brandName} · 9:16 Shorts`, 84, height - 110);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode JPEG thumbnail'))),
      'image/jpeg',
      0.92
    );
  });
  triggerBlobDownload(blob, options.filename || 'thumbnail_1080x1920.jpg');
}

export async function exportVoiceoverWav(audioDataUrl: string, filename = 'voiceover.wav') {
  const res = await fetch(audioDataUrl);
  const blob = await res.blob();
  triggerBlobDownload(blob, filename);
}

export async function renderAndDownloadShortVideo(options: {
  sceneUrls: string[];
  beats: ExportBeat[];
  audioDataUrl?: string | null;
  durationSec: number;
  channelName?: string;
  vfxConfig?: VfxConfig;
  character3d?: Character3DConfig;
  filename?: string;
  onProgress?: (pct: number) => void;
}): Promise<void> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder is not supported in this browser.');
  }

  const width = 720;
  const height = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const brandName = (options.channelName || 'AI Tech Studio').trim();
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

        const beatIdx = Math.min(beatCount - 1, Math.floor(ratio * beatCount));
        const characterCanvas = threeStage
          ? threeStage.renderAt(elapsedSec, beatIdx, true, activeVfx.motionSpeed)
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

    triggerBlobDownload(videoBlob, options.filename || 'ai_youtube_short_9x16.webm');
  } finally {
    if (threeStage) {
      threeStage.dispose();
    }
  }
}
