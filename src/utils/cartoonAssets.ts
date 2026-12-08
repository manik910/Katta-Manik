import cartoonLionFriendsImg from '../assets/images/cartoon_lion_friends_1796727725696.jpg';
import cartoonLionKingImg from '../assets/images/cartoon_lion_king_1796727725354.jpg';

export type CartoonAnimalKind =
  | 'lion-cub'
  | 'papa-lion'
  | 'monkey'
  | 'elephant'
  | 'tiger'
  | 'panda'
  | 'fox'
  | 'puppy';

export type CartoonEmotion =
  | 'happy'
  | 'roaring'
  | 'shocked'
  | 'brave'
  | 'emotional'
  | 'laughing';

export type CartoonBackdrop =
  | 'savanna-sunrise'
  | 'jungle-waterfall'
  | 'storm-cliff'
  | 'sunset-pride-rock'
  | 'starry-campfire'
  | 'sunny-village';

export type StudioLionPhotoKey = 'none' | 'lion-friends' | 'lion-king';

export interface CartoonSceneArtSpec {
  animalKind: CartoonAnimalKind;
  secondaryAnimalKind?: CartoonAnimalKind | 'none';
  emotion: CartoonEmotion;
  backdrop: CartoonBackdrop;
  useStudioLionPhoto?: StudioLionPhotoKey;
  furPrimary?: string;
  furSecondary?: string;
  accentColor?: string;
  actionBadge?: string;
  sceneCaption?: string;
  isLandscape?: boolean;
}

export const STUDIO_CARTOON_PHOTOS: Record<Exclude<StudioLionPhotoKey, 'none'>, string> = {
  'lion-friends': cartoonLionFriendsImg,
  'lion-king': cartoonLionKingImg,
};

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getBackdropPalette(backdrop: CartoonBackdrop): {
  skyTop: string;
  skyMid: string;
  skyBot: string;
  sunColor: string;
  groundTop: string;
  groundBot: string;
  rimLight: string;
} {
  switch (backdrop) {
    case 'jungle-waterfall':
      return {
        skyTop: '#0ea5e9',
        skyMid: '#38bdf8',
        skyBot: '#fef08a',
        sunColor: '#fef9c3',
        groundTop: '#166534',
        groundBot: '#052e16',
        rimLight: '#fde047',
      };
    case 'storm-cliff':
      return {
        skyTop: '#0f172a',
        skyMid: '#1e3a8a',
        skyBot: '#3b82f6',
        sunColor: '#93c5fd',
        groundTop: '#334155',
        groundBot: '#0f172a',
        rimLight: '#60a5fa',
      };
    case 'sunset-pride-rock':
      return {
        skyTop: '#7c2d12',
        skyMid: '#ea580c',
        skyBot: '#fde047',
        sunColor: '#fff7ed',
        groundTop: '#78350f',
        groundBot: '#451a03',
        rimLight: '#fbbf24',
      };
    case 'starry-campfire':
      return {
        skyTop: '#090d1f',
        skyMid: '#1e1b4b',
        skyBot: '#4c1d95',
        sunColor: '#e0e7ff',
        groundTop: '#312e81',
        groundBot: '#0f172a',
        rimLight: '#f59e0b',
      };
    case 'sunny-village':
      return {
        skyTop: '#0284c7',
        skyMid: '#7dd3fc',
        skyBot: '#fef3c7',
        sunColor: '#ffffff',
        groundTop: '#15803d',
        groundBot: '#14532d',
        rimLight: '#fde047',
      };
    case 'savanna-sunrise':
    default:
      return {
        skyTop: '#9a3412',
        skyMid: '#f97316',
        skyBot: '#fef08a',
        sunColor: '#fffbeb',
        groundTop: '#b45309',
        groundBot: '#451a03',
        rimLight: '#fcd34d',
      };
  }
}

