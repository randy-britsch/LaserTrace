'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { StitchPlan } from '@/lib/processing/stitch';
import { STITCH, JUMP } from '@/lib/processing/stitch';

interface AnimatedStitchPreviewProps {
  plan: StitchPlan | null;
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
  const [speed, setSpeed] = useState(5); // stitches per frame
  const [progress, setProgress] = useState(0); // 0–1
  const progressRef = useRef(0);
  const currentStitchRef = useRef(0);

  // Flatten all stitches across blocks into a single indexed list
  const flatStitches = useRef<{ x: number; y: number; cmd: number; color: string }[]>([]);

  useEffect(() => {
    if (!plan) { flatStitches.current = []; return; }
    const flat: { x: number; y: number; cmd: number; color: string }[] = [];
    // Reverse block order: smallest/foreground blocks first, largest/background last.
    // Matches real embroidery: fill colors first, outline/background last.
    const ordered = [...plan.blocks].reverse();
    for (const block of ordered) {
      for (const s of block.stitches) {
        flat.push({ x: s.x, y: s.y, cmd: s.cmd, color: block.color });
      }
    }
    flatStitches.current = flat;
    currentStitchRef.current = 0;
    progressRef.current = 0;
    setProgress(0);
  }, [plan]);

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !plan || flatStitches.current.length === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const displayWidth = canvas.clientWidth;
    const displayHeight = canvas.clientHeight;

    canvas.width = displayWidth * dpr;
    canvas.height = displayHeight * dpr;
    ctx.scale(dpr, dpr);

    // Clear
    ctx.fillStyle = '#fafafa';
    ctx.fillRect(0, 0, displayWidth, displayHeight);

    const all = flatStitches.current;
    if (all.length === 0) return;

    // Compute bounds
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

    const drawUpTo = currentStitchRef.current;

    // Draw on offscreen canvas with destination-over so foreground colors
    // (drawn first) take priority over background colors (drawn last).
    const offscreen = document.createElement('canvas');
    offscreen.width = canvas.width;
    offscreen.height = canvas.height;
    const octx = offscreen.getContext('2d')!;
    octx.scale(dpr, dpr);
    octx.lineCap = 'round';
    octx.lineJoin = 'round';

    let lastX = all[0].x;
    let lastY = all[0].y;

    for (let i = 1; i <= drawUpTo && i < all.length; i++) {
      const s = all[i];

      if (s.cmd === STITCH) {
        if (i > 1) octx.globalCompositeOperation = 'destination-over';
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

    // Composite stitches onto main canvas
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(offscreen, 0, 0);
    ctx.restore();

    // Draw current needle position on top
    if (drawUpTo > 0 && drawUpTo < all.length) {
      const needle = all[drawUpTo];
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(tx(needle.x), ty(needle.y), 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [plan]);

  // Animation loop
  useEffect(() => {
    if (!isPlaying) return;

    const total = flatStitches.current.length;
    if (total === 0) return;

    let lastTime = performance.now();

    const animate = (now: number) => {
      const dt = now - lastTime;
      lastTime = now;

      // Advance by speed stitches per 16ms frame
      const stitchesPerMs = speed * 0.5;
      const advance = Math.max(1, Math.round(stitchesPerMs * dt / 16));

      currentStitchRef.current = Math.min(currentStitchRef.current + advance, total - 1);
      progressRef.current = currentStitchRef.current / (total - 1);
      setProgress(progressRef.current);

      drawFrame();

      if (currentStitchRef.current >= total - 1) {
        setIsPlaying(false);
        return;
      }

      animFrameRef.current = requestAnimationFrame(animate);
    };

    animFrameRef.current = requestAnimationFrame(animate);

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [isPlaying, speed, drawFrame]);

  // Draw on progress change (manual slider)
  useEffect(() => {
    drawFrame();
  }, [drawFrame, progress]);

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    const total = flatStitches.current.length;
    currentStitchRef.current = Math.round(val * (total - 1));
    progressRef.current = val;
    setProgress(val);
    drawFrame();
  };

  const handlePlayPause = () => {
    if (!isPlaying && progressRef.current >= 1) {
      // Reset if at end
      currentStitchRef.current = 0;
      progressRef.current = 0;
      setProgress(0);
    }
    setIsPlaying(!isPlaying);
  };

  const handleReset = () => {
    setIsPlaying(false);
    currentStitchRef.current = 0;
    progressRef.current = 0;
    setProgress(0);
    drawFrame();
  };

  if (!plan || plan.blocks.length === 0) return null;

  const currentIdx = currentStitchRef.current;
  const total = flatStitches.current.length;
  const currentColor = total > 0 && currentIdx < total
    ? flatStitches.current[currentIdx].color
    : '#000000';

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
          <span>{currentIdx.toLocaleString()} / {total.toLocaleString()}</span>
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
