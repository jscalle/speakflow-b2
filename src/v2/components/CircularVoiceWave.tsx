import { useEffect, useRef } from 'react';

interface CircularVoiceWaveProps {
  freqBars: number[];
  isListening: boolean;
  primaryColor: string;
  secondaryColor: string;
  statusColor?: string; // override tint on pass (green) or retry (amber)
  children?: React.ReactNode;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [56, 189, 248];
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export default function CircularVoiceWave({
  freqBars,
  isListening,
  primaryColor,
  secondaryColor,
  statusColor,
  children,
}: CircularVoiceWaveProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const freqRef = useRef<number[]>(freqBars);
  const listeningRef = useRef<boolean>(isListening);

  useEffect(() => {
    freqRef.current = freqBars;
  }, [freqBars]);

  useEffect(() => {
    listeningRef.current = isListening;
  }, [isListening]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 256;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = size / 2;
    const cy = size / 2;
    const baseRadius = 56;
    const ringCount = 12;
    const samples = 96;

    const [pr, pg, pb] = hexToRgb(statusColor || primaryColor);
    const [sr, sg, sb] = hexToRgb(statusColor || secondaryColor);

    let rafId = 0;
    let smoothedEnergy = 0.08;
    const start = performance.now();

    const draw = (now: number) => {
      const t = (now - start) * 0.001;
      const bars = freqRef.current;
      const avg =
        bars.length > 0 ? bars.reduce((acc, v) => acc + v, 0) / bars.length : 0.08;
      const peak = bars.length > 0 ? Math.max(...bars) : 0.08;
      const targetEnergy = listeningRef.current
        ? Math.max(0.14, avg * 0.75 + peak * 0.45)
        : 0.08;
      smoothedEnergy += (targetEnergy - smoothedEnergy) * 0.16;

      ctx.clearRect(0, 0, size, size);

      // Draw 12 concentric organic wavy rings from outer to inner
      for (let r = ringCount - 1; r >= 0; r--) {
        const u = r / (ringCount - 1); // 0 = innermost bright white, 1 = outermost colored wave
        const ringRadius = baseRadius + u * (10 + smoothedEnergy * 24);
        const lobeAmp = (3 + u * 34) * (0.28 + smoothedEnergy * 1.15);
        const freqA = 5 + (r % 4) * 2;
        const freqB = 3 + ((r + 2) % 3) * 2;
        const speedA = (r % 2 === 0 ? 1 : -1) * (0.7 + u * 0.9);
        const speedB = (r % 2 === 0 ? -1 : 1) * (0.45 + u * 0.6);
        const phase = r * 0.75;

        // Color blend: crisp white near center -> primaryColor -> secondaryColor on outer strands
        let cr: number;
        let cg: number;
        let cb: number;
        if (u < 0.28) {
          const k = u / 0.28;
          cr = Math.round(lerp(255, pr, k));
          cg = Math.round(lerp(255, pg, k));
          cb = Math.round(lerp(255, pb, k));
        } else {
          const k = (u - 0.28) / 0.72;
          cr = Math.round(lerp(pr, sr, k));
          cg = Math.round(lerp(pg, sg, k));
          cb = Math.round(lerp(pb, sb, k));
        }

        const alpha = u < 0.25 ? 0.85 - u * 0.6 : Math.max(0.16, 0.72 - u * 0.48);

        ctx.beginPath();
        for (let i = 0; i <= samples; i++) {
          const angle = (i / samples) * Math.PI * 2;
          // Sample live frequency bin around the circle so real voice modulates petals
          const barIdx = i % Math.max(1, bars.length);
          const localBin = listeningRef.current ? bars[barIdx] ?? 0.1 : 0.08;

          const wave =
            Math.sin(angle * freqA + t * speedA + phase) * 0.58 +
            Math.cos(angle * freqB + t * speedB - phase * 0.6) * 0.42;

          // Keep inner boundary cleanly outside baseRadius so the center circle stays crisp
          const displacement = Math.max(0, (wave * 0.5 + 0.5) * lobeAmp * (0.65 + localBin * 0.85));
          const rad = ringRadius + displacement;
          const x = cx + Math.cos(angle) * rad;
          const y = cy + Math.sin(angle) * rad;

          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = u < 0.22 ? 1.4 : 1.05;
        ctx.stroke();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [primaryColor, secondaryColor, statusColor]);

  return (
    <div className="v2-circular-wave-wrap">
      <canvas ref={canvasRef} className="v2-circular-wave-canvas" />
      <div className="v2-circular-wave-core">{children}</div>
    </div>
  );
}
