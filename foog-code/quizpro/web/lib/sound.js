'use client';
// Synthesised sound effects (Web Audio API) — no audio files to ship or license.
let ctx = null;
const KEY = 'qp_muted';

export const isMuted = () => typeof window !== 'undefined' && localStorage.getItem(KEY) === '1';
export const setMuted = (m) => localStorage.setItem(KEY, m ? '1' : '0');

function ac() {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, start, dur, { type = 'sine', gain = 0.18, slide } = {}) {
  const a = ac();
  if (!a) return;
  const t = a.currentTime + start;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

const sounds = {
  join: () => { tone(660, 0, 0.08, { type: 'triangle' }); tone(990, 0.07, 0.12, { type: 'triangle' }); },
  click: () => tone(520, 0, 0.06, { type: 'square', gain: 0.06 }),
  tick: () => tone(1200, 0, 0.05, { type: 'square', gain: 0.05 }),
  urgent: () => tone(880, 0, 0.09, { type: 'square', gain: 0.09 }),
  start: () => [392, 523, 659, 784].forEach((f, i) => tone(f, i * 0.12, 0.2, { type: 'triangle' })),
  question: () => { tone(523, 0, 0.12, { type: 'triangle' }); tone(784, 0.1, 0.2, { type: 'triangle' }); },
  correct: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.08, 0.18, { type: 'triangle', gain: 0.2 })),
  wrong: () => { tone(220, 0, 0.25, { type: 'sawtooth', gain: 0.12, slide: 140 }); tone(160, 0.2, 0.3, { type: 'sawtooth', gain: 0.1, slide: 90 }); },
  timeup: () => tone(440, 0, 0.4, { type: 'sawtooth', gain: 0.1, slide: 220 }),
  reveal: () => { tone(330, 0, 0.1); tone(440, 0.1, 0.1); tone(660, 0.2, 0.25); },
  victory: () =>
    [[523, 0], [523, 0.15], [523, 0.3], [698, 0.45], [880, 0.75], [784, 1.0], [1047, 1.2]].forEach(([f, t]) =>
      tone(f, t, t >= 1.2 ? 0.6 : 0.18, { type: 'triangle', gain: 0.2 })),
};

export function play(name) {
  if (isMuted()) return;
  try { sounds[name]?.(); } catch { /* audio unavailable */ }
}
