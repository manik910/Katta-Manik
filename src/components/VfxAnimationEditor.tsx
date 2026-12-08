import { useState } from 'react';
import { Box, Film, RotateCcw, Sparkles, Wand2 } from 'lucide-react';
import {
  DEFAULT_CHARACTER_3D,
  type Camera3DModeType,
  type Character3DConfig,
  type CharacterArchetype,
  type CharacterMotionType,
  type CharacterPropType,
} from '../utils/character3dEngine';
import {
  DEFAULT_VFX_CONFIG,
  type CameraMotionType,
  type CaptionAnimType,
  type ColorGradeType,
  type SceneTransitionType,
  type SceneVfxOverride,
  type VfxConfig,
  type VfxOverlayType,
} from '../utils/vfxEngine';

interface BeatItem {
  beatIndex: number;
  startSec: number;
  endSec: number;
  spokenLine: string;
  onScreenText: string;
}

interface VfxAnimationEditorProps {
  vfx: VfxConfig;
  onChange: (next: VfxConfig) => void;
  character3d: Character3DConfig;
  onCharacter3dChange: (next: Character3DConfig) => void;
  onDevelopCharacter3d: (characterPrompt: string) => Promise<void>;
  isDevelopingCharacter: boolean;
  activeTopic?: string;
  beats: BeatItem[];
  sceneLabels: string[];
  onUpdateBeatHeadline?: (beatIndex: number, text: string) => void;
  onJumpToBeat: (beatIndex: number) => void;
  onRequestAiVfx: (vfxPrompt: string) => Promise<void>;
  isGeneratingAiVfx: boolean;
  disabled?: boolean;
}

const CAMERA_OPTIONS: Array<{ value: CameraMotionType; label: string }> = [
  { value: 'ken-burns-in', label: 'Ken Burns Zoom In' },
  { value: 'ken-burns-out', label: 'Ken Burns Zoom Out' },
  { value: 'pan-left', label: 'Cinematic Pan Left' },
  { value: 'pan-right', label: 'Cinematic Pan Right' },
  { value: 'cinematic-drift', label: 'Handheld Drift' },
  { value: 'pulse-zoom', label: 'Beat Pulse Zoom' },
];

const TRANSITION_OPTIONS: Array<{ value: SceneTransitionType; label: string }> = [
  { value: 'zoom-whip', label: 'Zoom Whip' },
  { value: 'glitch-cut', label: 'RGB Glitch Cut' },
  { value: 'flash-cut', label: 'Flash Cut' },
  { value: 'slide-up', label: 'Shorts Slide Up' },
  { value: 'crossfade', label: 'Smooth Crossfade' },
];

const OVERLAY_OPTIONS: Array<{ value: VfxOverlayType; label: string }> = [
  { value: 'cyber-particles', label: 'Neural Particles' },
  { value: 'matrix-rain', label: 'Matrix Code Rain' },
  { value: 'neon-grid', label: 'Holo Neon Grid' },
  { value: 'light-leaks', label: 'Cinema Light Leaks' },
  { value: 'glitch-scanlines', label: 'Glitch & Scanlines' },
  { value: 'spark-embers', label: 'Glowing Embers' },
  { value: 'none', label: 'Clean (No VFX)' },
];

const GRADE_OPTIONS: Array<{ value: ColorGradeType; label: string }> = [
  { value: 'studio-clean', label: 'Studio Clean' },
  { value: 'cyber-neon', label: 'Cyber Neon' },
  { value: 'cinematic-warm', label: 'Cinematic Warm' },
  { value: 'matrix-emerald', label: 'Matrix Emerald' },
  { value: 'sunset-glow', label: 'Sunset Glow' },
  { value: 'noir-mono', label: 'Noir Monochrome' },
];

const CAPTION_OPTIONS: Array<{ value: CaptionAnimType; label: string }> = [
  { value: 'karaoke-highlight', label: 'Karaoke Word Sweep' },
  { value: 'pop-scale', label: 'Pop Scale Spring' },
  { value: 'neon-glow', label: 'Neon Glow Pulse' },
  { value: 'slide-up', label: 'Slide Up Kinetic' },
  { value: 'typewriter', label: 'Typewriter Reveal' },
];

