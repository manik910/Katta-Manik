export type CameraMotionType =
  | 'ken-burns-in'
  | 'ken-burns-out'
  | 'pan-left'
  | 'pan-right'
  | 'cinematic-drift'
  | 'pulse-zoom';

export type SceneTransitionType =
  | 'crossfade'
  | 'flash-cut'
  | 'zoom-whip'
  | 'slide-up'
  | 'glitch-cut';

export type VfxOverlayType =
  | 'none'
  | 'cyber-particles'
  | 'matrix-rain'
  | 'light-leaks'
  | 'neon-grid'
  | 'glitch-scanlines'
  | 'spark-embers';

export type ColorGradeType =
  | 'studio-clean'
  | 'cyber-neon'
  | 'cinematic-warm'
  | 'matrix-emerald'
  | 'noir-mono'
  | 'sunset-glow';

export type CaptionAnimType =
  | 'karaoke-highlight'
  | 'pop-scale'
  | 'slide-up'
  | 'typewriter'
  | 'neon-glow';

export interface SceneVfxOverride {
  beatIndex: number;
  cameraMotion: CameraMotionType;
  transition: SceneTransitionType;
  vfxOverlay: VfxOverlayType;
  sceneIndex: number;
  accentColor?: string;
}

export interface VfxConfig {
  cameraMotion: CameraMotionType;
  transition: SceneTransitionType;
  vfxOverlay: VfxOverlayType;
  colorGrade: ColorGradeType;
  captionAnim: CaptionAnimType;
  accentColor: string;
  vfxIntensity: number; // 0 to 100
  motionSpeed: number; // 0.5 to 2.0
  showWaveform: boolean;
  aiStyleLabel?: string;
  sceneOverrides?: SceneVfxOverride[];
}

export const DEFAULT_VFX_CONFIG: VfxConfig = {
  cameraMotion: 'ken-burns-in',
  transition: 'zoom-whip',
  vfxOverlay: 'cyber-particles',
  colorGrade: 'studio-clean',
  captionAnim: 'karaoke-highlight',
  accentColor: '#3b82f6',
  vfxIntensity: 70,
  motionSpeed: 1.0,
  showWaveform: true,
  aiStyleLabel: 'Studio Neural Pulse',
  sceneOverrides: [],
};

export interface RenderBeat {
  beatIndex: number;
  startSec: number;
  endSec: number;
  spokenLine: string;
  onScreenText: string;
}

export interface RenderFrameParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  elapsedSec: number;
  totalDurSec: number;
  images: Array<HTMLImageElement | null>;
  beats: RenderBeat[];
  channelName: string;
  vfx: VfxConfig;
  isPlaying?: boolean;
  characterCanvas?: HTMLCanvasElement | null;
  characterFullStage?: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 59, g: 130, b: 246 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function wrapText(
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

function getColorGradeFilter(grade: ColorGradeType): string {
  switch (grade) {
    case 'cyber-neon':
      return 'contrast(1.18) saturate(1.45) hue-rotate(-10deg)';
    case 'cinematic-warm':
      return 'contrast(1.12) saturate(1.15) sepia(0.24) brightness(0.96)';
    case 'matrix-emerald':
      return 'contrast(1.2) saturate(1.3) hue-rotate(68deg) brightness(0.92)';
    case 'noir-mono':
      return 'grayscale(0.92) contrast(1.28) brightness(0.95)';
    case 'sunset-glow':
      return 'contrast(1.1) saturate(1.35) sepia(0.18) hue-rotate(-16deg)';
    case 'studio-clean':
    default:
      return 'contrast(1.06) saturate(1.08)';
  }
}

function drawTransformedScene(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  width: number,
  height: number,
  cameraMotion: CameraMotionType,
  beatProgress: number,
  speed: number,
  extraOffsetY = 0,
  extraScale = 1,
  alpha = 1
) {
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);

  if (!img) {
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, '#0f172a');
    bg.addColorStop(1, '#1e293b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
    return;
  }

  const p = clamp(beatProgress * speed, 0, 1.5);
  let scale = 1.08;
  let panX = 0;
  let panY = 0;

  switch (cameraMotion) {
    case 'ken-burns-in':
      scale = 1.04 + 0.14 * Math.min(1, p);
      break;
    case 'ken-burns-out':
      scale = 1.2 - 0.14 * Math.min(1, p);
      break;
    case 'pan-left':
      scale = 1.18;
      panX = (0.5 - Math.min(1, p)) * width * 0.12;
      break;
    case 'pan-right':
      scale = 1.18;
      panX = (Math.min(1, p) - 0.5) * width * 0.12;
      break;
    case 'cinematic-drift':
      scale = 1.14 + Math.sin(p * Math.PI) * 0.04;
      panX = Math.sin(p * Math.PI * 2) * width * 0.045;
      panY = Math.cos(p * Math.PI * 1.5) * height * 0.025;
      break;
    case 'pulse-zoom':
      scale = 1.08 + Math.abs(Math.sin(p * Math.PI * 4)) * 0.07;
      break;
  }

  scale *= extraScale;

  const imgRatio = img.width / Math.max(img.height, 1);
  const targetRatio = width / Math.max(height, 1);
  let baseW = width;
  let baseH = height;
  if (imgRatio > targetRatio) {
    baseW = height * imgRatio;
  } else {
    baseH = width / imgRatio;
  }

  const drawW = baseW * scale;
  const drawH = baseH * scale;
  const drawX = (width - drawW) / 2 + panX;
  const drawY = (height - drawH) / 2 + panY + extraOffsetY;

  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  ctx.restore();
}

function drawVfxOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  overlay: VfxOverlayType,
  elapsedSec: number,
  accentHex: string,
  intensityPct: number,
  speed: number
) {
  if (overlay === 'none' || intensityPct <= 0) return;

  const intensity = clamp(intensityPct / 100, 0, 1);
  const t = elapsedSec * speed;
  const rgb = hexToRgb(accentHex);

  ctx.save();

  if (overlay === 'cyber-particles') {
    const count = 26;
    const pts: Array<{ x: number; y: number; r: number }> = [];
    for (let i = 0; i < count; i++) {
      const seed = i * 73.13;
      const x =
        ((Math.sin(seed + t * 0.45) * 0.5 + 0.5) * 0.92 + 0.04) * width;
      const y =
        (((seed * 17.3 - t * (32 + (i % 5) * 14)) % height) + height) % height;
      const r = (2.5 + (i % 4) * 1.4) * (width / 720);
      pts.push({ x, y, r });
    }

    // Constellation links
    ctx.lineWidth = Math.max(1, width / 720);
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const dx = pts[i].x - pts[j].x;
        const dy = pts[i].y - pts[j].y;
        const dist = Math.hypot(dx, dy);
        const maxDist = width * 0.23;
        if (dist < maxDist) {
          const alpha = (1 - dist / maxDist) * 0.36 * intensity;
          ctx.strokeStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(pts[i].x, pts[i].y);
          ctx.lineTo(pts[j].x, pts[j].y);
          ctx.stroke();
        }
      }
    }

    // Glowing nodes
    for (const p of pts) {
      const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 4.5);
      grad.addColorStop(0, `rgba(255, 255, 255, ${(0.9 * intensity).toFixed(3)})`);
      grad.addColorStop(0.35, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${(0.7 * intensity).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (overlay === 'matrix-rain') {
    const cols = 18;
    const colW = width / cols;
    const glyphs = '01AI<>#{}[]λ∑';
    const fontSize = Math.max(12, Math.round(width / 32));
    ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
    for (let c = 0; c < cols; c++) {
      const colSpeed = 110 + (c % 5) * 38;
      const headY = ((t * colSpeed + c * 179) % (height + 240)) - 120;
      const trailLen = 8;
      for (let k = 0; k < trailLen; k++) {
        const y = headY - k * fontSize * 1.25;
        if (y < -20 || y > height + 20) continue;
        const fade = (1 - k / trailLen) * 0.72 * intensity;
        const ch = glyphs[(c * 7 + k + Math.floor(t * 6)) % glyphs.length];
        ctx.fillStyle =
          k === 0
            ? `rgba(255, 255, 255, ${(0.85 * intensity).toFixed(3)})`
            : `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${fade.toFixed(3)})`;
        ctx.fillText(ch, c * colW + colW * 0.25, y);
      }
    }
  } else if (overlay === 'light-leaks') {
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 3; i++) {
      const cx =
        width * (0.2 + 0.6 * (Math.sin(t * (0.5 + i * 0.25) + i * 2.1) * 0.5 + 0.5));
      const cy =
        height * (0.18 + 0.62 * (Math.cos(t * (0.35 + i * 0.2) + i * 1.4) * 0.5 + 0.5));
      const rad = width * (0.55 + i * 0.16);
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      const cR = i === 1 ? 251 : rgb.r;
      const cG = i === 1 ? 146 : rgb.g;
      const cB = i === 1 ? 60 : rgb.b;
      grad.addColorStop(0, `rgba(${cR}, ${cG}, ${cB}, ${(0.42 * intensity).toFixed(3)})`);
      grad.addColorStop(0.5, `rgba(${cR}, ${cG}, ${cB}, ${(0.14 * intensity).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }
  } else if (overlay === 'neon-grid') {
    const horizon = height * 0.56;
    ctx.strokeStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${(0.38 * intensity).toFixed(3)})`;
    ctx.lineWidth = Math.max(1, width / 540);
    // Perspective horizontal lines scrolling forward
    const rows = 11;
    const scroll = (t * 0.85) % 1;
    for (let r = 0; r < rows; r++) {
      const frac = Math.pow((r + scroll) / rows, 1.9);
      const y = horizon + frac * (height - horizon);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    // Radiating vertical lines
    const spokes = 12;
    for (let s = -spokes / 2; s <= spokes / 2; s++) {
      const bottomX = width / 2 + s * (width / 5);
      ctx.beginPath();
      ctx.moveTo(width / 2 + s * (width / 28), horizon);
      ctx.lineTo(bottomX, height);
      ctx.stroke();
    }
    // Horizon glow
    const hGrad = ctx.createLinearGradient(0, horizon - 40, 0, horizon + 50);
    hGrad.addColorStop(0, 'rgba(0,0,0,0)');
    hGrad.addColorStop(0.5, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${(0.42 * intensity).toFixed(3)})`);
    hGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = hGrad;
    ctx.fillRect(0, horizon - 40, width, 90);
  } else if (overlay === 'glitch-scanlines') {
    // Subtle CRT scanlines
    ctx.fillStyle = `rgba(0, 0, 0, ${(0.22 * intensity).toFixed(3)})`;
    const step = Math.max(3, Math.round(height / 210));
    for (let y = 0; y < height; y += step * 2) {
      ctx.fillRect(0, y, width, step * 0.7);
    }
    // Periodic chromatic glitch bars
    const burst = Math.sin(t * 7.5);
    if (burst > 0.55) {
      const bars = 5;
      for (let b = 0; b < bars; b++) {
        const y = ((Math.sin(t * 19 + b * 41) * 0.5 + 0.5) * height) | 0;
        const h = (8 + (b % 3) * 14) * (height / 1280);
        const shift = (Math.sin(t * 31 + b) * 28) * intensity;
        ctx.fillStyle = `rgba(255, 0, 92, ${(0.28 * intensity).toFixed(3)})`;
        ctx.fillRect(shift, y, width, h);
        ctx.fillStyle = `rgba(0, 240, 255, ${(0.26 * intensity).toFixed(3)})`;
        ctx.fillRect(-shift, y + 3, width, h * 0.65);
      }
    }
  } else if (overlay === 'spark-embers') {
    const count = 36;
    for (let i = 0; i < count; i++) {
      const seed = i * 47.9;
      const rise = (((t * (75 + (i % 6) * 24) + seed * 19) % (height + 80)) + height + 80) % (height + 80);
      const y = height + 40 - rise;
      const x =
        ((seed * 29.7 % width) + Math.sin(t * 2.1 + seed) * width * 0.06 + width) % width;
      const rad = (2 + (i % 4) * 1.4) * (width / 720);
      const alpha = (0.35 + 0.55 * (1 - rise / (height + 80))) * intensity;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, rad * 3.5);
      grad.addColorStop(0, `rgba(255, 248, 220, ${alpha.toFixed(3)})`);
      grad.addColorStop(0.4, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${(alpha * 0.85).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, rad * 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawAudioWaveform(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  elapsedSec: number,
  accentHex: string,
  isPlaying: boolean
) {
  const rgb = hexToRgb(accentHex);
  const bars = 28;
  const padX = width * 0.08;
  const usableW = width - padX * 2;
  const barW = usableW / bars;
  const baseY = height * 0.935;
  const maxBarH = height * 0.036;

  ctx.save();
  for (let i = 0; i < bars; i++) {
    const wave = isPlaying
      ? Math.abs(
          Math.sin(elapsedSec * 9.2 + i * 0.55) * 0.6 +
            Math.cos(elapsedSec * 5.4 - i * 0.35) * 0.4
        )
      : 0.25 + 0.25 * Math.sin(i * 0.65);
    const h = Math.max(4, wave * maxBarH);
    const x = padX + i * barW + barW * 0.2;
    ctx.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.82)`;
    ctx.fillRect(x, baseY - h, barW * 0.56, h);
  }
  ctx.restore();
}

export function renderShortFrame(params: RenderFrameParams) {
  const {
    ctx,
    width,
    height,
    elapsedSec,
    totalDurSec,
    images,
    beats,
    channelName,
    vfx,
    isPlaying = true,
    characterCanvas = null,
    characterFullStage = false,
  } = params;

  const safeTotal = Math.max(4, totalDurSec);
  const clampedElapsed = clamp(elapsedSec, 0, safeTotal);
  const globalRatio = clampedElapsed / safeTotal;

  const beatCount = Math.max(beats.length, 1);
  const exactBeatPos = globalRatio * beatCount;
  const beatIdx = Math.min(beatCount - 1, Math.floor(exactBeatPos));
  const beatProgress = clamp(exactBeatPos - beatIdx, 0, 1);
  const beat = beats[beatIdx] ?? null;

  const override = vfx.sceneOverrides?.find((o) => o.beatIndex === beatIdx + 1);
  const activeCamera = override?.cameraMotion || vfx.cameraMotion;
  const activeTransition = override?.transition || vfx.transition;
  const activeOverlay = override?.vfxOverlay || vfx.vfxOverlay;
  const activeAccent = override?.accentColor || vfx.accentColor || '#3b82f6';
  const sceneIdx =
    override?.sceneIndex !== undefined
      ? override.sceneIndex % Math.max(images.length, 1)
      : beatIdx % Math.max(images.length, 1);
  const prevSceneIdx =
    beatIdx > 0
      ? (vfx.sceneOverrides?.find((o) => o.beatIndex === beatIdx)?.sceneIndex ?? beatIdx - 1) %
        Math.max(images.length, 1)
      : sceneIdx;

  const activeImg = images[sceneIdx] ?? null;
  const prevImg = images[prevSceneIdx] ?? null;

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // Transition window at the start of beats 2..N
  const transWindow = 0.16;
  const inTransition = beatIdx > 0 && beatProgress < transWindow;
  const tNorm = inTransition ? beatProgress / transWindow : 1;

  if (characterCanvas && characterFullStage) {
    // Full 3D Studio Stage renders background, pedestal, lighting & character
    ctx.drawImage(characterCanvas, 0, 0, width, height);
  } else {
    // Apply color grade filter to 2D background scene layer
    ctx.filter = getColorGradeFilter(vfx.colorGrade);

    if (inTransition && activeTransition === 'crossfade') {
      drawTransformedScene(ctx, prevImg, width, height, activeCamera, 1, vfx.motionSpeed, 0, 1, 1);
      drawTransformedScene(
        ctx,
        activeImg,
        width,
        height,
        activeCamera,
        beatProgress,
        vfx.motionSpeed,
        0,
        1,
        tNorm
      );
    } else if (inTransition && activeTransition === 'slide-up') {
      const ease = 1 - Math.pow(1 - tNorm, 3);
      drawTransformedScene(
        ctx,
        prevImg,
        width,
        height,
        activeCamera,
        1,
        vfx.motionSpeed,
        -ease * height,
        1,
        1
      );
      drawTransformedScene(
        ctx,
        activeImg,
        width,
        height,
        activeCamera,
        beatProgress,
        vfx.motionSpeed,
        (1 - ease) * height,
        1,
        1
      );
    } else if (inTransition && activeTransition === 'zoom-whip') {
      const punchScale = 1 + (1 - tNorm) * 0.24;
      drawTransformedScene(
        ctx,
        activeImg,
        width,
        height,
        activeCamera,
        beatProgress,
        vfx.motionSpeed,
        0,
        punchScale,
        1
      );
    } else {
      drawTransformedScene(
        ctx,
        activeImg,
        width,
        height,
        activeCamera,
        beatProgress,
        vfx.motionSpeed,
        0,
        1,
        1
      );
    }

    ctx.filter = 'none';
  }

  // Flash-cut or glitch-cut transition overlay burst
  if (inTransition && activeTransition === 'flash-cut') {
    const rgb = hexToRgb(activeAccent);
    const flashAlpha = (1 - tNorm) * 0.72;
    ctx.fillStyle = `rgba(${Math.min(255, rgb.r + 120)}, ${Math.min(255, rgb.g + 120)}, ${Math.min(255, rgb.b + 120)}, ${flashAlpha.toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  } else if (inTransition && activeTransition === 'glitch-cut') {
    const glitchAlpha = (1 - tNorm) * 0.65;
    for (let s = 0; s < 6; s++) {
      const sy = (height / 6) * s;
      const sh = height / 14;
      const offset = ((s % 2 === 0 ? 1 : -1) * (1 - tNorm) * width) * 0.12;
      ctx.fillStyle =
        s % 2 === 0
          ? `rgba(0, 240, 255, ${glitchAlpha.toFixed(3)})`
          : `rgba(255, 0, 128, ${glitchAlpha.toFixed(3)})`;
      ctx.fillRect(offset, sy, width, sh);
    }
  }

  // Background contrast scrim (lighter over Full 3D Stage, deeper behind transparent 3D overlay)
  if (!characterFullStage) {
    const bgScrim = ctx.createLinearGradient(0, 0, 0, height);
    bgScrim.addColorStop(0, 'rgba(6, 10, 20, 0.45)');
    bgScrim.addColorStop(0.5, 'rgba(6, 10, 20, 0.28)');
    bgScrim.addColorStop(1, 'rgba(6, 10, 20, 0.75)');
    ctx.fillStyle = bgScrim;
    ctx.fillRect(0, 0, width, height);
  }

  // Composite transparent 3D Character over b-roll
  if (characterCanvas && !characterFullStage) {
    ctx.drawImage(characterCanvas, 0, 0, width, height);
  }

  // Lower editorial scrim for crisp caption legibility over 3D character feet / stage
  const captionScrim = ctx.createLinearGradient(0, height * 0.62, 0, height);
  captionScrim.addColorStop(0, 'rgba(6, 10, 20, 0)');
  captionScrim.addColorStop(0.55, 'rgba(6, 10, 20, 0.52)');
  captionScrim.addColorStop(1, 'rgba(6, 10, 20, 0.90)');
  ctx.fillStyle = captionScrim;
  ctx.fillRect(0, height * 0.62, width, height * 0.38);

  // Procedural VFX Overlay Layer
  drawVfxOverlay(
    ctx,
    width,
    height,
    activeOverlay,
    clampedElapsed,
    activeAccent,
    vfx.vfxIntensity,
    vfx.motionSpeed
  );

  // Scale factor relative to 720px reference width
  const s = width / 720;
  const rgb = hexToRgb(activeAccent);

  // Top Bar: Channel Branding Watermark & Timer
  const brandText = `@${(channelName || 'AI Tech Studio').trim()}`;
  ctx.font = `600 ${Math.round(23 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const brandW = ctx.measureText(brandText).width;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(32 * s, 34 * s, brandW + 28 * s, 42 * s);
  ctx.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.95)`;
  ctx.fillRect(32 * s, 34 * s, 4 * s, 42 * s);
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'left';
  ctx.fillText(brandText, 46 * s, 63 * s);

  const timerText = `${clampedElapsed.toFixed(1)}s / ${safeTotal.toFixed(0)}s`;
  ctx.font = `500 ${Math.round(21 * s)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(241, 245, 249, 0.9)';
  ctx.fillText(timerText, width - 32 * s, 62 * s);

  // Kinetic Animated Captions
  if (beat) {
    const enterNorm = clamp(beatProgress / 0.14, 0, 1);
    const popEase = 1 - Math.pow(1 - enterNorm, 3);
    let headlineScale = 1;
    let headlineOffsetY = 0;
    let headlineAlpha = 1;
    let shownHeadline = beat.onScreenText;

    if (vfx.captionAnim === 'pop-scale') {
      headlineScale = 0.76 + 0.24 * popEase;
      headlineAlpha = popEase;
    } else if (vfx.captionAnim === 'slide-up') {
      headlineOffsetY = (1 - popEase) * 34 * s;
      headlineAlpha = popEase;
    } else if (vfx.captionAnim === 'typewriter') {
      const charCount = Math.max(
        1,
        Math.ceil(beat.onScreenText.length * clamp(beatProgress / 0.45, 0, 1))
      );
      shownHeadline = beat.onScreenText.slice(0, charCount);
    }

    ctx.save();
    ctx.translate(width / 2, height * 0.715 + headlineOffsetY);
    ctx.scale(headlineScale, headlineScale);
    ctx.globalAlpha = headlineAlpha;
    ctx.textAlign = 'center';
    ctx.font = `700 ${Math.round(42 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;

    if (vfx.captionAnim === 'neon-glow') {
      ctx.shadowColor = activeAccent;
      ctx.shadowBlur = 22 * s;
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 10 * s;
    }

    const titleLines = wrapText(ctx, shownHeadline, width - 96 * s, 2);
    let hy = 0;
    for (const line of titleLines) {
      const lw = ctx.measureText(line).width;
      ctx.fillStyle = 'rgba(9, 13, 24, 0.68)';
      ctx.fillRect(-lw / 2 - 16 * s, hy - 38 * s, lw + 32 * s, 50 * s);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(line, 0, hy);
      hy += 54 * s;
    }
    ctx.restore();

    // Spoken caption line with Karaoke active-word highlight
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = `500 ${Math.round(27 * s)}px "DM Sans", system-ui, sans-serif`;
    const capLines = wrapText(ctx, beat.spokenLine, width - 92 * s, 3);
    const allWords = beat.spokenLine.trim().split(/\s+/).filter(Boolean);
    const activeWordIdx = Math.min(
      allWords.length - 1,
      Math.floor(beatProgress * allWords.length)
    );

    let cy = height * 0.825;
    let runningWordCounter = 0;

    for (const line of capLines) {
      if (vfx.captionAnim === 'karaoke-highlight') {
        const words = line.split(/\s+/);
        const totalLineW = ctx.measureText(line).width;
        let cursorX = width / 2 - totalLineW / 2;
        ctx.textAlign = 'left';
        for (const w of words) {
          const isCurrent = runningWordCounter === activeWordIdx;
          const isSpoken = runningWordCounter < activeWordIdx;
          const ww = ctx.measureText(w + ' ').width;
          if (isCurrent) {
            ctx.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.92)`;
            ctx.fillRect(cursorX - 4 * s, cy - 26 * s, ww + 2 * s, 34 * s);
            ctx.fillStyle = '#ffffff';
          } else {
            ctx.fillStyle = isSpoken ? '#f8fafc' : 'rgba(226, 232, 240, 0.72)';
          }
          ctx.fillText(w, cursorX, cy);
          cursorX += ww;
          runningWordCounter++;
        }
        ctx.textAlign = 'center';
      } else {
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(line, width / 2, cy);
      }
      cy += 36 * s;
    }
    ctx.restore();
  }

  // Optional audio-reactive waveform
  if (vfx.showWaveform) {
    drawAudioWaveform(ctx, width, height, clampedElapsed, activeAccent, isPlaying);
  }

  // Bottom playback progress bar
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(36 * s, height - 34 * s, width - 72 * s, 6 * s);
  ctx.fillStyle = activeAccent;
  ctx.fillRect(36 * s, height - 34 * s, (width - 72 * s) * globalRatio, 6 * s);

  ctx.restore();
}
