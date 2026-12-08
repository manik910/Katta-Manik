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
  cinemaMode?: boolean;
  cartoonActingMode?: boolean;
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
  cinemaMode: false,
  cartoonActingMode: false,
  aiStyleLabel: 'Studio Neural Pulse',
  sceneOverrides: [],
};

export interface RenderBeat {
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

interface DialogueActingCue {
  mouthOpen: number; // 0 to 1 real-time lip-sync opening driven by active dialogue syllables
  emphasis: number; // 0 to 1 expressive emphasis on exclamation/action words
  isQuestion: boolean;
  isExclamation: boolean;
  resolvedEmotion: NonNullable<RenderBeat['actingEmotion']>;
  activeWord: string;
}

function analyzeDialogueActing(
  spokenLine: string,
  beatProgress: number,
  baseEmotion: RenderBeat['actingEmotion'],
  elapsedSec: number,
  isPlaying: boolean
): DialogueActingCue {
  const cleanLine = (spokenLine || '').trim();
  const words = cleanLine.split(/\s+/).filter(Boolean);
  const safeWordCount = Math.max(words.length, 1);
  const exactPos = clamp(beatProgress, 0, 0.999) * safeWordCount;
  const wordIdx = Math.min(safeWordCount - 1, Math.floor(exactPos));
  const wordFrac = exactPos - wordIdx;
  const activeWord = words[wordIdx] || '';
  const lowerLine = cleanLine.toLowerCase();
  const lowerWord = activeWord.toLowerCase();

  const isQuestion = cleanLine.includes('?') || /^(what|why|how|who|where|wait)\b/.test(lowerWord);
  const isExclamation =
    cleanLine.includes('!') ||
    /\b(roar|roaring|boom|stop|run|no|yes|king|wow|whoa|haha|hahaha)\b/i.test(activeWord);

  // Dynamically match character acting emotion to what the dialogue is actually saying
  let resolvedEmotion: NonNullable<RenderBeat['actingEmotion']> = baseEmotion || 'happy';
  if (/\b(roar|roaring|king|power|mighty|loud)\b/.test(lowerWord) || /\broar\b/.test(lowerLine)) {
    resolvedEmotion = 'roaring';
  } else if (/\b(haha|hehe|laugh|funny|prank|joke|giggle|banana)\b/.test(lowerWord)) {
    resolvedEmotion = 'laughing';
  } else if (/\b(what|wait|whoa|oh no|shock|crazy|impossible)\b/.test(lowerWord) || activeWord.includes('?!')) {
    resolvedEmotion = 'shocked';
  } else if (/\b(sorry|sad|scared|lost|cry|miss|love|father|papa|help)\b/.test(lowerWord)) {
    resolvedEmotion = 'emotional';
  } else if (/\b(brave|stand|fight|storm|protect|hero|fearless)\b/.test(lowerWord)) {
    resolvedEmotion = 'brave';
  }

  if (!isPlaying || !activeWord) {
    return {
      mouthOpen: 0.14 + Math.abs(Math.sin(elapsedSec * 2.1)) * 0.08,
      emphasis: 0.15,
      isQuestion,
      isExclamation,
      resolvedEmotion,
      activeWord,
    };
  }

  // Syllable-driven lip-sync amplitude from vowels & length of current spoken word
  const vowelMatches = lowerWord.match(/[aeiouy]+/g);
  const syllableCount = Math.max(1, Math.min(4, vowelMatches ? vowelMatches.length : 1));
  const isPauseAtEnd = /[.,;:—]$/.test(activeWord) && wordFrac > 0.72;
  const syllableWave = Math.abs(Math.sin(wordFrac * Math.PI * syllableCount));
  const loudVowelBoost = /[ao]/i.test(activeWord) ? 1.18 : 0.92;
  const shoutBoost = isExclamation || activeWord === activeWord.toUpperCase() ? 1.25 : 1.0;

  const mouthOpen = isPauseAtEnd
    ? 0.05
    : clamp(0.16 + syllableWave * 0.74 * loudVowelBoost * shoutBoost, 0.06, 1.0);
  const emphasis = clamp(
    (isExclamation ? 0.85 : 0.35) + syllableWave * 0.3,
    0,
    1
  );

  return {
    mouthOpen,
    emphasis,
    isQuestion,
    isExclamation,
    resolvedEmotion,
    activeWord,
  };
}

function inferAnimalKind(animalKind?: string, speakerName?: string): string {
  if (animalKind && animalKind.trim()) return animalKind.trim().toLowerCase();
  const s = (speakerName || '').toLowerCase();
  if (s.includes('king') || s.includes('papa') || s.includes('father') || s.includes('mufasa')) return 'papa-lion';
  if (s.includes('monkey') || s.includes('rafiki') || s.includes('bobo')) return 'monkey';
  if (s.includes('elephant') || s.includes('jumbo') || s.includes('ellie')) return 'elephant';
  if (s.includes('tiger') || s.includes('shere')) return 'tiger';
  if (s.includes('panda')) return 'panda';
  if (s.includes('fox')) return 'fox';
  if (s.includes('puppy') || s.includes('dog')) return 'puppy';
  return 'lion-cub';
}

function drawDialogueLipSyncAvatar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  animalKind: string,
  cue: DialogueActingCue,
  elapsedSec: number,
  isPlaying: boolean
) {
  ctx.save();
  const headBobY = isPlaying ? -cue.mouthOpen * radius * 0.09 : 0;
  const headTilt = cue.isQuestion
    ? 0.14
    : cue.resolvedEmotion === 'laughing'
      ? Math.sin(elapsedSec * 9) * 0.09
      : cue.resolvedEmotion === 'roaring'
        ? Math.sin(elapsedSec * 22) * 0.05
        : Math.sin(elapsedSec * 3.1) * 0.04;

  ctx.translate(cx, cy + headBobY);

  // Live voice-acting pulse halo behind the speaking character
  const haloR = radius * (1.1 + cue.mouthOpen * 0.16);
  const haloGrad = ctx.createRadialGradient(0, 0, radius * 0.78, 0, 0, haloR);
  haloGrad.addColorStop(0, 'rgba(251, 191, 36, 0.72)');
  haloGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
  ctx.fillStyle = haloGrad;
  ctx.beginPath();
  ctx.arc(0, 0, haloR, 0, Math.PI * 2);
  ctx.fill();

  // Portrait badge backdrop
  ctx.fillStyle = '#1c1917';
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  // Clip inside circular acting medallion
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.94, 0, Math.PI * 2);
  ctx.clip();

  const bgGrad = ctx.createLinearGradient(0, -radius, 0, radius);
  bgGrad.addColorStop(0, '#9a3412');
  bgGrad.addColorStop(1, '#fbbf24');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);

  ctx.rotate(headTilt);

  // Color palette per animal species
  let fur = '#fbbf24';
  let muzzle = '#fef3c7';
  let mane = '#92400e';
  let nose = '#7f1d1d';
  if (animalKind === 'papa-lion') {
    fur = '#f59e0b';
    mane = '#7c2d12';
  } else if (animalKind === 'monkey') {
    fur = '#92400e';
    muzzle = '#fed7aa';
    mane = '#451a03';
  } else if (animalKind === 'elephant') {
    fur = '#94a3b8';
    muzzle = '#e2e8f0';
    mane = '#475569';
  } else if (animalKind === 'tiger') {
    fur = '#ea580c';
    muzzle = '#ffedd5';
    mane = '#1e293b';
  } else if (animalKind === 'panda') {
    fur = '#f8fafc';
    muzzle = '#ffffff';
    mane = '#0f172a';
    nose = '#0f172a';
  } else if (animalKind === 'fox') {
    fur = '#ea580c';
    muzzle = '#fef3c7';
    mane = '#9a3412';
  }

  const r = radius * 0.66;

  // Fluffy lion mane / ears that wiggle while talking
  const earWiggle = cue.mouthOpen * 0.08;
  if (animalKind === 'papa-lion' || animalKind === 'lion-cub') {
    ctx.fillStyle = mane;
    const petals = animalKind === 'papa-lion' ? 12 : 7;
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2 + earWiggle;
      const dist = animalKind === 'papa-lion' ? r * 0.92 : r * 0.72;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * dist, Math.sin(a) * dist, r * (animalKind === 'papa-lion' ? 0.36 : 0.28), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Ears
  ctx.fillStyle = animalKind === 'panda' ? '#0f172a' : fur;
  ctx.beginPath();
  ctx.arc(-r * 0.74, -r * 0.66 - earWiggle * r, r * 0.32, 0, Math.PI * 2);
  ctx.arc(r * 0.74, -r * 0.66 - earWiggle * r, r * 0.32, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fda4af';
  ctx.beginPath();
  ctx.arc(-r * 0.74, -r * 0.66 - earWiggle * r, r * 0.17, 0, Math.PI * 2);
  ctx.arc(r * 0.74, -r * 0.66 - earWiggle * r, r * 0.17, 0, Math.PI * 2);
  ctx.fill();

  // Head sphere with 3D highlight
  const headGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.1, 0, 0, r * 1.05);
  headGrad.addColorStop(0, muzzle);
  headGrad.addColorStop(0.5, fur);
  headGrad.addColorStop(1, mane);
  ctx.fillStyle = headGrad;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.04, r * 0.95, r * 0.88, 0, 0, Math.PI * 2);
  ctx.fill();

  // Natural blinking cycle + emotion eye shapes
  const blinkCycle = elapsedSec % 3.4;
  const isBlinking = blinkCycle > 3.24;
  const eyeY = -r * 0.14;
  const eyeX = r * 0.36;

  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(dir * eyeX, eyeY);
    if (isBlinking || cue.resolvedEmotion === 'laughing') {
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = Math.max(2, r * 0.11);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, r * 0.04, r * 0.19, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
    } else {
      const eyeH = cue.resolvedEmotion === 'shocked' ? r * 0.27 : r * 0.22;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.21, eyeH, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.arc(dir * -r * 0.02, 0, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(dir * -r * 0.02, 0, r * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-r * 0.06, -r * 0.06, r * 0.055, 0, Math.PI * 2);
      ctx.fill();
    }

    // Animated Eyebrow matching dialogue emotion
    const browLift = -r * (0.34 + cue.emphasis * 0.08);
    const browSlope =
      cue.resolvedEmotion === 'roaring' || cue.resolvedEmotion === 'brave'
        ? dir * -0.32
        : cue.resolvedEmotion === 'emotional'
          ? dir * 0.34
          : cue.isQuestion && dir === 1
            ? -0.25
            : 0;
    ctx.strokeStyle = mane;
    ctx.lineWidth = Math.max(2.2, r * 0.11);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.18, browLift - browSlope * r * 0.22);
    ctx.lineTo(r * 0.18, browLift + browSlope * r * 0.22);
    ctx.stroke();
    ctx.restore();
  }

  // Muzzle & Nose
  ctx.fillStyle = muzzle;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.32, r * 0.52, r * 0.38, 0, 0, Math.PI * 2);
  ctx.fill();

  // LIVE TALKING MOUTH (real-time lip-sync driven by active dialogue syllables!)
  const mouthW = r * (0.24 + cue.mouthOpen * 0.22 + (cue.resolvedEmotion === 'roaring' ? 0.1 : 0));
  const mouthH = r * (0.06 + cue.mouthOpen * 0.32 + (cue.resolvedEmotion === 'roaring' ? 0.08 : 0));
  const mouthY = r * (0.38 + cue.mouthOpen * 0.06);

  ctx.fillStyle = '#450a0a';
  ctx.beginPath();
  ctx.ellipse(0, mouthY, mouthW, mouthH, 0, 0, Math.PI * 2);
  ctx.fill();

  if (cue.mouthOpen > 0.26) {
    // Expressive tongue & teeth visible when speaking/roaring
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.ellipse(0, mouthY + mouthH * 0.42, mouthW * 0.56, mouthH * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-mouthW * 0.52, mouthY - mouthH * 0.85, mouthW * 1.04, mouthH * 0.32);
  }

  // Cute Nose
  ctx.fillStyle = nose;
  ctx.beginPath();
  ctx.moveTo(-r * 0.16, r * 0.08);
  ctx.lineTo(r * 0.16, r * 0.08);
  ctx.lineTo(0, r * 0.24);
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  // Golden border ring
  ctx.strokeStyle = isPlaying ? '#fde047' : '#f59e0b';
  ctx.lineWidth = Math.max(3, radius * 0.08);
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.96, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

