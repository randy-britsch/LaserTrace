'use client';

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ChangeEvent } from 'react';
import Image from 'next/image';

const ANIMATION_DURATION_MS = 6000;

export default function LandingComparison() {
  const [position, setPosition] = useState(50);
  const [playing, setPlaying] = useState(false);
  const direction = useRef(1);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!prefersReducedMotion) setPlaying(true);
  }, []);

  useEffect(() => {
    if (!playing) return;

    let previousFrame: number | null = null;
    let animationFrame = 0;
    const animate = (timestamp: number) => {
      if (previousFrame === null) previousFrame = timestamp;
      const elapsed = Math.min(timestamp - previousFrame, 50);
      previousFrame = timestamp;
      setPosition((current) => {
        let next = current + direction.current * elapsed * 100 / ANIMATION_DURATION_MS;
        if (next >= 100) {
          next = 100;
          direction.current = -1;
        }
        if (next <= 0) {
          next = 0;
          direction.current = 1;
        }
        return next;
      });
      animationFrame = window.requestAnimationFrame(animate);
    };

    animationFrame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(animationFrame);
  }, [playing]);

  const handleSliderChange = (event: ChangeEvent<HTMLInputElement>) => {
    setPlaying(false);
    setPosition(Number(event.currentTarget.value));
  };

  const frameStyle = { '--split': `${position}%` } as CSSProperties;

  return (
    <div className="landing-comparison-demo">
      <div
        id="landing-comparison-frame"
        className="landing-comparison-frame"
        style={frameStyle}
        role="group"
        aria-label="Interactive comparison of the original sailboat drawing and its embroidered version"
      >
        <div className="landing-comparison-picture landing-comparison-before">
          <Image
            src="/landing/sailboat-original.webp"
            alt="Original flat sailboat illustration"
            width={500}
            height={500}
            sizes="(max-width: 900px) 100vw, 860px"
            draggable={false}
          />
        </div>
        <div className="landing-comparison-picture landing-comparison-after" aria-hidden="true">
          <Image
            src="/landing/sailboat-embroidered.webp"
            alt=""
            width={1362}
            height={1155}
            sizes="(max-width: 900px) 100vw, 860px"
            draggable={false}
          />
        </div>
        <div className="landing-comparison-divider" aria-hidden="true" />
        <div className="landing-comparison-handle" aria-hidden="true">↔</div>
        <span className="landing-comparison-tag landing-comparison-tag-left" aria-hidden="true">Original</span>
        <span className="landing-comparison-tag landing-comparison-tag-right" aria-hidden="true">Embroidered</span>
        <input
          className="landing-comparison-slider"
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(position)}
          aria-label="Move the comparison divider"
          aria-valuetext={`Divider at ${Math.round(position)} percent of the image width`}
          aria-describedby="landing-comparison-hint"
          onChange={handleSliderChange}
        />
      </div>
      <div className="landing-comparison-controls">
        <button
          type="button"
          onClick={() => setPlaying((current) => !current)}
          aria-pressed={playing}
        >
          {playing ? 'Pause animation' : 'Play animation'}
        </button>
      </div>
      <p id="landing-comparison-hint" className="landing-comparison-caption">
        Drag the divider or use the arrow keys to compare the drawing with its embroidered result.
        {playing ? ' The comparison is moving automatically.' : ' Manual adjustment pauses the animation.'}
      </p>
    </div>
  );
}
