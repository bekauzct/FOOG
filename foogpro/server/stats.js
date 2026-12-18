'use strict';
// foogpro kunlik statistikasi. Serverda ishga tushiring (faqat o'qiydi, hech narsani o'zgartirmaydi):
//   sudo node /opt/foogpro/server/stats.js        -> oxirgi 14 kun
//   sudo node /opt/foogpro/server/stats.js 30     -> oxirgi 30 kun
const fs = require('fs');
const path = require('path');
const DATA = process.env.DATA_DIR || '/var/lib/foogpro';
const N = Math.max(1, Number(process.argv[2]) || 14);

const read = f => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch (e) { return null; } };
const W = read('world.json') || { players: {}, mahallas: [] };
const S = read('stats.json') || { days: {} };
const cnt = v => (Array.isArray(v) ? v.length : v || 0);

const players = Object.values(W.players || {});
const dayAgo = Date.now() - 864e5;
console.log(`Jami o'yinchilar: ${players.length} · mahallalar: ${(W.mahallas || []).length}`);
console.log(`Oxirgi 24 soatda: yangi ${players.filter(p => p.created > dayAgo).length}, o'ynagan ${players.filter(p => p.last > dayAgo).length}`);
console.log('');

const keys = Object.keys(S.days || {}).sort().slice(-N);
if (!keys.length) { console.log("Kunlik statistika hali yo'q (yangi server kodi ishga tushgandan keyin yig'ila boshlaydi)."); process.exit(0); }
const pad = (v, n) => String(v).padEnd(n);
console.log(pad('Sana', 12) + pad('Kirdi*', 8) + pad('Yangi', 7) + pad('Faol', 6) + pad('Taklifdan', 10) + pad('Qaytdi*', 9) + 'Manbalar (kirganlar)');
keys.forEach((k, i) => {
  const v = S.days[k], prev = i > 0 ? S.days[keys[i - 1]] : null;
  let back = '-';
  if (prev && Array.isArray(prev.new) && Array.isArray(v.active) && prev.new.length) back = prev.new.filter(p => v.active.includes(p)).length + '/' + prev.new.length;
  const src = Object.entries(v.vsrc || v.src || {}).map(([s, c]) => `${s}:${c}`).join(' ');
  console.log(pad(k, 12) + pad(v.vis == null ? '-' : cnt(v.vis), 8) + pad(cnt(v.new), 7) + pad(cnt(v.active), 6) + pad(v.viaRef || 0, 10) + pad(back, 9) + src);
});
console.log("\n* Kirdi: o'yinni ochgan qurilmalar (ro'yxatdan o'tmaganlar ham), kuniga bir marta. '-' bu kun hali sanalmagan.");
console.log("* Qaytdi: kecha kelgan yangi o'yinchilardan nechtasi shu kuni yana o'ynadi.");
const vk = keys.filter(k => S.days[k].vis != null);
if (vk.length >= 2) {
  const a = cnt(S.days[vk[vk.length - 1]].vis), b = cnt(S.days[vk[vk.length - 2]].vis);
  if (b) console.log(`Kirganlar: kecha ${b} -> bugun ${a} (${(((a / b) - 1) * 100).toFixed(1)}%, maqsad: +1%)`);
}
const t = keys.map(k => cnt(S.days[k].active));
if (t.length >= 8) {
  const a = t[t.length - 1], b = t[t.length - 8];
  if (b) console.log(`Faol o'yinchilar 7 kunda: ${b} -> ${a} (${(((a / b) - 1) * 100).toFixed(1)}%, maqsad: +7%)`);
}
