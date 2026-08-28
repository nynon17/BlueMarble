import { useEffect, useRef } from 'react';
import './Starfield.css';

const STAR_COUNT = 280;
const SHOOT_MIN_MS = 20_000;
const SHOOT_MAX_MS = 40_000;

function rand(a, b) {
  return a + Math.random() * (b - a);
}

function createStars(w, h) {
  return Array.from({ length: STAR_COUNT }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    r: rand(0.4, 1.6),
    base: rand(0.25, 0.85),
    phase: Math.random() * Math.PI * 2,
    speed: rand(0.4, 1.4),
  }));
}

/**
 * Full-page canvas starfield with soft twinkles and rare shooting stars.
 */
export default function Starfield() {
  const canvasRef = useRef(null);
  const stateRef = useRef({
    stars: [],
    shoots: [],
    nextShoot: 0,
    w: 0,
    h: 0,
    dpr: 1,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    const st = stateRef.current;
    let raf = 0;
    let running = true;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      st.dpr = dpr;
      st.w = window.innerWidth;
      st.h = window.innerHeight;
      canvas.width = Math.floor(st.w * dpr);
      canvas.height = Math.floor(st.h * dpr);
      canvas.style.width = `${st.w}px`;
      canvas.style.height = `${st.h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      st.stars = createStars(st.w, st.h);
    };

    const scheduleShoot = (now) => {
      st.nextShoot = now + rand(SHOOT_MIN_MS, SHOOT_MAX_MS);
    };

    const spawnShoot = () => {
      // Diagonal streak across upper sky, various directions
      const fromLeft = Math.random() > 0.5;
      const y0 = rand(st.h * 0.05, st.h * 0.55);
      const x0 = fromLeft ? rand(-40, st.w * 0.3) : rand(st.w * 0.7, st.w + 40);
      const angle = fromLeft ? rand(-0.55, -0.15) : rand(Math.PI + 0.15, Math.PI + 0.55);
      const speed = rand(520, 780);
      const life = rand(0.85, 1.15);
      st.shoots.push({
        x: x0,
        y: y0,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life,
        age: 0,
        len: rand(70, 120),
      });
    };

    resize();
    scheduleShoot(performance.now());
    window.addEventListener('resize', resize);

    let last = performance.now();

    const frame = (now) => {
      if (!running) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      const { w, h, stars, shoots } = st;
      ctx.clearRect(0, 0, w, h);

      // Soft vignette-like empty space — gradient drawn in CSS behind canvas.
      for (const s of stars) {
        const tw =
          s.base *
          (0.55 + 0.45 * Math.sin(now * 0.001 * s.speed + s.phase));
        const a = Math.max(0.08, Math.min(1, tw));
        ctx.beginPath();
        ctx.fillStyle = `rgba(220, 230, 255, ${a})`;
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (now >= st.nextShoot) {
        spawnShoot();
        scheduleShoot(now);
      }

      for (let i = shoots.length - 1; i >= 0; i--) {
        const sh = shoots[i];
        sh.age += dt;
        sh.x += sh.vx * dt;
        sh.y += sh.vy * dt;

        const t = sh.age / sh.life;
        if (t >= 1) {
          shoots.splice(i, 1);
          continue;
        }

        // Fade in quickly, fade out smoothly
        const fade = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
        const alpha = Math.max(0, fade) * 0.9;

        const nx = sh.vx / (Math.hypot(sh.vx, sh.vy) || 1);
        const ny = sh.vy / (Math.hypot(sh.vx, sh.vy) || 1);
        const tx = sh.x - nx * sh.len;
        const ty = sh.y - ny * sh.len;

        const grad = ctx.createLinearGradient(tx, ty, sh.x, sh.y);
        grad.addColorStop(0, `rgba(200, 220, 255, 0)`);
        grad.addColorStop(0.6, `rgba(210, 225, 255, ${alpha * 0.35})`);
        grad.addColorStop(1, `rgba(255, 255, 255, ${alpha})`);

        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(sh.x, sh.y);
        ctx.stroke();

        ctx.beginPath();
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
        ctx.arc(sh.x, sh.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="starfield" aria-hidden="true" />;
}