function getAnimalColors(
  kind: CartoonAnimalKind,
  furPrimary?: string,
  furSecondary?: string
): { main: string; light: string; mane: string; earInner: string; nose: string } {
  switch (kind) {
    case 'papa-lion':
      return {
        main: furPrimary || '#f59e0b',
        light: furSecondary || '#fde68a',
        mane: '#7c2d12',
        earInner: '#fca5a5',
        nose: '#7f1d1d',
      };
    case 'monkey':
      return {
        main: furPrimary || '#92400e',
        light: furSecondary || '#fed7aa',
        mane: '#78350f',
        earInner: '#fdba74',
        nose: '#451a03',
      };
    case 'elephant':
      return {
        main: furPrimary || '#94a3b8',
        light: furSecondary || '#e2e8f0',
        mane: '#64748b',
        earInner: '#f9a8d4',
        nose: '#64748b',
      };
    case 'tiger':
      return {
        main: furPrimary || '#ea580c',
        light: furSecondary || '#ffedd5',
        mane: '#1e293b',
        earInner: '#fda4af',
        nose: '#be123c',
      };
    case 'panda':
      return {
        main: furPrimary || '#f8fafc',
        light: furSecondary || '#ffffff',
        mane: '#0f172a',
        earInner: '#1e293b',
        nose: '#0f172a',
      };
    case 'fox':
      return {
        main: furPrimary || '#ea580c',
        light: furSecondary || '#fef3c7',
        mane: '#9a3412',
        earInner: '#fed7aa',
        nose: '#0f172a',
      };
    case 'puppy':
      return {
        main: furPrimary || '#d97706',
        light: furSecondary || '#fef3c7',
        mane: '#92400e',
        earInner: '#fca5a5',
        nose: '#1e293b',
      };
    case 'lion-cub':
    default:
      return {
        main: furPrimary || '#fbbf24',
        light: furSecondary || '#fef3c7',
        mane: '#b45309',
        earInner: '#fda4af',
        nose: '#991b1b',
      };
  }
}

