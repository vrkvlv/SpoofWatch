import React, { useEffect, useRef } from 'react';

interface AeroShardsFallbackProps {
  shardColor?: string;
  accentColor?: string;
  count?: number;
}

interface FallbackShard {
  level: number;
  phase: number;
  lane: number;
  size: number;
  sides: number;
  shape: Array<[number, number]>;
  rot: number;
  rotSpeed: number;
  tilt: number;
  tint: number;
  driftPhase: number;
}

/**
 * Automatic Canvas 2D fallback for AeroShards when WebGPU (`navigator.gpu`)
 * is unavailable (e.g., Firefox, Linux Chrome without Vulkan, or older GPUs).
 * Reproduces the flowing 3D-ribbon violet glass shards + `+` crosshair markers.
 */
export const AeroShardsFallback: React.FC<AeroShardsFallbackProps> = ({
  shardColor = '#896ABD',
  accentColor = '#A855F7',
  count = 420,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let width = 1;
    let height = 1;
    let dpr = 1;
    let pointerX = 0.5;
    let pointerY = 0.5;
    const pulses: Array<{ x: number; y: number; age: number }> = [];

    // Deterministic PRNG matching AeroShards visual rhythm
    let seed = 1337;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const SLOPES: Array<[number, number]> = [
      [0.24, -0.36],
      [-0.32, 0.08],
      [0.34, -0.04],
      [-0.14, 0.36],
      [0.42, 0.16],
    ];
    const FADE = [0.92, 0.72, 0.48, 0.30, 0.18];
    const SCALE = [1.0, 0.84, 0.68, 0.54, 0.42];

    const shards: FallbackShard[] = [];
    for (let i = 0; i < count; i++) {
      const level = i % 5;
      const sides = rand() < 0.55 ? 3 : rand() < 0.8 ? 4 : 5;
      const shape: Array<[number, number]> = [];
      if (sides === 3) {
        const sp = 0.24 + rand() * 0.18;
        shape.push([1.0, (rand() - 0.5) * 0.12]);
        shape.push([-0.6, sp]);
        shape.push([-0.6, -sp]);
      } else {
        const stretch = 0.42 + rand() * 0.32;
        const turn = rand() * Math.PI * 2;
        for (let k = 0; k < sides; k++) {
          const a = turn + ((k + (rand() - 0.5) * 0.45) * Math.PI * 2) / sides;
          shape.push([Math.cos(a), Math.sin(a) * stretch]);
        }
      }
      shards.push({
        level,
        phase: rand(),
        lane: (rand() * 2 - 1) * (0.14 + level * 0.03),
        size: (11 + rand() * rand() * 26) * SCALE[level],
        sides,
        shape,
        rot: (rand() - 0.5) * 0.8,
        rotSpeed: (rand() - 0.5) * 0.35,
        tilt: 0.35 + rand() * 0.65,
        tint: rand(),
        driftPhase: rand() * Math.PI * 2,
      });
    }
    // Sort back-to-front by depth level
    shards.sort((a, b) => b.level - a.level);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointerX = (e.clientX - rect.left) / Math.max(rect.width, 1);
      pointerY = (e.clientY - rect.top) / Math.max(rect.height, 1);
    };
    const onDown = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom
      ) {
        pulses.push({
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
          age: 0,
        });
        if (pulses.length > 4) pulses.shift();
      }
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });

    let last = performance.now();
    let clock = 0;

    const render = (now: number) => {
      raf = requestAnimationFrame(render);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      clock += dt;

      ctx.clearRect(0, 0, width, height);

      // Update click pulses
      for (let i = pulses.length - 1; i >= 0; i--) {
        pulses[i].age += dt;
        if (pulses[i].age > 2.2) pulses.splice(i, 1);
      }

      const pxShift = (pointerX - 0.5) * 28;
      const pyShift = (pointerY - 0.5) * 18;

      // 1. Subtle `+` lattice markers & occasional `[+]` brackets
      const stepX = 118;
      const stepY = 104;
      const driftX = (clock * 10) % stepX;
      ctx.lineWidth = 1;
      for (let gx = -stepX; gx < width + stepX; gx += stepX) {
        for (let gy = 36; gy < height; gy += stepY) {
          const x = gx - driftX + pxShift * 0.25;
          const y = gy + pyShift * 0.25;
          const hash = Math.abs(Math.sin(gx * 12.9898 + gy * 78.233) * 43758.5453) % 1;
          if (hash > 0.52) continue;
          const blink = hash < 0.09 ? 0.45 + 0.55 * Math.sin(clock * 2.2 + gx) : 0;
          const alpha = 0.16 + blink * 0.35;
          ctx.strokeStyle = `rgba(192, 160, 240, ${alpha.toFixed(2)})`;
          ctx.beginPath();
          ctx.moveTo(x - 3.5, y);
          ctx.lineTo(x + 3.5, y);
          ctx.moveTo(x, y - 3.5);
          ctx.lineTo(x, y + 3.5);
          ctx.stroke();

          if (blink > 0.72) {
            const b = 9;
            const c = 3.5;
            ctx.strokeStyle = `rgba(216, 180, 254, ${(alpha * 0.85).toFixed(2)})`;
            ctx.beginPath();
            ctx.moveTo(x - b, y - b + c); ctx.lineTo(x - b, y - b); ctx.lineTo(x - b + c, y - b);
            ctx.moveTo(x + b - c, y - b); ctx.lineTo(x + b, y - b); ctx.lineTo(x + b, y - b + c);
            ctx.moveTo(x - b, y + b - c); ctx.lineTo(x - b, y + b); ctx.lineTo(x - b + c, y + b);
            ctx.moveTo(x + b - c, y + b); ctx.lineTo(x + b, y + b); ctx.lineTo(x + b, y + b - c);
            ctx.stroke();
          }
        }
      }

      // 2. Flowing glass shards across 5 depth ribbons
      for (const sh of shards) {
        const s = (sh.phase + clock * (0.022 - sh.level * 0.0025)) % 1;
        const [y0, y1] = SLOPES[sh.level];
        const wave =
          0.075 * Math.sin(s * Math.PI * 2 * 0.8 + sh.level * 2.1 - clock * 0.35) +
          0.03 * Math.sin(s * Math.PI * 2 * 1.9 + sh.driftPhase);
        const xNorm = -0.1 + 1.2 * s;
        const yNorm = 0.5 + y0 + (y1 - y0) * s + wave + sh.lane;

        const depthParallax = 1 - sh.level * 0.16;
        let x = xNorm * width + pxShift * depthParallax;
        let y = yNorm * height + pyShift * depthParallax;

        // Subtle pulse reaction on click
        let flash = 0;
        for (const p of pulses) {
          const dist = Math.hypot(x - p.x, y - p.y);
          const radius = p.age * 460;
          const band = Math.exp(-((dist - radius) * (dist - radius)) / 3600) * (1 - p.age / 2.2);
          if (band > 0.02) {
            flash = Math.max(flash, band);
            const dx = (x - p.x) / Math.max(dist, 1);
            const dy = (y - p.y) / Math.max(dist, 1);
            x += dx * band * 18;
            y += dy * band * 18;
          }
        }

        const taper = Math.sin(Math.min(1, Math.max(0, s)) * Math.PI);
        const alpha = FADE[sh.level] * (0.35 + 0.65 * taper);
        if (alpha < 0.03) continue;

        const angle =
          sh.rot +
          Math.atan2((y1 - y0) * height, 1.2 * width) +
          Math.sin(clock * sh.rotSpeed + sh.driftPhase) * 0.25;
        const sz = sh.size * (0.65 + 0.35 * taper);

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.cos(clock * 0.7 + sh.driftPhase)) * sh.tilt);

        ctx.beginPath();
        sh.shape.forEach(([px, py], idx) => {
          if (idx === 0) ctx.moveTo(px * sz, py * sz);
          else ctx.lineTo(px * sz, py * sz);
        });
        ctx.closePath();

        // Translucent violet glass body + crisp specular rim
        const fillAlpha = Math.min(0.65, alpha * (0.26 + flash * 0.35));
        ctx.fillStyle = sh.tint > 0.5
          ? `rgba(168, 85, 247, ${fillAlpha.toFixed(3)})`
          : `rgba(137, 106, 189, ${fillAlpha.toFixed(3)})`;
        ctx.fill();

        const strokeAlpha = Math.min(0.95, alpha * (0.58 + flash * 0.4));
        ctx.strokeStyle =
          flash > 0.25
            ? `rgba(243, 232, 255, ${strokeAlpha.toFixed(3)})`
            : sh.tint > 0.4
            ? `rgba(216, 180, 254, ${strokeAlpha.toFixed(3)})`
            : `rgba(167, 139, 250, ${strokeAlpha.toFixed(3)})`;
        ctx.lineWidth = sh.level === 0 ? 1.25 : 0.9;
        ctx.stroke();
        ctx.restore();
      }

      // Soft radial vignette so edges melt into pure black
      const grad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        Math.min(width, height) * 0.28,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.72
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.55)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    };

    raf = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [shardColor, accentColor, count]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="h-full w-full block"
    />
  );
};