function drawCartoonActingScene(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  width: number,
  height: number,
  elapsedSec: number,
  beatProgress: number,
  cue: DialogueActingCue,
  speed: number,
  isPlaying: boolean,
  alpha = 1
) {
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);

  if (!img) {
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, '#7c2d12');
    bg.addColorStop(0.55, '#f59e0b');
    bg.addColorStop(1, '#1c1917');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
    return;
  }

  const t = isPlaying ? elapsedSec * speed : 0.4;
  const emotion = cue.resolvedEmotion;
  // Dialogue-synced breathing + live syllable squash-and-stretch impulse
  const breath = Math.sin(t * 3.1) * 0.015;
  const syllablePush = isPlaying ? cue.mouthOpen * 0.028 : 0;

  let scaleX = 1.07 + breath + syllablePush;
  let scaleY = 1.07 + breath - syllablePush * 0.42;
  let offsetX = 0;
  let offsetY = isPlaying ? -cue.mouthOpen * height * 0.014 : 0;
  let rotateRad = cue.isQuestion
    ? 0.032
    : isPlaying
      ? Math.sin(t * 2.8) * 0.015 + (cue.isExclamation ? Math.sin(t * 14) * 0.01 : 0)
      : 0;

  if (emotion === 'roaring') {
    const surge = Math.max(cue.emphasis, Math.sin(clamp(beatProgress * 1.4, 0, 1) * Math.PI));
    scaleX += 0.1 * surge + 0.05 * beatProgress;
    scaleY += 0.1 * surge + 0.05 * beatProgress;
    if (isPlaying) {
      offsetX += Math.sin(t * 34) * width * 0.008 * surge;
      offsetY += Math.cos(t * 29) * height * 0.007 * surge;
    }
    rotateRad = Math.sin(t * 6) * 0.02 * surge;
  } else if (emotion === 'shocked') {
    const pop = beatProgress < 0.2 ? beatProgress / 0.2 : 1;
    scaleX += 0.12 * pop;
    scaleY += 0.09 * pop;
    if (isPlaying && (beatProgress < 0.55 || cue.isExclamation)) {
      offsetX += Math.sin(t * 42) * width * 0.011;
    }
    rotateRad = Math.sin(t * 11) * 0.028;
  } else if (emotion === 'laughing') {
    const hop = isPlaying ? Math.max(cue.mouthOpen * 0.7, Math.abs(Math.sin(t * 8.4))) : 0;
    scaleX += 0.05 + hop * 0.034;
    scaleY += 0.05 - hop * 0.018;
    offsetY -= hop * height * 0.024;
    rotateRad = isPlaying ? Math.sin(t * 4.5) * 0.026 : 0;
  } else if (emotion === 'brave') {
    scaleX += 0.13 * beatProgress + cue.emphasis * 0.03;
    scaleY += 0.13 * beatProgress + cue.emphasis * 0.03;
    offsetY -= beatProgress * height * 0.022;
    rotateRad = Math.sin(t * 1.6) * 0.009;
  } else if (emotion === 'emotional') {
    scaleX += 0.08 * beatProgress;
    scaleY += 0.08 * beatProgress;
    rotateRad = -0.018 * Math.sin(t * 1.2);
  } else {
    scaleX += 0.06 * beatProgress;
    scaleY += 0.06 * beatProgress;
    offsetX = Math.sin(t * 1.5) * width * 0.014;
  }

  const imgRatio = img.width / Math.max(img.height, 1);
  const targetRatio = width / Math.max(height, 1);
  let baseW = width;
  let baseH = height;
  if (imgRatio > targetRatio) {
    baseW = height * imgRatio;
  } else {
    baseH = width / imgRatio;
  }

  ctx.translate(width / 2 + offsetX, height / 2 + offsetY);
  ctx.rotate(rotateRad);
  ctx.scale(scaleX, scaleY);
  ctx.drawImage(img, -baseW / 2, -baseH / 2, baseW, baseH);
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

  const dialogueCue = analyzeDialogueActing(
    beat?.spokenLine || beat?.onScreenText || '',
    beatProgress,
    beat?.actingEmotion,
    clampedElapsed,
    isPlaying
  );

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // Transition window at the start of beats 2..N
  const transWindow = 0.16;
  const inTransition = beatIdx > 0 && beatProgress < transWindow;
  const tNorm = inTransition ? beatProgress / transWindow : 1;

  if (characterCanvas && characterFullStage) {
    // Full 3D Studio Stage renders background, pedestal, lighting & character
    ctx.drawImage(characterCanvas, 0, 0, width, height);
  } else if (vfx.cartoonActingMode) {
    // 2.5D Dialogue-Synced Image-to-Acting Cartoon Animation Engine
    ctx.filter = 'contrast(1.08) saturate(1.18)';
    if (inTransition && prevImg && prevImg !== activeImg) {
      drawCartoonActingScene(
        ctx,
        prevImg,
        width,
        height,
        clampedElapsed,
        1,
        dialogueCue,
        vfx.motionSpeed,
        isPlaying,
        1
      );
      drawCartoonActingScene(
        ctx,
        activeImg,
        width,
        height,
        clampedElapsed,
        beatProgress,
        dialogueCue,
        vfx.motionSpeed,
        isPlaying,
        tNorm
      );
    } else {
      drawCartoonActingScene(
        ctx,
        activeImg,
        width,
        height,
        clampedElapsed,
        beatProgress,
        dialogueCue,
        vfx.motionSpeed,
        isPlaying,
        1
      );
    }
    ctx.filter = 'none';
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

  // Scale factor relative to 720px reference short edge so both 9:16 Short and 16:9 Long look razor-sharp
  const isLandscape = width > height;
  const s = isLandscape ? height / 720 : width / 720;
  const rgb = hexToRgb(activeAccent);

  // THEATRICAL CINEMA MOVIE SCENE MODE (Anamorphic Letterbox, Lens Flare, Scene Slugline & Film Dialogue Subtitles)
  if (vfx.cinemaMode) {
    // Deep radial cinema vignette
    const vig = ctx.createRadialGradient(
      width * 0.5,
      height * 0.48,
      Math.min(width, height) * 0.25,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.78
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(0.68, 'rgba(0,0,0,0.22)');
    vig.addColorStop(1, 'rgba(0,0,0,0.68)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);

    // Subtle anamorphic horizontal lens flare streak
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const flareY = height * (0.28 + 0.08 * Math.sin(clampedElapsed * 0.45));
    const flareGrad = ctx.createLinearGradient(0, flareY - 24 * s, 0, flareY + 24 * s);
    flareGrad.addColorStop(0, 'rgba(0,0,0,0)');
    flareGrad.addColorStop(0.5, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.16)`);
    flareGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = flareGrad;
    ctx.fillRect(0, flareY - 24 * s, width, 48 * s);
    ctx.restore();

    // Subtle 35mm organic film grain specks
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    const grainSeed = Math.floor(clampedElapsed * 24);
    for (let g = 0; g < 48; g++) {
      const gx = ((grainSeed * 97 + g * 263) % 997) / 997 * width;
      const gy = ((grainSeed * 53 + g * 419) % 991) / 991 * height;
      ctx.fillRect(gx, gy, 2 * s, 2 * s);
    }
    ctx.restore();

    // Anamorphic Cinema Letterbox Bars (top & bottom)
    const barH = Math.round(height * (isLandscape ? 0.115 : 0.09));
    ctx.fillStyle = '#03050a';
    ctx.fillRect(0, 0, width, barH);
    ctx.fillRect(0, height - barH, width, barH);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, barH, width, 1);
    ctx.fillRect(0, height - barH, width, 1);

    // Top Letterbox Cinema Slate: Scene Slugline (left) + Camera Shot & @channel (right)
    const sceneSlate = (
      beat?.slugline ||
      `SCENE 0${beatIdx + 1} · ${beat?.onScreenText || 'CINEMA SEQUENCE'}`
    ).toUpperCase();
    ctx.font = `600 ${Math.round((isLandscape ? 18 : 19) * s)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = 'rgba(241, 245, 249, 0.88)';
    ctx.textAlign = 'left';
    ctx.fillText(sceneSlate.slice(0, isLandscape ? 54 : 30), 28 * s, barH * 0.62);

    const shotMeta = `${(beat?.shotType || '35MM ANAMORPHIC').toUpperCase().slice(0, 22)} · @${(channelName || 'kattamanik').trim()}`;
    ctx.font = `500 ${Math.round((isLandscape ? 16 : 17) * s)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = activeAccent;
    ctx.textAlign = 'right';
    ctx.fillText(shotMeta, width - 28 * s, barH * 0.62);

    // Opening Film Studio Title Card fade-in during first 1.9 seconds of Scene 1
    if (beatIdx === 0 && clampedElapsed < 1.9) {
      const fadeAlpha =
        clampedElapsed < 0.45
          ? clampedElapsed / 0.45
          : clampedElapsed > 1.35
            ? Math.max(0, (1.9 - clampedElapsed) / 0.55)
            : 1;
      ctx.save();
      ctx.globalAlpha = fadeAlpha;
      ctx.textAlign = 'center';
      ctx.font = `600 ${Math.round(18 * s)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = activeAccent;
      ctx.fillText(`A ${(channelName || 'KATTA MANIK').toUpperCase()} AI FILM`, width / 2, barH + 54 * s);
      ctx.restore();
    }

    // Theatrical Cinema Subtitles above the bottom letterbox bar
    if (beat) {
      const subFade = clamp(beatProgress / 0.1, 0, 1);
      ctx.save();
      ctx.globalAlpha = subFade;
      ctx.textAlign = 'center';

      const speakerName = (beat.speaker || '').trim().toUpperCase();
      const dialogueText = (beat.spokenLine || beat.onScreenText || '').trim();
      ctx.font = `600 ${Math.round((isLandscape ? 27 : 28) * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const subLines = wrapText(
        ctx,
        dialogueText,
        width - (isLandscape ? 160 : 84) * s,
        isLandscape ? 2 : 3
      );

      const lineH = Math.round(36 * s);
      const blockBottomY = height - barH - 26 * s;
      const blockTopY = blockBottomY - (subLines.length - 1) * lineH;

      // Subtle translucent cinema subtitle backdrop strip
      if (subLines.length > 0) {
        const widest = Math.max(...subLines.map((l) => ctx.measureText(l).width));
        const boxPadX = 22 * s;
        const speakerGap = speakerName ? 28 * s : 0;
        ctx.fillStyle = 'rgba(3, 5, 10, 0.72)';
        ctx.fillRect(
          width / 2 - widest / 2 - boxPadX,
          blockTopY - 30 * s - speakerGap,
          widest + boxPadX * 2,
          subLines.length * lineH + 18 * s + speakerGap
        );
      }

      // Speaker label in warm cinema gold / accent
      if (speakerName) {
        ctx.font = `700 ${Math.round(17 * s)}px "JetBrains Mono", monospace`;
        ctx.fillStyle = activeAccent;
        ctx.fillText(speakerName, width / 2, blockTopY - 34 * s);
      }

      // Crisp white theatrical subtitles with subtle drop shadow
      ctx.font = `600 ${Math.round((isLandscape ? 27 : 28) * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.shadowColor = 'rgba(0,0,0,0.92)';
      ctx.shadowBlur = 10 * s;
      ctx.shadowOffsetY = 2 * s;
      ctx.fillStyle = '#ffffff';
      let sy = blockTopY;
      for (const sLine of subLines) {
        ctx.fillText(sLine, width / 2, sy);
        sy += lineH;
      }
      ctx.restore();
    }

    // Bottom Letterbox Footer: Timecode (left) + Sleek Progress Scrubber (right)
    const timecode = `00:${String(Math.floor(clampedElapsed)).padStart(2, '0')} / 00:${String(Math.floor(safeTotal)).padStart(2, '0')}`;
    ctx.font = `500 ${Math.round(15 * s)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.78)';
    ctx.textAlign = 'left';
    ctx.fillText(timecode, 28 * s, height - barH * 0.42);

    const progX = 160 * s;
    const progW = Math.max(80 * s, width - progX - 28 * s);
    const progY = height - barH * 0.52;
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(progX, progY, progW, 4 * s);
    ctx.fillStyle = activeAccent;
    ctx.fillRect(progX, progY, progW * globalRatio, 4 * s);

    ctx.restore();
    return;
  }

  // TRENDING 3D CARTOON IMAGE-TO-ACTING MODE (Dialogue-Synced Acting, Live Lip-Sync Character Portrait, Roar Rings & Expressive Dialogue Box)
  if (vfx.cartoonActingMode) {
    const emotion = dialogueCue.resolvedEmotion;

    // Emotion-driven dynamic cartoon atmosphere FX
    ctx.save();
    if (emotion === 'roaring') {
      // Golden sonic roar shockwave rings synced to dialogue roar energy
      const ringCycle = (clampedElapsed * 1.6) % 1;
      for (let r = 0; r < 3; r++) {
        const p = (ringCycle + r * 0.33) % 1;
        const rad = p * Math.max(width, height) * (0.56 + dialogueCue.emphasis * 0.12);
        ctx.strokeStyle = `rgba(251, 191, 36, ${((1 - p) * 0.62).toFixed(3)})`;
        ctx.lineWidth = Math.max(2, (8 - p * 6) * s);
        ctx.beginPath();
        ctx.arc(width * 0.5, height * 0.44, rad, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (emotion === 'shocked') {
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.30)';
      ctx.lineWidth = 3 * s;
      const spokes = 22;
      for (let i = 0; i < spokes; i++) {
        const ang = (i / spokes) * Math.PI * 2 + clampedElapsed * 0.6;
        const rInner = Math.min(width, height) * 0.34;
        const rOuter = Math.max(width, height) * 0.8;
        ctx.beginPath();
        ctx.moveTo(width * 0.5 + Math.cos(ang) * rInner, height * 0.46 + Math.sin(ang) * rInner);
        ctx.lineTo(width * 0.5 + Math.cos(ang) * rOuter, height * 0.46 + Math.sin(ang) * rOuter);
        ctx.stroke();
      }
    } else if (emotion === 'brave') {
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.34)';
      ctx.lineWidth = 2 * s;
      for (let d = 0; d < 28; d++) {
        const dx = ((d * 89 + clampedElapsed * 180) % (width + 120)) - 60;
        const dy = ((d * 137 + clampedElapsed * 720) % (height + 160)) - 80;
        ctx.beginPath();
        ctx.moveTo(dx, dy);
        ctx.lineTo(dx - 16 * s, dy + 42 * s);
        ctx.stroke();
      }
    } else {
      for (let sp = 0; sp < 18; sp++) {
        const px = ((Math.sin(sp * 3.7 + clampedElapsed * 0.7) * 0.45 + 0.5) * width);
        const py = ((height - ((clampedElapsed * (45 + (sp % 5) * 18) + sp * 91) % height)));
        const pr = (3 + (sp % 4) * 1.8) * s;
        const glow = ctx.createRadialGradient(px, py, 0, px, py, pr * 3.6);
        glow.addColorStop(0, 'rgba(255, 251, 235, 0.92)');
        glow.addColorStop(0.45, 'rgba(251, 191, 36, 0.55)');
        glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(px, py, pr * 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // Top Channel Tag + Live Acting Indicator with Speaking Equalizer
    const brandHandle = `@${(channelName || 'kattamanik').trim()}`;
    ctx.font = `700 ${Math.round(22 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const bw = ctx.measureText(brandHandle).width;
    ctx.fillStyle = 'rgba(12, 16, 28, 0.76)';
    ctx.fillRect(28 * s, 30 * s, bw + 30 * s, 42 * s);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(28 * s, 30 * s, 5 * s, 42 * s);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.fillText(brandHandle, 44 * s, 58 * s);

    // Top-right Scene Acting Slate + real dialogue-synced speaking equalizer
    const sceneLabel = `ACTING · ${emotion.toUpperCase()}`;
    ctx.font = `700 ${Math.round(17 * s)}px "JetBrains Mono", monospace`;
    const slW = ctx.measureText(sceneLabel).width;
    const badgeW = slW + 54 * s;
    const badgeX = width - 28 * s - badgeW;
    ctx.fillStyle = 'rgba(12, 16, 28, 0.78)';
    ctx.fillRect(badgeX, 30 * s, badgeW, 42 * s);
    for (let b = 0; b < 3; b++) {
      const bh = isPlaying
        ? (6 + dialogueCue.mouthOpen * (14 + b * 4)) * s
        : 10 * s;
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(badgeX + (14 + b * 8) * s, 58 * s - bh, 5 * s, bh);
    }
    ctx.fillStyle = '#fef3c7';
    ctx.textAlign = 'right';
    ctx.fillText(sceneLabel, width - 42 * s, 57 * s);

    // Expressive Cartoon Action Callout Pop (e.g., "ROAR!", "WHAT?!", "HAHA!")
    const actionWord = (beat?.actingAction || '').trim().toUpperCase();
    if (actionWord && beatProgress > 0.08 && beatProgress < 0.78) {
      const popIn = clamp((beatProgress - 0.08) / 0.12, 0, 1);
      const bounceScale = 0.7 + 0.35 * Math.sin(popIn * Math.PI * 0.75) + dialogueCue.emphasis * 0.06;
      ctx.save();
      ctx.translate(width * 0.5, height * (isLandscape ? 0.2 : 0.165));
      ctx.rotate(-0.045);
      ctx.scale(bounceScale, bounceScale);
      ctx.font = `900 ${Math.round((isLandscape ? 46 : 52) * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 10 * s;
      ctx.strokeStyle = '#451a03';
      ctx.strokeText(actionWord, 0, 0);
      ctx.fillStyle = '#fde047';
      ctx.fillText(actionWord, 0, 0);
      ctx.restore();
    }

    // Vibrant 3D Cartoon Dialogue Box + LIVE LIP-SYNCING CHARACTER PORTRAIT
    if (beat) {
      const speakerTag = (beat.speaker || 'LEO').trim().toUpperCase();
      const lineText = (beat.spokenLine || beat.onScreenText || '').trim();
      const animalKind = inferAnimalKind(beat.animalKind, beat.speaker);
      const avatarR = Math.round((isLandscape ? 52 : 58) * s);

      ctx.save();
      ctx.font = `800 ${Math.round((isLandscape ? 28 : 31) * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const boxX = (isLandscape ? 64 : 28) * s;
      const boxW = width - boxX * 2;
      const textLeftPad = avatarR * 2 + 28 * s;
      const dLines = wrapText(
        ctx,
        lineText,
        boxW - textLeftPad - 24 * s,
        isLandscape ? 2 : 3
      );
      const lineH = Math.round(39 * s);
      const boxBottomY = height - (isLandscape ? 48 : 66) * s;
      const boxH = Math.max(avatarR * 2 + 16 * s, dLines.length * lineH + 46 * s);
      const boxTopY = boxBottomY - boxH;

      // Dark warm cinema-cartoon dialogue plate with amber top highlight
      ctx.fillStyle = 'rgba(15, 18, 30, 0.86)';
      ctx.fillRect(boxX, boxTopY, boxW, boxH);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(boxX, boxTopY, boxW, 5 * s);

      // Character Speaker Nameplate
      ctx.font = `800 ${Math.round(17 * s)}px "JetBrains Mono", monospace`;
      const spLabel = `${speakerTag} · SPEAKING`;
      const spW = ctx.measureText(spLabel).width + 28 * s;
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(boxX + textLeftPad, boxTopY - 25 * s, spW, 28 * s);
      ctx.fillStyle = '#1c1917';
      ctx.textAlign = 'left';
      ctx.fillText(spLabel, boxX + textLeftPad + 14 * s, boxTopY - 5 * s);

      // Live Lip-Syncing Animated Cartoon Character Head inside Dialogue Card
      drawDialogueLipSyncAvatar(
        ctx,
        boxX + avatarR + 14 * s,
        boxTopY + boxH / 2,
        avatarR,
        animalKind,
        dialogueCue,
        clampedElapsed,
        isPlaying
      );

      // Bold cartoon dialogue lines with karaoke active-word highlight
      ctx.font = `800 ${Math.round((isLandscape ? 28 : 31) * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const allWords = lineText.split(/\s+/).filter(Boolean);
      const activeIdx = Math.min(allWords.length - 1, Math.floor(beatProgress * allWords.length));
      let wordCounter = 0;
      let ty = boxTopY + Math.max(46 * s, (boxH - dLines.length * lineH) / 2 + 28 * s);

      for (const dl of dLines) {
        const words = dl.split(/\s+/);
        let cxCursor = boxX + textLeftPad;
        ctx.textAlign = 'left';
        for (const w of words) {
          const isCur = wordCounter === activeIdx;
          const ww = ctx.measureText(w + ' ').width;
          ctx.lineWidth = 4.5 * s;
          ctx.strokeStyle = 'rgba(0,0,0,0.85)';
          ctx.strokeText(w, cxCursor, ty);
          ctx.fillStyle = isCur ? '#fde047' : '#ffffff';
          ctx.fillText(w, cxCursor, ty);
          cxCursor += ww;
          wordCounter++;
        }
        ty += lineH;
      }
      ctx.restore();
    }

    // Sleek Amber Progress Bar
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(28 * s, height - 26 * s, width - 56 * s, 6 * s);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(28 * s, height - 26 * s, (width - 56 * s) * globalRatio, 6 * s);

    ctx.restore();
    return;
  }

  // Top Bar: Channel Branding Watermark & Timer
  const brandText = `@${(channelName || 'Katta Manik').trim()}`;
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
    ctx.translate(width / 2, (isLandscape ? height * 0.67 : height * 0.715) + headlineOffsetY);
    ctx.scale(headlineScale, headlineScale);
    ctx.globalAlpha = headlineAlpha;
    ctx.textAlign = 'center';
    ctx.font = `700 ${Math.round((isLandscape ? 38 : 42) * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;

    if (vfx.captionAnim === 'neon-glow') {
      ctx.shadowColor = activeAccent;
      ctx.shadowBlur = 22 * s;
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 10 * s;
    }

    const titleLines = wrapText(ctx, shownHeadline, width - (isLandscape ? 160 : 96) * s, isLandscape ? 1 : 2);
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
    ctx.font = `500 ${Math.round((isLandscape ? 25 : 27) * s)}px "DM Sans", system-ui, sans-serif`;
    const capLines = wrapText(
      ctx,
      beat.spokenLine,
      width - (isLandscape ? 180 : 92) * s,
      isLandscape ? 2 : 3
    );
    const allWords = beat.spokenLine.trim().split(/\s+/).filter(Boolean);
    const activeWordIdx = Math.min(
      allWords.length - 1,
      Math.floor(beatProgress * allWords.length)
    );

    let cy = isLandscape ? height * 0.785 : height * 0.825;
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
