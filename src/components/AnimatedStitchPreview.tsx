'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StitchPlan } from '@/lib/processing/stitch';
import { STITCH } from '@/lib/processing/stitch';
import { getRenderOrderedBlockIndices } from '@/lib/stitch-renderer';

interface AnimatedStitchPreviewProps {
  plan: StitchPlan | null;
}

interface FlatStitch {
  x: number;
  y: number;
  cmd: number;
  color: string;
}

/**
 * Animated stitch simulation — draws stitches one at a time with
 * play/pause controls and speed adjustment. Shows thread color
 * changes in real time.
 */
export default function AnimatedStitchPreview({ plan }: AnimatedStitchPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animFrameRef = useRef<number>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(5);
  const [currentStitch, setCurrentStitch] = useState(0);
  const [trackedPlan, setTrackedPlan] = useState(plan);

  // Reset playhead during render when a new plan arrives — this is the
  // React-recommended derive-from-prop pattern and avoids the cascading-render
  // cost of doing it in an effect.
  if (plan !== trackedPlan) {
    setTrackedPlan(plan);
    setCurrentStitch(0);
  }

  // Flatten all stitches across blocks into a single indexed list.
  // Render Z-order: largest stitch counts first (background), smallest last
  // (foreground). With default source-over compositing, smaller highlight
  // blocks (eye whites, accents) end up painted on top of the dominant
  // outline pass instead of being buried under it.
  const flatStitches = useMemo<FlatStitch[]>(() => {
    if (!plan) return [];
    const flat: FlatStitch[] = [];
    const order = getRenderOrderedBlockIndices(plan);
    for (const bi of order) {
      const block = plan.blocks[bi];
      for (const s of block.stitches) {
        flat.push({ x: s.x, y: s.y, cmd: s.cmd, color: block.color });
      }
    }
    return flat;
  }, [plan]);

  const drawFrame = useCallback((upTo: number) => {
    const canvas = canvasRef.current;
    if (!canvas || flatStitches.length === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const displayWidth = canvas.clientWidth;
    const displayHeight = canvas.clientHeight;

    canvas.width = displayWidth * dpr;
    canvas.height = displayHeight * dpr;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#fafafa';
    ctx.fillRect(0, 0, displayWidth, displayHeight);

    const all = flatStitches;
    if (all.length === 0) return;

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const s of all) {
      if (s.x < minX) minX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.x > maxX) maxX = s.x;
      if (s.y > maxY) maxY = s.y;
    }
    const designW = (maxX - minX) || 1;
    const designH = (maxY - minY) || 1;

    const padding = 16;
    const availW = displayWidth - padding * 2;
    const availH = displayHeight - padding * 2;
    const scale = Math.min(availW / designW, availH / designH);
    const offsetX = padding + (availW - designW * scale) / 2 - minX * scale;
    const offsetY = padding + (availH - designH * scale) / 2 - minY * scale;

    const tx = (x: number) => x * scale + offsetX;
    const ty = (y: number) => y * scale + offsetY;

    // Default source-over compositing: later strokes paint on top. Since
    // flatStitches is ordered largest-block-first, the smaller foreground
    // blocks come last and end up on top.
    const offscreen = document.createElement('canvas');
    offscreen.width = canvas.width;
    offscreen.height = canvas.height;
    const octx = offscreen.getContext('2d')!;
    octx.scale(dpr, dpr);
    octx.lineCap = 'round';
    octx.lineJoin = 'round';

    let lastX = all[0].x;
    let lastY = all[0].y;

    for (let i = 1; i <= upTo && i < all.length; i++) {
      const s = all[i];

      if (s.cmd === STITCH) {
        octx.strokeStyle = s.color;
        octx.lineWidth = Math.max(1.0, Math.min(2.5, 0.4 * scale));
        octx.setLineDash([]);
        octx.beginPath();
        octx.moveTo(tx(lastX), ty(lastY));
        octx.lineTo(tx(s.x), ty(s.y));
        octx.stroke();
      }

      lastX = s.x;
      lastY = s.y;
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(offscreen, 0, 0);
    ctx.restore();

    if (upTo > 0 && upTo < all.length) {
      const needle = all[upTo];
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(tx(needle.x), ty(needle.y), 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [flatStitches]);

  // Redraw whenever the playhead or stitch data changes (slider, animation, reset)
  useEffect(() => {
    drawFrame(currentStitch);
  }, [drawFrame, currentStitch]);

  // Animation loop
  useEffect(() => {
    if (!isPlaying) return;

    const total = flatStitches.length;
    if (total === 0) return;

    let lastTime = performance.now();

    const animate = (now: number) => {
      const dt = now - lastTime;
      lastTime = now;

      const stitchesPerMs = speed * 0.5;
      const advance = Math.max(1, Math.round(stitchesPerMs * dt / 16));

      setCurrentStitch((prev) => {
        const next = Math.min(prev + advance, total - 1);
        if (next >= total - 1) {
          setIsPlaying(false);
        }
        return next;
      });

      animFrameRef.current = requestAnimationFrame(animate);
    };

    animFrameRef.current = requestAnimationFrame(animate);

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [isPlaying, speed, flatStitches]);

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    const total = flatStitches.length;
    setCurrentStitch(Math.round(val * (total - 1)));
  };

  const handlePlayPause = () => {
    const total = flatStitches.length;
    if (!isPlaying && total > 0 && currentStitch >= total - 1) {
      setCurrentStitch(0);
    }
    setIsPlaying(!isPlaying);
  };

  const handleReset = () => {
    setIsPlaying(false);
    setCurrentStitch(0);
  };

  if (!plan || plan.blocks.length === 0) return null;

  const total = flatStitches.length;
  const currentColor = total > 0 && currentStitch < total
    ? flatStitches[currentStitch].color
    : '#000000';
  const progress = total > 1 ? currentStitch / (total - 1) : 0;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
          Stitch Simulation
        </h4>
        <div className="flex items-center gap-2 text-[10px] text-text-muted font-mono">
          <span
            className="w-3 h-3 rounded-sm border border-border-subtle"
            style={{ backgroundColor: currentColor }}
          />
          <span>{currentStitch.toLocaleString()} / {total.toLocaleString()}</span>
        </div>
      </div>

      <canvas
        ref={canvasRef}
        className="w-full rounded-lg border border-border-subtle bg-white"
        style={{ height: 240 }}
        aria-label="Animated stitch simulation canvas"
      />

      <div className="flex items-center gap-2">
        <button
          onClick={handlePlayPause}
          className="px-2 py-1 text-xs font-medium rounded border border-border-subtle hover:bg-accent-soft/30 transition-colors"
          aria-label={isPlaying ? 'Pause simulation' : 'Play simulation'}
        >
          {isPlaying ? '⏸' : '▶'}
        </button>
        <button
          onClick={handleReset}
          className="px-2 py-1 text-xs font-medium rounded border border-border-subtle hover:bg-accent-soft/30 transition-colors"
          aria-label="Reset simulation"
        >
          ⏮
        </button>

        <input
          type="range"
          min="0"
          max="1"
          step="0.001"
          value={progress}
          onChange={handleSliderChange}
          className="flex-1 h-1.5 rounded-full accent-indigo-600"
          aria-label="Simulation progress"
        />

        <label className="flex items-center gap-1 text-[10px] text-text-muted">
          <span>Speed:</span>
          <input
            type="range"
            min="1"
            max="50"
            value={speed}
            onChange={(e) => setSpeed(parseInt(e.target.value, 10))}
            className="w-16 h-1 accent-indigo-600"
            aria-label="Simulation speed"
          />
        </label>
      </div>
    </div>
  );
}