function renderCharacterSvg(
  kind: CartoonAnimalKind,
  emotion: CartoonEmotion,
  cx: number,
  cy: number,
  scale: number,
  idPrefix: string,
  furPrimary?: string,
  furSecondary?: string
): string {
  const c = getAnimalColors(kind, furPrimary, furSecondary);
  const hasBigMane = kind === 'papa-lion';
  const hasCubTuft = kind === 'lion-cub';
  const isElephant = kind === 'elephant';
  const isTiger = kind === 'tiger';
  const isPanda = kind === 'panda';
  const isFox = kind === 'fox';
  const isMonkey = kind === 'monkey';

  // Eyes & eyebrows per emotion
  const eyeScaleY = emotion === 'laughing' ? 0.16 : emotion === 'shocked' ? 1.28 : 1;
  const pupilR = emotion === 'shocked' ? 11 : 17;
  const leftBrowRot =
    emotion === 'roaring' || emotion === 'brave'
      ? 18
      : emotion === 'emotional'
        ? -18
        : emotion === 'shocked'
          ? -14
          : -6;
  const rightBrowRot = -leftBrowRot;

  // Mouth path per emotion
  let mouthSvg = '';
  if (emotion === 'roaring') {
    mouthSvg = `
      <ellipse cx="0" cy="48" rx="46" ry="42" fill="#450a0a" stroke="#7f1d1d" stroke-width="5"/>
      <path d="M -28 24 L -20 42 L -12 24 Z M 12 24 L 20 42 L 28 24 Z" fill="#ffffff"/>
      <ellipse cx="0" cy="70" rx="26" ry="15" fill="#fb7185"/>
    `;
  } else if (emotion === 'shocked') {
    mouthSvg = `
      <ellipse cx="0" cy="46" rx="26" ry="34" fill="#450a0a" stroke="#7f1d1d" stroke-width="4"/>
      <ellipse cx="0" cy="64" rx="15" ry="9" fill="#fb7185"/>
    `;
  } else if (emotion === 'laughing' || emotion === 'happy') {
    mouthSvg = `
      <path d="M -42 30 Q 0 88 42 30 Q 0 46 -42 30 Z" fill="#7f1d1d" stroke="#450a0a" stroke-width="4"/>
      <path d="M -20 56 Q 0 74 20 56 Q 0 48 -20 56 Z" fill="#fb7185"/>
      <path d="M -38 30 Q 0 44 38 30" fill="none" stroke="#ffffff" stroke-width="6" stroke-linecap="round"/>
    `;
  } else if (emotion === 'emotional') {
    mouthSvg = `
      <path d="M -26 48 Q 0 34 26 48" fill="none" stroke="#450a0a" stroke-width="6" stroke-linecap="round"/>
      <circle cx="-48" cy="14" r="7" fill="#38bdf8" opacity="0.88"/>
      <circle cx="48" cy="14" r="7" fill="#38bdf8" opacity="0.88"/>
    `;
  } else {
    // brave
    mouthSvg = `
      <path d="M -32 42 Q 0 56 32 38" fill="none" stroke="#450a0a" stroke-width="7" stroke-linecap="round"/>
    `;
  }

  // Fluffy royal mane for Papa Lion
  let maneSvg = '';
  if (hasBigMane) {
    const spikes: string[] = [];
    const numPetals = 16;
    for (let i = 0; i < numPetals; i++) {
      const ang = (i / numPetals) * Math.PI * 2;
      const mx = Math.cos(ang) * 142;
      const my = Math.sin(ang) * 148 - 10;
      spikes.push(
        `<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="54" fill="url(#${idPrefix}_maneGrad)"/>`
      );
    }
    maneSvg = `<g>${spikes.join('')}</g>`;
  } else if (hasCubTuft) {
    maneSvg = `
      <path d="M -42 -112 Q -10 -168 10 -122 Q 36 -170 46 -112 Q 70 -124 58 -92 L -56 -92 Q -68 -124 -42 -112 Z" fill="url(#${idPrefix}_maneGrad)"/>
      <circle cx="-118" cy="18" r="36" fill="url(#${idPrefix}_furGrad)"/>
      <circle cx="118" cy="18" r="36" fill="url(#${idPrefix}_furGrad)"/>
    `;
  }

  // Ears per animal
  let earsSvg = '';
  if (isElephant) {
    earsSvg = `
      <ellipse cx="-155" cy="-10" rx="82" ry="102" transform="rotate(-14 -155 -10)" fill="url(#${idPrefix}_furGrad)" stroke="#475569" stroke-width="4"/>
      <ellipse cx="-150" cy="-6" rx="58" ry="74" transform="rotate(-14 -150 -6)" fill="${c.earInner}" opacity="0.82"/>
      <ellipse cx="155" cy="-10" rx="82" ry="102" transform="rotate(14 155 -10)" fill="url(#${idPrefix}_furGrad)" stroke="#475569" stroke-width="4"/>
      <ellipse cx="150" cy="-6" rx="58" ry="74" transform="rotate(14 150 -6)" fill="${c.earInner}" opacity="0.82"/>
    `;
  } else if (isFox) {
    earsSvg = `
      <polygon points="-108,-60 -132,-165 -36,-104" fill="url(#${idPrefix}_furGrad)"/>
      <polygon points="-98,-72 -114,-140 -52,-102" fill="${c.earInner}"/>
      <polygon points="108,-60 132,-165 36,-104" fill="url(#${idPrefix}_furGrad)"/>
      <polygon points="98,-72 114,-140 52,-102" fill="${c.earInner}"/>
    `;
  } else if (isMonkey) {
    earsSvg = `
      <circle cx="-126" cy="-12" r="42" fill="url(#${idPrefix}_furGrad)"/>
      <circle cx="-124" cy="-12" r="26" fill="${c.earInner}"/>
      <circle cx="126" cy="-12" r="42" fill="url(#${idPrefix}_furGrad)"/>
      <circle cx="124" cy="-12" r="26" fill="${c.earInner}"/>
    `;
  } else {
    const earFill = isPanda ? '#0f172a' : `url(#${idPrefix}_furGrad)`;
    earsSvg = `
      <circle cx="-94" cy="-98" r="44" fill="${earFill}"/>
      <circle cx="-92" cy="-96" r="24" fill="${c.earInner}"/>
      <circle cx="94" cy="-98" r="44" fill="${earFill}"/>
      <circle cx="92" cy="-96" r="24" fill="${c.earInner}"/>
    `;
  }

  // Tiger stripes or Panda eye patches
  const faceDetailsSvg = isTiger
    ? `
      <path d="M -22 -118 L 0 -86 L 22 -118 Z" fill="#1e293b"/>
      <path d="M -112 -28 L -78 -18 L -112 -4 Z M -114 8 L -82 14 L -110 26 Z" fill="#1e293b"/>
      <path d="M 112 -28 L 78 -18 L 112 -4 Z M 114 8 L 82 14 L 110 26 Z" fill="#1e293b"/>
    `
    : isPanda
      ? `
      <ellipse cx="-46" cy="-18" rx="36" ry="30" transform="rotate(-14 -46 -18)" fill="#0f172a"/>
      <ellipse cx="46" cy="-18" rx="36" ry="30" transform="rotate(14 46 -18)" fill="#0f172a"/>
    `
      : '';

  // Elephant trunk or regular muzzle
  const muzzleAndNoseSvg = isElephant
    ? `
      <path d="M -22 10 Q -4 88 46 112 Q 74 122 86 96 Q 68 88 50 76 Q 28 54 22 8 Z" fill="url(#${idPrefix}_furGrad)" stroke="#475569" stroke-width="3"/>
      <ellipse cx="82" cy="100" rx="14" ry="11" fill="#f9a8d4"/>
      <path d="M -40 34 Q -52 78 -28 84" fill="none" stroke="#ffffff" stroke-width="11" stroke-linecap="round"/>
      <path d="M 40 34 Q 52 78 28 84" fill="none" stroke="#ffffff" stroke-width="11" stroke-linecap="round"/>
    `
    : `
      <ellipse cx="0" cy="36" rx="64" ry="48" fill="${c.light}"/>
      <ellipse cx="-24" cy="24" rx="26" ry="20" fill="${c.light}"/>
      <ellipse cx="24" cy="24" rx="26" ry="20" fill="${c.light}"/>
      ${mouthSvg}
      <path d="M -22 4 Q 0 -6 22 4 Q 14 24 0 28 Q -14 24 -22 4 Z" fill="${c.nose}"/>
      <ellipse cx="-6" cy="4" rx="8" ry="4" fill="#ffffff" opacity="0.38"/>
      <line x1="-58" y1="22" x2="-102" y2="14" stroke="#451a03" stroke-width="3" opacity="0.45" stroke-linecap="round"/>
      <line x1="-58" y1="34" x2="-104" y2="36" stroke="#451a03" stroke-width="3" opacity="0.45" stroke-linecap="round"/>
      <line x1="58" y1="22" x2="102" y2="14" stroke="#451a03" stroke-width="3" opacity="0.45" stroke-linecap="round"/>
      <line x1="58" y1="34" x2="104" y2="36" stroke="#451a03" stroke-width="3" opacity="0.45" stroke-linecap="round"/>
    `;

  return `
    <g transform="translate(${cx}, ${cy}) scale(${scale})">
      <defs>
        <radialGradient id="${idPrefix}_furGrad" cx="38%" cy="28%" r="72%">
          <stop offset="0%" stop-color="${c.light}"/>
          <stop offset="48%" stop-color="${c.main}"/>
          <stop offset="100%" stop-color="${c.mane}"/>
        </radialGradient>
        <radialGradient id="${idPrefix}_maneGrad" cx="35%" cy="25%" r="75%">
          <stop offset="0%" stop-color="${c.main}"/>
          <stop offset="55%" stop-color="${c.mane}"/>
          <stop offset="100%" stop-color="#290f05"/>
        </radialGradient>
        <radialGradient id="${idPrefix}_irisGrad" cx="40%" cy="35%" r="65%">
          <stop offset="0%" stop-color="#fde047"/>
          <stop offset="65%" stop-color="#d97706"/>
          <stop offset="100%" stop-color="#451a03"/>
        </radialGradient>
      </defs>

      <!-- Soft ground contact shadow -->
      <ellipse cx="0" cy="236" rx="125" ry="26" fill="rgba(0,0,0,0.42)"/>

      <!-- Expressive Cartoon Body & Paws -->
      <ellipse cx="0" cy="156" rx="92" ry="96" fill="url(#${idPrefix}_furGrad)"/>
      <ellipse cx="0" cy="166" rx="56" ry="70" fill="${c.light}" opacity="0.92"/>
      <!-- Raised expressive paws -->
      <ellipse cx="-78" cy="164" rx="34" ry="44" transform="rotate(-24 -78 164)" fill="url(#${idPrefix}_furGrad)"/>
      <ellipse cx="78" cy="164" rx="34" ry="44" transform="rotate(24 78 164)" fill="url(#${idPrefix}_furGrad)"/>
      <circle cx="-86" cy="176" r="14" fill="${c.earInner}" opacity="0.72"/>
      <circle cx="86" cy="176" r="14" fill="${c.earInner}" opacity="0.72"/>

      <!-- Mane & Ears -->
      ${maneSvg}
      ${earsSvg}

      <!-- 3D Shaded Head Sphere -->
      <ellipse cx="0" cy="-8" rx="122" ry="114" fill="url(#${idPrefix}_furGrad)"/>
      <!-- Rim lighting crescent -->
      <path d="M -98 -68 A 118 110 0 0 1 98 -68" fill="none" stroke="rgba(255,250,220,0.52)" stroke-width="7" stroke-linecap="round"/>
      ${faceDetailsSvg}

      <!-- Rosy Pixar Cheeks -->
      <ellipse cx="-78" cy="22" rx="22" ry="13" fill="#fb7185" opacity="0.42"/>
      <ellipse cx="78" cy="22" rx="22" ry="13" fill="#fb7185" opacity="0.42"/>

      <!-- Big Glossy Pixar Eyes -->
      <g transform="translate(-44, -22) scale(1, ${eyeScaleY})">
        <ellipse cx="0" cy="0" rx="28" ry="32" fill="#ffffff"/>
        <circle cx="4" cy="2" r="22" fill="url(#${idPrefix}_irisGrad)"/>
        <circle cx="4" cy="2" r="${pupilR}" fill="#0f172a"/>
        <circle cx="-6" cy="-10" r="8" fill="#ffffff"/>
        <circle cx="11" cy="10" r="4" fill="#ffffff" opacity="0.85"/>
      </g>
      <g transform="translate(44, -22) scale(1, ${eyeScaleY})">
        <ellipse cx="0" cy="0" rx="28" ry="32" fill="#ffffff"/>
        <circle cx="-4" cy="2" r="22" fill="url(#${idPrefix}_irisGrad)"/>
        <circle cx="-4" cy="2" r="${pupilR}" fill="#0f172a"/>
        <circle cx="-11" cy="-10" r="8" fill="#ffffff"/>
        <circle cx="8" cy="10" r="4" fill="#ffffff" opacity="0.85"/>
      </g>

      <!-- Expressive Eyebrows -->
      <path d="M -72 -62 Q -44 -76 -18 -60" transform="rotate(${leftBrowRot} -44 -64)" fill="none" stroke="${c.mane}" stroke-width="11" stroke-linecap="round"/>
      <path d="M 18 -60 Q 44 -76 72 -62" transform="rotate(${rightBrowRot} 44 -64)" fill="none" stroke="${c.mane}" stroke-width="11" stroke-linecap="round"/>

      <!-- Muzzle, Nose & Expressive Mouth -->
      ${muzzleAndNoseSvg}
    </g>
  `;
}

