import { useEffect, useRef } from 'react';
import {
  DEFAULT_CHARACTER_3D,
  ThreeCharacterStage,
  type Character3DConfig,
} from '../utils/character3dEngine';
import { renderShortFrame, type RenderBeat, type VfxConfig } from '../utils/vfxEngine';

interface LiveVfxCanvasMonitorProps {
  sceneUrls: string[];
  beats: RenderBeat[];
  currentTime: number;
  totalDuration: number;
  channelName: string;
  vfx: VfxConfig;
  character3d?: Character3DConfig;
  videoFormat?: 'short' | 'long';
  isPlaying: boolean;
  onSeek?: (seconds: number) => void;
}

export default function LiveVfxCanvasMonitor({
  sceneUrls,
  beats,
  currentTime,
  totalDuration,
  channelName,
  vfx,
  character3d = DEFAULT_CHARACTER_3D,
  videoFormat = 'short',
  isPlaying,
  onSeek,
}: LiveVfxCanvasMonitorProps) {
  const canvasWidth = videoFormat === 'long' ? 960 : 540;
  const canvasHeight = videoFormat === 'long' ? 540 : 960;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imagesRef = useRef<Array<HTMLImageElement | null>>([]);
  const stageRef = useRef<ThreeCharacterStage | null>(null);
  const propsRef = useRef({
    beats,
    currentTime,
    totalDuration,
    channelName,
    vfx,
    character3d,
    videoFormat,
    canvasWidth,
    canvasHeight,
    isPlaying,
  });

  propsRef.current = {
    beats,
    currentTime,
    totalDuration,
    channelName,
    vfx,
    character3d,
    videoFormat,
    canvasWidth,
    canvasHeight,
    isPlaying,
  };

  // Sync Three.js character config cleanly without recreating WebGLRenderer
  useEffect(() => {
    if (stageRef.current) {
      stageRef.current.syncConfig(character3d);
    }
  }, [character3d]);

  // Resize Three.js viewport cleanly when switching between Short (9:16) and Long (16:9)
  useEffect(() => {
    if (stageRef.current) {
      stageRef.current.resize(canvasWidth, canvasHeight);
    }
  }, [canvasWidth, canvasHeight]);

  // Preload studio b-roll images once
  useEffect(() => {
    let active = true;
    Promise.all(
      sceneUrls.map(
        (src) =>
          new Promise<HTMLImageElement | null>((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = src;
          })
      )
    ).then((loaded) => {
      if (active) imagesRef.current = loaded;
    });
    return () => {
      active = false;
    };
  }, [sceneUrls]);

  // Single lifecycle for Three.js 3D Character Stage + 2D VFX Canvas Composite
  useEffect(() => {
    let alive = true;
    let rafId = 0;
    let timerId = 0;
    const idleOrigin = performance.now();

    let stage: ThreeCharacterStage | null = null;
    try {
      stage = new ThreeCharacterStage(
        propsRef.current.canvasWidth,
        propsRef.current.canvasHeight,
        propsRef.current.character3d
      );
      stageRef.current = stage;
    } catch {
      stage = null;
      stageRef.current = null;
    }

    const tick = (now: number) => {
      if (!alive) return;
      const canvas = canvasRef.current;
      const p = propsRef.current;

      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const safeTotal = Math.max(4, p.totalDuration || (p.videoFormat === 'long' ? 150 : 48));
          const idleSec = (now - idleOrigin) / 1000;
          const displayTime = p.isPlaying
            ? p.currentTime
            : Math.min(safeTotal, p.currentTime + ((idleSec * 0.35) % 2.4));

          const activeBeats =
            p.beats.length > 0
              ? p.beats
              : [
                  {
                    beatIndex: 1,
                    startSec: 0,
                    endSec: 12,
                    onScreenText:
                      p.videoFormat === 'long'
                        ? 'Katta Manik 16:9 Long Video Ready'
                        : 'Katta Manik 9:16 Short Ready',
                    spokenLine:
                      'Give any prompt to Katta Manik to generate your 3D animated Long or Short video.',
                  },
                ];

          const beatCount = Math.max(activeBeats.length, 1);
          const exactBeat = (Math.max(0, displayTime) / safeTotal) * beatCount;
          const beatIdx = Math.min(beatCount - 1, Math.floor(exactBeat));
          const beatProgress = Math.max(0, Math.min(1, exactBeat - beatIdx));

          let characterCanvas: HTMLCanvasElement | null = null;
          if (stage && p.character3d.enabled) {
            const motionTime = p.isPlaying ? p.currentTime : idleSec;
            characterCanvas = stage.renderAt(
              motionTime,
              beatIdx,
              p.isPlaying,
              p.vfx.motionSpeed,
              activeBeats[beatIdx]?.spokenLine || '',
              beatProgress
            );
          }

          renderShortFrame({
            ctx,
            width: canvas.width,
            height: canvas.height,
            elapsedSec: p.isPlaying ? p.currentTime : displayTime,
            totalDurSec: safeTotal,
            images: imagesRef.current,
            beats: activeBeats,
            channelName: p.channelName,
            vfx: p.vfx,
            isPlaying: p.isPlaying,
            characterCanvas,
            characterFullStage: Boolean(p.character3d.enabled && p.character3d.full3dStage),
          });
        }
      }

      // Pace software WebGL via fenceSync so headless/software GPUs stay responsive
      if (stage && stage.isSoftwareGl && p.character3d.enabled) {
        timerId = stage.afterSoftwareDraw(() => {
          if (alive) tick(performance.now());
        });
      } else {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      alive = false;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      if (stage) {
        stage.dispose();
        stageRef.current = null;
      }
    };
  }, []);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onSeek) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickY = (e.clientY - rect.top) / rect.height;
    // Allow scrubbing when clicking near the bottom progress bar
    if (clickY >= 0.86) {
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      onSeek(Number((ratio * Math.max(4, totalDuration)).toFixed(1)));
    }
  };

  return (
    <canvas
      ref={canvasRef}
      width={canvasWidth}
      height={canvasHeight}
      onClick={handleCanvasClick}
      className="w-full h-full object-cover block cursor-pointer"
      aria-label={`Live ${videoFormat === 'long' ? '16:9 Long' : '9:16 Short'} 3D character and VFX animated video preview`}
    />
  );
}