const ACCENT_SWATCHES = [
  { hex: '#3b82f6', name: 'Cobalt' },
  { hex: '#06b6d4', name: 'Cyan' },
  { hex: '#a855f7', name: 'Violet' },
  { hex: '#10b981', name: 'Emerald' },
  { hex: '#f59e0b', name: 'Amber' },
  { hex: '#f43f5e', name: 'Crimson' },
];

const QUICK_VFX_PRESETS: Array<{ label: string; config: Partial<VfxConfig> }> = [
  {
    label: 'Cyberpunk Glitch',
    config: {
      aiStyleLabel: 'Cyberpunk Glitch',
      cameraMotion: 'pulse-zoom',
      transition: 'glitch-cut',
      vfxOverlay: 'glitch-scanlines',
      colorGrade: 'cyber-neon',
      captionAnim: 'neon-glow',
      accentColor: '#a855f7',
      vfxIntensity: 85,
      motionSpeed: 1.3,
      showWaveform: true,
    },
  },
  {
    label: 'AI Matrix Code',
    config: {
      aiStyleLabel: 'AI Matrix Code',
      cameraMotion: 'ken-burns-in',
      transition: 'flash-cut',
      vfxOverlay: 'matrix-rain',
      colorGrade: 'matrix-emerald',
      captionAnim: 'typewriter',
      accentColor: '#10b981',
      vfxIntensity: 78,
      motionSpeed: 1.15,
      showWaveform: true,
    },
  },
  {
    label: 'Cinematic Gold',
    config: {
      aiStyleLabel: 'Cinematic Gold',
      cameraMotion: 'cinematic-drift',
      transition: 'crossfade',
      vfxOverlay: 'light-leaks',
      colorGrade: 'cinematic-warm',
      captionAnim: 'slide-up',
      accentColor: '#f59e0b',
      vfxIntensity: 68,
      motionSpeed: 0.9,
      showWaveform: false,
    },
  },
  {
    label: 'Holo Synthwave',
    config: {
      aiStyleLabel: 'Holo Synthwave',
      cameraMotion: 'pan-right',
      transition: 'slide-up',
      vfxOverlay: 'neon-grid',
      colorGrade: 'cyber-neon',
      captionAnim: 'karaoke-highlight',
      accentColor: '#06b6d4',
      vfxIntensity: 80,
      motionSpeed: 1.2,
      showWaveform: true,
    },
  },
];

const ARCHETYPE_OPTIONS: Array<{ value: CharacterArchetype; label: string }> = [
  { value: 'cyber-bot', label: 'Cyber AI Bot' },
  { value: 'data-scientist', label: 'Data Scientist' },
  { value: 'tech-founder', label: 'Tech Founder' },
  { value: 'cyber-hacker', label: 'Cyber Hacker' },
  { value: 'quantum-sage', label: 'Quantum Sage' },
  { value: 'studio-host', label: 'Studio Host' },
];

const PROP_OPTIONS: Array<{ value: CharacterPropType; label: string }> = [
  { value: 'neural-cube', label: 'Neural AI Cube' },
  { value: 'data-chart', label: '3D Data Bar Chart' },
  { value: 'holo-tablet', label: 'Hologram Tablet' },
  { value: 'cyber-shield', label: 'Cyber Shield' },
  { value: 'rocket-core', label: 'Rocket Thruster' },
  { value: 'growth-arrow', label: 'Growth Arrow' },
];

const CHAR_MOTION_OPTIONS: Array<{ value: CharacterMotionType; label: string }> = [
  { value: 'presenter-talk', label: 'Presenter Talk' },
  { value: 'hero-hover', label: 'Hero Hover' },
  { value: 'energetic-bounce', label: 'Energetic Bounce' },
  { value: 'command-inspect', label: 'Command Inspect' },
  { value: 'power-turn', label: '360° Power Turn' },
];

const CHAR_CAMERA_OPTIONS: Array<{ value: Camera3DModeType; label: string }> = [
  { value: 'dynamic-cuts', label: 'Dynamic Beat Cuts' },
  { value: 'orbit-showcase', label: '3D Orbit Showcase' },
  { value: 'dolly-zoom', label: 'Cinematic Dolly Zoom' },
  { value: 'hero-low-angle', label: 'Hero Low Angle' },
];