export function buildPixarStyleCartoonSvgDataUrl(spec: CartoonSceneArtSpec): string {
  const w = spec.isLandscape ? 1280 : 720;
  const h = spec.isLandscape ? 720 : 1280;
  const pal = getBackdropPalette(spec.backdrop);
  const hasSecondary = Boolean(spec.secondaryAnimalKind && spec.secondaryAnimalKind !== 'none');

  // Atmospheric backdrop details
  let backdropDetails = '';
  if (spec.backdrop === 'jungle-waterfall') {
    backdropDetails = `
      <rect x="${w * 0.34}" y="${h * 0.25}" width="${w * 0.32}" height="${h * 0.56}" fill="url(#wfGrad)" opacity="0.92"/>
      <ellipse cx="${w * 0.5}" cy="${h * 0.80}" rx="${w * 0.38}" ry="${h * 0.06}" fill="#bae6fd" opacity="0.55"/>
      <circle cx="${w * 0.08}" cy="${h * 0.14}" r="110" fill="#15803d" opacity="0.92"/>
      <circle cx="${w * 0.92}" cy="${h * 0.16}" r="120" fill="#166534" opacity="0.92"/>
    `;
  } else if (spec.backdrop === 'storm-cliff') {
    backdropDetails = `
      <polygon points="${w * 0.72},0 ${w * 0.62},${h * 0.24} ${w * 0.70},${h * 0.24} ${w * 0.58},${h * 0.48}" fill="none" stroke="#fef08a" stroke-width="7" opacity="0.9"/>
      <polygon points="${w * 0.12},${h * 0.72} ${w * 0.45},${h * 0.60} ${w * 0.88},${h * 0.72} ${w},${h} 0,${h}" fill="#1e293b"/>
    `;
  } else if (spec.backdrop === 'starry-campfire') {
    backdropDetails = `
      <circle cx="${w * 0.8}" cy="${h * 0.15}" r="52" fill="#fef9c3" opacity="0.92"/>
      <circle cx="${w * 0.18}" cy="${h * 0.12}" r="4" fill="#ffffff"/>
      <circle cx="${w * 0.36}" cy="${h * 0.20}" r="3" fill="#fde047"/>
      <circle cx="${w * 0.62}" cy="${h * 0.11}" r="5" fill="#ffffff"/>
      <circle cx="${w * 0.48}" cy="${h * 0.24}" r="3" fill="#bae6fd"/>
    `;
  } else {
    // Savanna sunrise / sunset pride rock / sunny village
    backdropDetails = `
      <circle cx="${w * 0.5}" cy="${h * 0.34}" r="${spec.isLandscape ? 120 : 145}" fill="url(#sunGrad)" opacity="0.94"/>
      <!-- Distant Savanna Acacia Tree Silhouette -->
      <path d="M ${w * 0.14} ${h * 0.72} L ${w * 0.16} ${h * 0.54} M ${w * 0.04} ${h * 0.54} Q ${w * 0.16} ${h * 0.48} ${w * 0.28} ${h * 0.54} Z" fill="#451a03" opacity="0.65"/>
      <path d="M ${w * 0.84} ${h * 0.74} L ${w * 0.82} ${h * 0.58} M ${w * 0.72} ${h * 0.58} Q ${w * 0.82} ${h * 0.52} ${w * 0.94} ${h * 0.58} Z" fill="#451a03" opacity="0.62"/>
      <!-- Pride Rock Cliff Ledge -->
      <polygon points="0,${h * 0.74} ${w * 0.32},${h * 0.68} ${w * 0.68},${h * 0.68} ${w},${h * 0.74} ${w},${h} 0,${h}" fill="url(#groundGrad)"/>
    `;
  }

  // Golden magical bokeh particles
  const bokehDots: string[] = [];
  for (let i = 0; i < 16; i++) {
    const bx = ((i * 197 + 43) % 92 + 4) * (w / 100);
    const by = ((i * 131 + 19) % 68 + 8) * (h / 100);
    const br = 8 + (i % 5) * 7;
    bokehDots.push(
      `<circle cx="${bx.toFixed(0)}" cy="${by.toFixed(0)}" r="${br}" fill="${pal.rimLight}" opacity="${(0.14 + (i % 4) * 0.08).toFixed(2)}"/>`
    );
  }

  const mainCx = hasSecondary ? w * (spec.isLandscape ? 0.36 : 0.35) : w * 0.5;
  const mainCy = h * (spec.isLandscape ? 0.54 : 0.52);
  const mainScale = spec.isLandscape
    ? hasSecondary
      ? 0.96
      : 1.15
    : hasSecondary
      ? 1.02
      : 1.38;

  const secondarySvg =
    hasSecondary && spec.secondaryAnimalKind && spec.secondaryAnimalKind !== 'none'
      ? renderCharacterSvg(
          spec.secondaryAnimalKind,
          spec.emotion === 'roaring' ? 'shocked' : 'happy',
          w * (spec.isLandscape ? 0.68 : 0.72),
          h * (spec.isLandscape ? 0.58 : 0.57),
          mainScale * 0.78,
          'sec'
        )
      : '';

  const mainCharSvg = renderCharacterSvg(
    spec.animalKind,
    spec.emotion,
    mainCx,
    mainCy,
    mainScale,
    'main',
    spec.furPrimary,
    spec.furSecondary
  );

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
    <defs>
      <linearGradient id="skyGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${pal.skyTop}"/>
        <stop offset="52%" stop-color="${pal.skyMid}"/>
        <stop offset="100%" stop-color="${pal.skyBot}"/>
      </linearGradient>
      <radialGradient id="sunGrad" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="${pal.sunColor}" stop-opacity="1"/>
        <stop offset="55%" stop-color="${pal.rimLight}" stop-opacity="0.72"/>
        <stop offset="100%" stop-color="${pal.skyMid}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="groundGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${pal.groundTop}"/>
        <stop offset="100%" stop-color="${pal.groundBot}"/>
      </linearGradient>
      <linearGradient id="wfGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.95"/>
        <stop offset="60%" stop-color="#bae6fd" stop-opacity="0.75"/>
        <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.45"/>
      </linearGradient>
    </defs>

    <!-- Painted Pixar Sky -->
    <rect width="${w}" height="${h}" fill="url(#skyGrad)"/>

    <!-- Volumetric Sunbeams -->
    <polygon points="${w * 0.5},${h * 0.34} ${w * 0.05},0 ${w * 0.32},0" fill="${pal.sunColor}" opacity="0.14"/>
    <polygon points="${w * 0.5},${h * 0.34} ${w * 0.68},0 ${w * 0.96},0" fill="${pal.sunColor}" opacity="0.14"/>

    <!-- Ground Base -->
    <rect x="0" y="${h * 0.68}" width="${w}" height="${h * 0.32}" fill="url(#groundGrad)"/>
    ${backdropDetails}

    <!-- Magical Golden Bokeh -->
    ${bokehDots.join('')}

    <!-- Expressive 3D-Shaded Cartoon Characters -->
    ${secondarySvg}
    ${mainCharSvg}

    <!-- Foreground Lush Grass Silhouettes -->
    <path d="M 0 ${h} Q ${w * 0.12} ${h * 0.86} ${w * 0.24} ${h} Q ${w * 0.5} ${h * 0.92} ${w * 0.78} ${h} Q ${w * 0.9} ${h * 0.87} ${w} ${h} Z" fill="rgba(5, 22, 12, 0.58)"/>
    ${
      spec.sceneCaption
        ? `<!-- Scene Metadata: ${escapeXml(spec.sceneCaption)} -->`
        : ''
    }
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function resolveCartoonSceneImage(spec: CartoonSceneArtSpec): string {
  if (spec.useStudioLionPhoto && spec.useStudioLionPhoto !== 'none') {
    const studioImg = STUDIO_CARTOON_PHOTOS[spec.useStudioLionPhoto];
    if (studioImg) return studioImg;
  }
  return buildPixarStyleCartoonSvgDataUrl(spec);
}

export async function downloadCartoonImagePng(
  src: string,
  filename = 'kattamanik_cartoon_scene.png',
  isLandscape = false
): Promise<void> {
  const width = isLandscape ? 1280 : 1080;
  const height = isLandscape ? 720 : 1920;
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = (err) => reject(err);
    el.src = src;
  });

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  const imgRatio = img.width / Math.max(img.height, 1);
  const targetRatio = width / height;
  let drawW = width;
  let drawH = height;
  let dx = 0;
  let dy = 0;
  if (imgRatio > targetRatio) {
    drawW = height * imgRatio;
    dx = (width - drawW) / 2;
  } else {
    drawH = width / imgRatio;
    dy = (height - drawH) / 2;
  }
  ctx.drawImage(img, dx, dy, drawW, drawH);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode PNG'))),
      'image/png'
    );
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
