import { useEffect, useRef } from 'react';

const COLORS = ['#3279f9', '#7c5cff', '#e8487f', '#f5a623', '#1fa971'];

/** Particulas que flotan hacia arriba y se apartan del cursor, de fondo. */
export function Particles({ density = 1 }: { density?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const mouse = { x: -999, y: -999 };
    let dots: { x: number; y: number; vx: number; vy: number; speed: number; size: number; angle: number; color: string }[] = [];
    let width = 0;
    let height = 0;
    let frame = 0;

    const resize = () => {
      width = innerWidth;
      height = innerHeight;
      canvas.width = width * devicePixelRatio;
      canvas.height = height * devicePixelRatio;
      ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
      const count = Math.min(220, Math.round(((width * height) / 9000) * density));
      dots = Array.from({ length: count }, (_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: 0,
        vy: 0,
        speed: 0.08 + Math.random() * 0.22,
        size: 1.5 + Math.random() * 2.5,
        angle: Math.random() * Math.PI,
        color: COLORS[i % COLORS.length]!,
      }));
      draw();
    };

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = 'round';
      for (const d of dots) {
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = d.color;
        ctx.lineWidth = d.size;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x + Math.cos(d.angle) * d.size * 1.6, d.y + Math.sin(d.angle) * d.size * 1.6);
        ctx.stroke();
      }
    };

    const tick = () => {
      for (const d of dots) {
        const dx = d.x - mouse.x;
        const dy = d.y - mouse.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 130 && distance > 0) {
          const push = ((130 - distance) / 130) * 0.7;
          d.vx += (dx / distance) * push;
          d.vy += (dy / distance) * push;
        }
        d.vx *= 0.92;
        d.vy *= 0.92;
        d.x += d.vx;
        d.y += d.vy - d.speed;
        d.angle += 0.004;
        if (d.y < -10) d.y = height + 10;
        if (d.x < -10) d.x = width + 10;
        if (d.x > width + 10) d.x = -10;
      }
      draw();
      frame = requestAnimationFrame(tick);
    };

    const move = (e: PointerEvent) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    };

    resize();
    addEventListener('resize', resize);
    addEventListener('pointermove', move);
    if (!still) frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('resize', resize);
      removeEventListener('pointermove', move);
    };
  }, [density]);

  return <canvas ref={ref} aria-hidden className="no-imprimir pointer-events-none fixed inset-0 -z-10 h-dvh w-screen" />;
}
