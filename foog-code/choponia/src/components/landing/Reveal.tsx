'use client';
import { useEffect } from 'react';

const fmt = (n: number) => n.toLocaleString('ru-RU').replace(/[ ,]/g, ' ');

function count(el: HTMLElement) {
  const t = +(el.dataset.count ?? 0);
  const pre = el.dataset.pre ?? '';
  const suf = el.dataset.suf ?? '';
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.textContent = pre + fmt(t) + suf;
    return;
  }
  const t0 = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / 1200);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = pre + fmt(Math.round(t * e)) + suf;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** .reveal elementlarini koʻrinishga kirganda chiqaradi va [data-count] hisoblagichlarini ishga tushiradi */
export function Reveal() {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>('.reveal:not(.in)'));
    if (!('IntersectionObserver' in window)) {
      els.forEach((el) => el.classList.add('in'));
      return;
    }
    const io = new IntersectionObserver(
      (es) =>
        es.forEach((e) => {
          if (!e.isIntersecting) return;
          const el = e.target as HTMLElement;
          el.classList.add('in');
          el.querySelectorAll<HTMLElement>('[data-count]').forEach(count);
          io.unobserve(el);
        }),
      { threshold: 0.12 },
    );
    els.forEach((el, i) => {
      el.style.transitionDelay = (i % 4) * 70 + 'ms';
      io.observe(el);
    });
    return () => io.disconnect();
  }, []);
  return null;
}
