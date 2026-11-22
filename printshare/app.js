/* PrintShare — interactive bits & printer illustrations */
(function () {
  const fmt = n => n.toLocaleString('ru-RU').replace(/ |,/g, ' ') + ' so‘m';

  /* ---------- Printer data (only these three) ---------- */
  const PRINTERS = {
    l8:  { id: 'l8',  model: 'B.L-8050',  ref: 'Epson EcoTank L8050 asosida', cat: 'A4 rangli fotoprinter',
           price: 5000000,  share: 50000,  sold: 64, accent: '#23469B', pages: 18240, load: 72 },
    l18: { id: 'l18', model: 'B.L-18050', ref: 'Epson EcoTank L18050 asosida', cat: 'A3+ rangli fotoprinter',
           price: 10000000, share: 100000, sold: 41, accent: '#087F80', pages: 12960, load: 58 },
    wf:  { id: 'wf',  model: 'B.WF-5890', ref: 'Epson WorkForce Pro WF-C5890 asosida', cat: 'Ofis va biznes printeri',
           price: 12000000, share: 120000, sold: 27, accent: '#D9AD58', pages: 17420, load: 66 }
  };

  /* ---------- SVG illustrations ---------- */
  let uid = 0;
  function ecotank(wide) {
    const u = 'e' + (uid++);
    const W = wide ? 460 : 380;          // canvas width
    const bx = 30, bw = W - 60;          // body
    const inks = ['#111', '#00A6D6', '#D6007E', '#F5D300', '#7FD3EE', '#F08CC4'];
    const tankX = bx + bw - 92;
    let tanks = '';
    inks.forEach((c, i) => {
      tanks += `<rect x="${tankX + 8 + i * 13}" y="151" width="9" height="30" rx="2" fill="#0d0f12"/>
                <rect x="${tankX + 8 + i * 13}" y="${160 + (i % 3) * 3}" width="9" height="${21 - (i % 3) * 3}" rx="2" fill="${c}" opacity=".92"/>`;
    });
    return `<svg viewBox="0 0 ${W} 250" xmlns="http://www.w3.org/2000/svg" role="img">
      <defs>
        <linearGradient id="${u}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3f47"/><stop offset=".12" stop-color="#23272d"/><stop offset="1" stop-color="#0e1013"/></linearGradient>
        <linearGradient id="${u}t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a5059"/><stop offset="1" stop-color="#2a2e34"/></linearGradient>
        <linearGradient id="${u}g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
        <linearGradient id="${u}p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#e9edf2"/></linearGradient>
      </defs>
      <!-- rear paper support -->
      <path d="M${bx + 70} 74 L${bx + 84} 18 L${bx + bw - 150} 18 L${bx + bw - 136} 74Z" fill="#1b1e23"/>
      <path d="M${bx + 92} 70 L${bx + 102} 30 L${bx + bw - 168} 30 L${bx + bw - 158} 70Z" fill="url(#${u}p)" opacity=".95"/>
      <!-- top face -->
      <path d="M${bx + 14} 70 Q${bx + 16} 62 ${bx + 28} 62 L${bx + bw - 28} 62 Q${bx + bw - 16} 62 ${bx + bw - 14} 70 L${bx + bw} 96 L${bx} 96Z" fill="url(#${u}t)"/>
      <path d="M${bx + 30} 70 L${bx + bw - 30} 70" stroke="#5c636d" stroke-width="1.2"/>
      <!-- scanner lid seam -->
      <path d="M${bx + 4} 96 L${bx + bw - 4} 96" stroke="#555c66" stroke-width="1.5"/>
      <!-- body -->
      <rect x="${bx}" y="96" width="${bw}" height="112" rx="14" fill="url(#${u}b)"/>
      <rect x="${bx}" y="96" width="${bw}" height="20" rx="10" fill="url(#${u}g)"/>
      <!-- touch panel -->
      <rect x="${bx + 22}" y="112" width="74" height="30" rx="5" fill="#0a0b0d" stroke="#3b414a"/>
      <rect x="${bx + 27}" y="116" width="46" height="22" rx="3" fill="#1d3b6e"/>
      <rect x="${bx + 30}" y="119" width="20" height="3" rx="1.5" fill="#7fb2ff" opacity=".9"/>
      <rect x="${bx + 30}" y="125" width="34" height="2.5" rx="1.2" fill="#7fb2ff" opacity=".5"/>
      <rect x="${bx + 30}" y="130" width="28" height="2.5" rx="1.2" fill="#7fb2ff" opacity=".5"/>
      <circle cx="${bx + 86}" cy="127" r="5" fill="#16181c" stroke="#4b525c"/>
      <circle cx="${bx + 86}" cy="127" r="1.6" fill="#2fd27a"/>
      <!-- output slot -->
      <rect x="${bx + 112}" y="160" width="${bw - 230}" height="10" rx="5" fill="#050607"/>
      <!-- front cassette -->
      <rect x="${bx + 14}" y="178" width="${bw - 120}" height="22" rx="6" fill="#16191d" stroke="#2a2f36"/>
      <rect x="${bx + 14 + (bw - 120) / 2 - 22}" y="186" width="44" height="5" rx="2.5" fill="#0a0b0d"/>
      <!-- ink tanks -->
      <rect x="${tankX}" y="144" width="88" height="44" rx="8" fill="#15181c" stroke="#30353d"/>
      ${tanks}
      <!-- label -->
      <rect x="${bx + bw - 88}" y="118" width="58" height="10" rx="5" fill="#2c3138"/>
      <!-- output tray -->
      <path d="M${bx + 118} 170 L${bx + bw - 124} 170 L${bx + bw - 108} 214 L${bx + 102} 214Z" fill="#1f2328" opacity=".96"/>
      <path d="M${bx + 130} 172 L${bx + bw - 136} 172 L${bx + bw - 126} 196 L${bx + 120} 196Z" fill="url(#${u}p)" opacity=".85"/>
      <!-- feet -->
      <rect x="${bx + 22}" y="206" width="30" height="5" rx="2" fill="#07080a"/>
      <rect x="${bx + bw - 52}" y="206" width="30" height="5" rx="2" fill="#07080a"/>
    </svg>`;
  }

  function workforce() {
    const u = 'w' + (uid++);
    return `<svg class="is-tall" viewBox="0 0 320 330" xmlns="http://www.w3.org/2000/svg" role="img">
      <defs>
        <linearGradient id="${u}a" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f7f8fa"/><stop offset=".55" stop-color="#ffffff"/><stop offset="1" stop-color="#dfe3e9"/></linearGradient>
        <linearGradient id="${u}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fafbfc"/><stop offset="1" stop-color="#d9dde4"/></linearGradient>
        <linearGradient id="${u}d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a505a"/><stop offset="1" stop-color="#22262c"/></linearGradient>
        <linearGradient id="${u}s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1e3f7a"/><stop offset="1" stop-color="#0f203f"/></linearGradient>
      </defs>
      <!-- ADF / scanner -->
      <path d="M58 46 L90 22 L250 22 L262 46Z" fill="#3a3f47"/>
      <path d="M100 30 L238 30 L246 42 L94 42Z" fill="#f4f6f9"/>
      <rect x="44" y="46" width="232" height="34" rx="8" fill="url(#${u}b)" stroke="#cfd5dd"/>
      <rect x="56" y="58" width="150" height="6" rx="3" fill="#2a2f36" opacity=".85"/>
      <!-- scanner glass seam -->
      <rect x="40" y="80" width="240" height="20" rx="5" fill="#e8ebf0" stroke="#cfd5dd"/>
      <!-- main body -->
      <rect x="34" y="98" width="252" height="130" rx="12" fill="url(#${u}a)" stroke="#d3d8df"/>
      <!-- control panel (tilted) -->
      <path d="M44 100 L150 100 L144 136 L50 136Z" fill="url(#${u}d)"/>
      <rect x="58" y="106" width="74" height="24" rx="3" fill="url(#${u}s)"/>
      <rect x="63" y="111" width="22" height="14" rx="2" fill="#2c5cb3"/>
      <rect x="89" y="111" width="22" height="14" rx="2" fill="#0e8a8b"/>
      <rect x="115" y="111" width="12" height="14" rx="2" fill="#c99c45"/>
      <!-- output bay -->
      <rect x="160" y="112" width="112" height="44" rx="6" fill="#2b3037"/>
      <rect x="166" y="118" width="100" height="22" rx="3" fill="#121418"/>
      <path d="M172 136 L260 136 L264 150 L168 150Z" fill="#f3f5f8"/>
      <!-- front panel lines -->
      <rect x="44" y="164" width="232" height="2" fill="#e1e5ea"/>
      <rect x="44" y="196" width="232" height="2" fill="#e1e5ea"/>
      <circle cx="262" cy="180" r="5" fill="#eef1f5" stroke="#c7cdd5"/>
      <!-- paper cassettes -->
      <rect x="34" y="226" width="252" height="40" rx="8" fill="url(#${u}b)" stroke="#d3d8df"/>
      <rect x="135" y="240" width="50" height="7" rx="3.5" fill="#bfc6cf"/>
      <rect x="34" y="264" width="252" height="40" rx="8" fill="url(#${u}b)" stroke="#d3d8df"/>
      <rect x="135" y="278" width="50" height="7" rx="3.5" fill="#bfc6cf"/>
      <!-- brand chip -->
      <rect x="48" y="176" width="52" height="8" rx="4" fill="#cfd5dd"/>
      <!-- feet -->
      <rect x="48" y="302" width="30" height="6" rx="2" fill="#9aa2ad"/>
      <rect x="242" y="302" width="30" height="6" rx="2" fill="#9aa2ad"/>
    </svg>`;
  }

  const svgFor = id => id === 'wf' ? workforce() : ecotank(id === 'l18');

  /* hero stage */
  document.querySelectorAll('[data-printer]').forEach(el => {
    const id = el.dataset.printer;
    el.innerHTML = svgFor(id) + `<figcaption>${PRINTERS[id].model}</figcaption>`;
  });

  /* ---------- Marketplace cards ---------- */
  const cardsEl = document.getElementById('cards');
  cardsEl.innerHTML = Object.values(PRINTERS).map(p => `
    <article class="pcard reveal" style="--accent:${p.accent}">
      <div class="pcard__media">
        <span class="pcard__badge"><i></i>${p.cat}</span>
        <span class="pcard__shares">100 ulush</span>
        ${svgFor(p.id)}
      </div>
      <div class="pcard__body">
        <h3 class="pcard__model">${p.model}</h3>
        <div class="pcard__ref">${p.ref}</div>
        <div class="pcard__price"><span>Printer qiymati</span><b>${fmt(p.price)}</b></div>
        <ul class="pcard__specs">
          <li><span>Jami ulushlar</span><b>100 ta</b></li>
          <li class="hl"><span>1 ta ulush narxi</span><b>${fmt(p.share)}</b></li>
          <li class="gold"><span>1 ta ulush</span><b>1% egalik</b></li>
          <li><span>Kategoriya</span><b>${p.cat.split(' ')[0]}</b></li>
        </ul>
        <div class="progress">
          <div class="progress__top"><span>Sotilgan ulushlar <em style="font-style:normal;color:#B98A2E">(demo)</em></span><b>${p.sold} / 100</b></div>
          <div class="progress__bar"><i data-w="${p.sold}"></i></div>
        </div>
        <div class="pcard__foot">
          <a href="#kalkulyator" class="btn btn--primary btn--lg" data-pick="${p.id}">Ulush sotib olish</a>
          <a href="#kalkulyator" class="btn btn--icon" data-pick="${p.id}" aria-label="Hisoblash">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h8"/></svg>
          </a>
        </div>
      </div>
    </article>`).join('');

  /* ---------- Dashboard (demo data) ---------- */
  // Revenue chart: illustrative values in thousand so'm
  const months = ['Iyn', 'Iyl', 'Avg', 'Sen', 'Okt', 'Noy'];
  const rev = [820, 940, 1010, 1130, 1080, 1240];
  const cost = [430, 470, 500, 540, 520, 590];
  (function chart() {
    const W = 560, H = 260, L = 44, B = 30, T = 14, max = 1400;
    const cw = (W - L - 10) / months.length;
    const y = v => T + (H - T - B) * (1 - v / max);
    let g = '';
    [0, 350, 700, 1050, 1400].forEach(v => {
      g += `<line x1="${L}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}" stroke="#EEF1F5"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    });
    let bars = '', pts = [];
    months.forEach((m, i) => {
      const cx = L + cw * i + cw / 2;
      bars += `<rect x="${cx - 17}" y="${y(rev[i])}" width="15" height="${y(0) - y(rev[i])}" rx="4" fill="#23469B"/>
               <rect x="${cx + 2}" y="${y(cost[i])}" width="15" height="${y(0) - y(cost[i])}" rx="4" fill="#D9AD58"/>
               <text x="${cx}" y="${H - 8}" text-anchor="middle">${m}</text>`;
      pts.push([cx, y(rev[i] - cost[i])]);
    });
    const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0] + ' ' + p[1]).join(' ');
    const dots = pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="#fff" stroke="#087F80" stroke-width="2.5"/>`).join('');
    document.getElementById('chart').innerHTML =
      `<svg viewBox="0 0 ${W} ${H}">${g}${bars}<path d="${line}" fill="none" stroke="#087F80" stroke-width="2.5" stroke-linejoin="round"/>${dots}</svg>`;
  })();

  // Donut: my shares (demo) — 10 + 3 + 4 = 17 shares
  (function donut() {
    const data = [['B.L-8050', 10, '#23469B'], ['B.L-18050', 3, '#087F80'], ['B.WF-5890', 4, '#D9AD58']];
    const total = data.reduce((s, d) => s + d[1], 0), r = 46, C = 2 * Math.PI * r;
    let off = 0, arcs = '';
    data.forEach(d => {
      const len = C * d[1] / total;
      arcs += `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${d[2]}" stroke-width="14" stroke-dasharray="${len - 2} ${C - len + 2}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)"/>`;
      off += len;
    });
    document.getElementById('donut').innerHTML = `<circle cx="60" cy="60" r="${r}" fill="none" stroke="#F1F3F7" stroke-width="14"/>${arcs}
      <text x="60" y="58" text-anchor="middle" font-family="Montserrat" font-weight="700" font-size="20" fill="#131F2E">${total}</text>
      <text x="60" y="74" text-anchor="middle" font-family="Inter" font-size="10" fill="#8A94A6">ulush</text>`;
    document.getElementById('donutLegend').innerHTML = data.map(d =>
      `<li><span><i style="background:${d[2]}"></i>${d[0]}</span><b>${d[1]} ta</b></li>`).join('');
  })();

  // Printer activity (demo)
  document.getElementById('activity').innerHTML = Object.values(PRINTERS).map(p => `
    <li>
      <div class="activity__thumb">${svgFor(p.id)}</div>
      <div><div class="activity__name">${p.model}</div><div class="activity__meta">Yuklanish ${p.load}% · Faol</div><div class="activity__bar"><i style="width:${p.load}%"></i></div></div>
      <div class="activity__pages">${p.pages.toLocaleString('ru-RU').replace(/ /g, ' ')}<small>sahifa</small></div>
    </li>`).join('');

  /* ---------- Calculator ---------- */
  const seg = document.getElementById('calcPrinter');
  const inp = document.getElementById('calcShares');
  const rng = document.getElementById('calcRange');
  let current = 'l8';
  function calc() {
    let n = Math.round(+inp.value || 1);
    n = Math.max(1, Math.min(100, n));
    inp.value = n; rng.value = n;
    rng.style.setProperty('--p', n + '%');
    const p = PRINTERS[current], sum = n * p.share;
    document.getElementById('calcAmount').textContent = fmt(sum);
    document.getElementById('calcPct').textContent = n + '%';
    document.getElementById('calcBar').style.width = n + '%';
    document.getElementById('calcFormula').textContent =
      `${p.model} · ${n} ta ulush × ${fmt(p.share)} = ${fmt(sum)} = ${n}% egalik`;
  }
  function pick(id) {
    current = id;
    seg.querySelectorAll('button').forEach(b => b.classList.toggle('is-active', b.dataset.id === id));
    calc();
  }
  seg.addEventListener('click', e => { const b = e.target.closest('button'); if (b) pick(b.dataset.id); });
  inp.addEventListener('input', () => { if (inp.value !== '') calc(); });
  inp.addEventListener('blur', calc);
  rng.addEventListener('input', () => { inp.value = rng.value; calc(); });
  document.querySelectorAll('[data-step]').forEach(b =>
    b.addEventListener('click', () => { inp.value = (+inp.value || 0) + +b.dataset.step; calc(); }));
  document.addEventListener('click', e => { const a = e.target.closest('[data-pick]'); if (a) pick(a.dataset.pick); });
  calc();

  /* ---------- Header, nav, reveal ---------- */
  const header = document.querySelector('.header');
  const onScroll = () => header.classList.toggle('is-scrolled', scrollY > 8);
  addEventListener('scroll', onScroll, { passive: true }); onScroll();

  const nav = document.getElementById('nav');
  document.getElementById('burger').addEventListener('click', () => nav.classList.toggle('is-open'));
  nav.addEventListener('click', e => { if (e.target.tagName === 'A') nav.classList.remove('is-open'); });

  const links = [...nav.querySelectorAll('a')];
  const sections = links.map(a => document.querySelector(a.getAttribute('href') === '#top' ? '.hero' : a.getAttribute('href')));
  addEventListener('scroll', () => {
    let idx = 0;
    sections.forEach((s, i) => { if (s && s.getBoundingClientRect().top < 140) idx = i; });
    links.forEach((a, i) => a.classList.toggle('is-active', i === idx));
  }, { passive: true });

  document.querySelectorAll('.section__head, .stat, .step, .panel, .kpi, .calc__card, .value, .risk').forEach(el => el.classList.add('reveal'));
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (!en.isIntersecting) return;
      en.target.classList.add('is-in');
      en.target.querySelectorAll('[data-w]').forEach(i => i.style.width = i.dataset.w + '%');
      io.unobserve(en.target);
    });
  }, { threshold: .12 }) : null;
  document.querySelectorAll('.reveal').forEach(el => {
    if (io) io.observe(el); else { el.classList.add('is-in'); el.querySelectorAll('[data-w]').forEach(i => i.style.width = i.dataset.w + '%'); }
  });
})();
