export const LANGUAGES = [
  { value: 'uz', label: 'Oʻzbekcha' },
  { value: 'ru', label: 'Русский' },
  { value: 'en', label: 'English' },
];

export const DIFFICULTIES = [
  { value: 'easy', label: 'Oson' },
  { value: 'medium', label: 'Oʻrta' },
  { value: 'hard', label: 'Qiyin' },
];

export const GAME_MODES = [
  { value: 'classic', label: 'Klassik', desc: 'Toʻgʻri va tez javob koʻproq ball beradi, ketma-ketlik bonusi bor.' },
  { value: 'accuracy', label: 'Aniqlik', desc: 'Faqat toʻgʻrilik muhim — tezlik ballga taʼsir qilmaydi.' },
  { value: 'blitz', label: 'Blitz', desc: 'Vaqt ikki baravar qisqa, tezlik juda muhim.' },
];

export const TIME_LIMITS = [5, 10, 20, 30, 60, 90, 120];
export const POINT_OPTIONS = [
  { value: 0, label: 'Ballsiz' },
  { value: 500, label: '500' },
  { value: 1000, label: 'Standart (1000)' },
  { value: 2000, label: 'Ikki baravar (2000)' },
];

export const ANSWER_STYLES = [
  { bg: 'bg-ans-red', ring: 'ring-ans-red', hex: '#e21b3c', shape: 'triangle', letter: 'A' },
  { bg: 'bg-ans-blue', ring: 'ring-ans-blue', hex: '#1368ce', shape: 'diamond', letter: 'B' },
  { bg: 'bg-ans-yellow', ring: 'ring-ans-yellow', hex: '#d89e00', shape: 'circle', letter: 'C' },
  { bg: 'bg-ans-green', ring: 'ring-ans-green', hex: '#26890c', shape: 'square', letter: 'D' },
];

export const label = (list, value) => list.find((x) => x.value === value)?.label ?? value;

const pad = (n) => String(n).padStart(2, '0');
export const fmtDate = (d) => {
  if (!d) return '—';
  const x = new Date(d);
  return `${pad(x.getDate())}.${pad(x.getMonth() + 1)}.${x.getFullYear()} ${pad(x.getHours())}:${pad(x.getMinutes())}`;
};