const SUIT_SWATCHES = [
  { hex: '#1e293b', secondary: '#334155', name: 'Slate Obsidian' },
  { hex: '#1d4ed8', secondary: '#1e3a8a', name: 'Cobalt Tech' },
  { hex: '#065f46', secondary: '#064e3b', name: 'Matrix Emerald' },
  { hex: '#4c1d95', secondary: '#3b0764', name: 'Quantum Violet' },
  { hex: '#7c2d12', secondary: '#431407', name: 'Founder Bronze' },
  { hex: '#f8fafc', secondary: '#cbd5e1', name: 'Lab Coat White' },
];

export default function VfxAnimationEditor({
  vfx,
  onChange,
  character3d,
  onCharacter3dChange,
  onDevelopCharacter3d,
  isDevelopingCharacter,
  activeTopic,
  beats,
  sceneLabels,
  onUpdateBeatHeadline,
  onJumpToBeat,
  onRequestAiVfx,
  isGeneratingAiVfx,
  disabled = false,
}: VfxAnimationEditorProps) {
  const [aiVfxPrompt, setAiVfxPrompt] = useState('');
  const [aiCharPrompt, setAiCharPrompt] = useState('');

  const updateSceneOverride = (
    beatIndex: number,
    patch: Partial<SceneVfxOverride>
  ) => {
    const existing = vfx.sceneOverrides ?? [];
    const found = existing.find((o) => o.beatIndex === beatIndex);
    const base: SceneVfxOverride = found ?? {
      beatIndex,
      cameraMotion: vfx.cameraMotion,
      transition: vfx.transition,
      vfxOverlay: vfx.vfxOverlay,
      sceneIndex: (beatIndex - 1) % Math.max(sceneLabels.length, 1),
    };
    const updatedItem = { ...base, ...patch };
    const nextOverrides = found
      ? existing.map((o) => (o.beatIndex === beatIndex ? updatedItem : o))
      : [...existing, updatedItem];

    onChange({ ...vfx, sceneOverrides: nextOverrides });
  };

  const applyPreset = (preset: { label: string; config: Partial<VfxConfig> }) => {
    onChange({
      ...vfx,
      ...preset.config,
      sceneOverrides: [],
    });
  };

  return (
    <div className="space-y-5">
      {/* 3D Character & 3D Motion Studio (Topic-Developed Three.js Engine) */}
      <div className="p-4 bg-white border border-slate-200 rounded-lg space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              <Box className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
              3D Character &amp; 3D Motion Studio
            </h3>
            <p className="text-[11px] text-slate-600 mt-0.5">
              Every topic automatically develops a custom articulated Three.js 3D presenter with a topic-matched floating 3D prop, 3D motion, and 3D camera rig.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={character3d.enabled}
                disabled={disabled}
                onChange={(e) =>
                  onCharacter3dChange({ ...character3d, enabled: e.target.checked })
                }
                className="rounded border-slate-300 text-blue-600"
              />
              3D Character
            </label>
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                disabled={disabled || !character3d.enabled}
                onClick={() =>
                  onCharacter3dChange({ ...character3d, full3dStage: false })
                }
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                  !character3d.full3dStage
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                3D Overlay
              </button>
              <button
                type="button"
                disabled={disabled || !character3d.enabled}
                onClick={() =>
                  onCharacter3dChange({ ...character3d, full3dStage: true })
                }
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                  character3d.full3dStage
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Full 3D Stage
              </button>
            </div>
          </div>
        </div>

        {/* Active Topic-Developed Character Summary + AI Character Developer Prompt */}
        <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <span className="font-semibold text-slate-900">{character3d.name}</span>
              <span className="text-slate-500"> · {character3d.roleTitle}</span>
            </div>
            {activeTopic && (
              <span className="text-[11px] font-mono text-slate-500 truncate max-w-[260px]">
                Topic: {activeTopic}
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              type="text"
              value={aiCharPrompt}
              onChange={(e) => setAiCharPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isDevelopingCharacter && !disabled) {
                  void onDevelopCharacter3d(aiCharPrompt);
                }
              }}
              disabled={isDevelopingCharacter || disabled}
              placeholder="Optional character note (e.g. hoodie cyber-hacker with neon green shield, hero low-angle orbit)..."
              aria-label="Describe custom 3D character for current topic"
              className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-100"
            />
            <button
              type="button"
              disabled={isDevelopingCharacter || disabled}
              onClick={() => void onDevelopCharacter3d(aiCharPrompt)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              {isDevelopingCharacter ? 'Developing 3D Character...' : 'AI Develop Character'}
            </button>
          </div>
        </div>

        {/* 3D Rig & Motion Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label htmlFor="char3d-archetype" className="block font-medium text-slate-700 mb-1">
              3D Character Archetype
            </label>
            <select
              id="char3d-archetype"
              value={character3d.archetype}
              disabled={disabled || !character3d.enabled}
              onChange={(e) =>
                onCharacter3dChange({
                  ...character3d,
                  archetype: e.target.value as CharacterArchetype,
                })
              }
              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
            >
              {ARCHETYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="char3d-prop" className="block font-medium text-slate-700 mb-1">
              Topic 3D Floating Prop
            </label>
            <select
              id="char3d-prop"
              value={character3d.propType}
              disabled={disabled || !character3d.enabled}
              onChange={(e) =>
                onCharacter3dChange({
                  ...character3d,
                  propType: e.target.value as CharacterPropType,
                })
              }
              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
            >
              {PROP_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="char3d-motion" className="block font-medium text-slate-700 mb-1">
              3D Character Motion
            </label>
            <select
              id="char3d-motion"
              value={character3d.motion}
              disabled={disabled || !character3d.enabled}
              onChange={(e) =>
                onCharacter3dChange({
                  ...character3d,
                  motion: e.target.value as CharacterMotionType,
                })
              }
              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
            >
              {CHAR_MOTION_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="char3d-camera" className="block font-medium text-slate-700 mb-1">
              3D Camera Movement
            </label>
            <select
              id="char3d-camera"
              value={character3d.cameraMode}
              disabled={disabled || !character3d.enabled}
              onChange={(e) =>
                onCharacter3dChange({
                  ...character3d,
                  cameraMode: e.target.value as Camera3DModeType,
                })
              }
              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
            >
              {CHAR_CAMERA_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Outfit Palette, Accent Glow & Character Scale */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center text-xs pt-1">
          <div>
            <span className="block font-medium text-slate-700 mb-1">Outfit Palette</span>
            <div className="flex items-center gap-1.5">
              {SUIT_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  title={sw.name}
                  disabled={disabled || !character3d.enabled}
                  aria-label={`Set 3D character outfit to ${sw.name}`}
                  onClick={() =>
                    onCharacter3dChange({
                      ...character3d,
                      primaryColor: sw.hex,
                      secondaryColor: sw.secondary,
                    })
                  }
                  className={`w-5 h-5 rounded cursor-pointer border ${
                    character3d.primaryColor.toLowerCase() === sw.hex.toLowerCase()
                      ? 'ring-2 ring-slate-900 ring-offset-1 border-white'
                      : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: sw.hex }}
                />
              ))}
            </div>
          </div>

          <div>
            <span className="block font-medium text-slate-700 mb-1">3D Energy Accent</span>
            <div className="flex items-center gap-1.5">
              {ACCENT_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  title={sw.name}
                  disabled={disabled || !character3d.enabled}
                  aria-label={`Set 3D character glow to ${sw.name}`}
                  onClick={() =>
                    onCharacter3dChange({
                      ...character3d,
                      accentColor: sw.hex,
                    })
                  }
                  className={`w-5 h-5 rounded cursor-pointer border ${
                    character3d.accentColor.toLowerCase() === sw.hex.toLowerCase()
                      ? 'ring-2 ring-slate-900 ring-offset-1 border-white'
                      : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: sw.hex }}
                />
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="char3d-scale" className="font-medium text-slate-700">
                Character Scale
              </label>
              <div className="flex items-center gap-2">
                <span className="font-mono tabular-nums text-slate-600">
                  {character3d.scale.toFixed(2)}×
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onCharacter3dChange(DEFAULT_CHARACTER_3D)}
                  className="text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Reset
                </button>
              </div>
            </div>
            <input
              id="char3d-scale"
              type="range"
              min={0.75}
              max={1.35}
              step={0.05}
              disabled={disabled || !character3d.enabled}
              value={character3d.scale}
              onChange={(e) =>
                onCharacter3dChange({ ...character3d, scale: Number(e.target.value) })
              }
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* AI Motion & VFX Director Bar */}
      <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-slate-900">
              AI Animation &amp; VFX Director
            </h3>
            <p className="text-[11px] text-slate-600 mt-0.5">
              Describe a visual mood and Gemini will choreograph camera motion, transitions, VFX particles, color grade, and per-scene keyframes automatically.
            </p>
          </div>
          {vfx.aiStyleLabel && (
            <span className="text-[11px] font-mono text-blue-700 font-medium">
              Active Style: {vfx.aiStyleLabel}
            </span>
          )}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="text"
            value={aiVfxPrompt}
            onChange={(e) => setAiVfxPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !isGeneratingAiVfx && !disabled) {
                void onRequestAiVfx(aiVfxPrompt);
              }
            }}
            disabled={isGeneratingAiVfx || disabled}
            placeholder="e.g. Futuristic cyberpunk neon with glitch cuts, matrix rain, and fast pulse zoom..."
            aria-label="Describe desired AI animation and VFX style"
            className="flex-1 min-w-0 px-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-100"
          />
          <button
            type="button"
            disabled={isGeneratingAiVfx || disabled}
            onClick={() => void onRequestAiVfx(aiVfxPrompt)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            {isGeneratingAiVfx ? 'Choreographing VFX...' : 'AI Auto-Animate'}
          </button>
        </div>

        {/* One-Click Studio VFX Presets */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[11px] text-slate-500 mr-1">VFX Presets:</span>
          {QUICK_VFX_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={disabled}
              onClick={() => applyPreset(preset)}
              className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded transition-colors cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(DEFAULT_VFX_CONFIG)}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer ml-auto"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            Reset
          </button>
        </div>
      </div>

      {/* Global VFX & Animation Controls Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
        <div>
          <label htmlFor="vfx-overlay" className="block font-medium text-slate-700 mb-1">
            VFX Particle / Shader Layer
          </label>
          <select
            id="vfx-overlay"
            value={vfx.vfxOverlay}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                ...vfx,
                vfxOverlay: e.target.value as VfxOverlayType,
                sceneOverrides: [],
              })
            }
            className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
          >
            {OVERLAY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="vfx-camera" className="block font-medium text-slate-700 mb-1">
            Camera Motion
          </label>
          <select
            id="vfx-camera"
            value={vfx.cameraMotion}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                ...vfx,
                cameraMotion: e.target.value as CameraMotionType,
                sceneOverrides: [],
              })
            }
            className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
          >
            {CAMERA_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="vfx-transition" className="block font-medium text-slate-700 mb-1">
            Scene Transition
          </label>
          <select
            id="vfx-transition"
            value={vfx.transition}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                ...vfx,
                transition: e.target.value as SceneTransitionType,
                sceneOverrides: [],
              })
            }
            className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
          >
            {TRANSITION_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="vfx-grade" className="block font-medium text-slate-700 mb-1">
            Color Grade LUT
          </label>
          <select
            id="vfx-grade"
            value={vfx.colorGrade}
            disabled={disabled}
            onChange={(e) =>
              onChange({ ...vfx, colorGrade: e.target.value as ColorGradeType })
            }
            className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
          >
            {GRADE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="vfx-caption" className="block font-medium text-slate-700 mb-1">
            Kinetic Caption Animation
          </label>
          <select
            id="vfx-caption"
            value={vfx.captionAnim}
            disabled={disabled}
            onChange={(e) =>
              onChange({ ...vfx, captionAnim: e.target.value as CaptionAnimType })
            }
            className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
          >
            {CAPTION_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <span className="block font-medium text-slate-700 mb-1">Accent Glow &amp; Waveform</span>
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-white border border-slate-200 rounded-md">
            <div className="flex items-center gap-1.5">
              {ACCENT_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  title={sw.name}
                  aria-label={`Set VFX accent to ${sw.name}`}
                  onClick={() => onChange({ ...vfx, accentColor: sw.hex })}
                  className={`w-5 h-5 rounded cursor-pointer border ${
                    vfx.accentColor.toLowerCase() === sw.hex.toLowerCase()
                      ? 'ring-2 ring-slate-900 ring-offset-1 border-white'
                      : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: sw.hex }}
                />
              ))}
            </div>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={vfx.showWaveform}
                onChange={(e) => onChange({ ...vfx, showWaveform: e.target.checked })}
                className="rounded border-slate-300 text-blue-600"
              />
              Wave
            </label>
          </div>
        </div>
      </div>

      {/* Intensity & Motion Speed Sliders */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3.5 bg-slate-50 border border-slate-200 rounded-md text-xs">
        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="vfx-intensity" className="font-medium text-slate-700">
              VFX Intensity
            </label>
            <span className="font-mono tabular-nums text-slate-600">{vfx.vfxIntensity}%</span>
          </div>
          <input
            id="vfx-intensity"
            type="range"
            min={0}
            max={100}
            value={vfx.vfxIntensity}
            onChange={(e) => onChange({ ...vfx, vfxIntensity: Number(e.target.value) })}
            className="w-full accent-blue-600 cursor-pointer"
          />
        </div>
        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="vfx-speed" className="font-medium text-slate-700">
              Animation Speed
            </label>
            <span className="font-mono tabular-nums text-slate-600">
              {vfx.motionSpeed.toFixed(2)}×
            </span>
          </div>
          <input
            id="vfx-speed"
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={vfx.motionSpeed}
            onChange={(e) => onChange({ ...vfx, motionSpeed: Number(e.target.value) })}
            className="w-full accent-blue-600 cursor-pointer"
          />
        </div>
      </div>

      {/* Per-Scene Keyframe Timeline (Beats 1-4) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
            <Film className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            Scene-by-Scene Animation Timeline ({beats.length} Scenes)
          </h4>
          <span className="text-[11px] text-slate-500">
            Click Preview on any scene to jump the 9:16 monitor
          </span>
        </div>

        {beats.length === 0 ? (
          <div className="p-4 border border-slate-200 rounded-md text-xs text-slate-500 text-center">
            Generate a video from a prompt or run the AI Office to edit individual scene animations.
          </div>
        ) : (
          <div className="space-y-2.5">
            {beats.map((beat, idx) => {
              const ov = vfx.sceneOverrides?.find((o) => o.beatIndex === beat.beatIndex);
              const cam = ov?.cameraMotion ?? vfx.cameraMotion;
              const tr = ov?.transition ?? vfx.transition;
              const layer = ov?.vfxOverlay ?? vfx.vfxOverlay;
              const sceneIdx = ov?.sceneIndex ?? idx % Math.max(sceneLabels.length, 1);

              return (
                <div
                  key={beat.beatIndex}
                  className="p-3 bg-white border border-slate-200 rounded-md space-y-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        Scene 0{beat.beatIndex}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {beat.startSec}s–{beat.endSec}s
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onJumpToBeat(idx)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-50 border border-blue-200 rounded cursor-pointer"
                    >
                      <Wand2 className="w-3 h-3" aria-hidden="true" />
                      Preview Scene
                    </button>
                  </div>

                  {onUpdateBeatHeadline && (
                    <input
                      type="text"
                      value={beat.onScreenText}
                      onChange={(e) => onUpdateBeatHeadline(beat.beatIndex, e.target.value)}
                      aria-label={`Scene ${beat.beatIndex} on-screen kinetic headline`}
                      placeholder="On-screen kinetic headline..."
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-600"
                    />
                  )}

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    <select
                      aria-label={`Scene ${beat.beatIndex} background footage`}
                      value={sceneIdx}
                      onChange={(e) =>
                        updateSceneOverride(beat.beatIndex, {
                          sceneIndex: Number(e.target.value),
                        })
                      }
                      className="px-2 py-1.5 text-[11px] bg-slate-50 border border-slate-200 rounded"
                    >
                      {sceneLabels.map((lbl, sIdx) => (
                        <option key={lbl} value={sIdx}>
                          {lbl.split('—')[0].trim()}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label={`Scene ${beat.beatIndex} camera motion`}
                      value={cam}
                      onChange={(e) =>
                        updateSceneOverride(beat.beatIndex, {
                          cameraMotion: e.target.value as CameraMotionType,
                        })
                      }
                      className="px-2 py-1.5 text-[11px] bg-slate-50 border border-slate-200 rounded"
                    >
                      {CAMERA_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label={`Scene ${beat.beatIndex} transition`}
                      value={tr}
                      onChange={(e) =>
                        updateSceneOverride(beat.beatIndex, {
                          transition: e.target.value as SceneTransitionType,
                        })
                      }
                      className="px-2 py-1.5 text-[11px] bg-slate-50 border border-slate-200 rounded"
                    >
                      {TRANSITION_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label={`Scene ${beat.beatIndex} VFX overlay`}
                      value={layer}
                      onChange={(e) =>
                        updateSceneOverride(beat.beatIndex, {
                          vfxOverlay: e.target.value as VfxOverlayType,
                        })
                      }
                      className="px-2 py-1.5 text-[11px] bg-slate-50 border border-slate-200 rounded"
                    >
                      {OVERLAY_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
