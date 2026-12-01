import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

const fontsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../assets/fonts');
const LETTERS = ['A', 'B', 'C', 'D'];
const MODE_LABEL = { classic: 'Klassik', accuracy: 'Aniqlik', blitz: 'Blitz' };

const fmtDate = (d) => (d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Asia/Tashkent' }) : '—');
const secs = (ms) => (ms / 1000).toFixed(1);

export function safeFilename(title) {
  return (title || 'results').replace(/[^\p{L}\p{N}\-_ ]/gu, '').trim().replace(/\s+/g, '_').slice(0, 60) || 'results';
}

export async function reportToExcel(report) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'QuizPro';
  wb.created = new Date();
  const header = { font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } } };
  const styleHeader = (ws) => ws.getRow(1).eachCell((c) => Object.assign(c, header));

  const sum = wb.addWorksheet('Umumiy');
  sum.columns = [{ header: 'Koʻrsatkich', key: 'k', width: 28 }, { header: 'Qiymat', key: 'v', width: 40 }];
  styleHeader(sum);
  sum.addRows([
    { k: 'Quiz', v: report.session.title },
    { k: 'PIN', v: report.session.pin },
    { k: 'Rejim', v: MODE_LABEL[report.session.mode] },
    { k: 'Boshlangan', v: fmtDate(report.session.startedAt) },
    { k: 'Yakunlangan', v: fmtDate(report.session.endedAt) },
    { k: 'Ishtirokchilar', v: report.summary.players },
    { k: 'Savollar', v: report.summary.questions },
    { k: 'Oʻrtacha natija (%)', v: report.summary.averageAccuracy },
    { k: 'Toʻgʻri javoblar (%)', v: report.summary.correctPct },
    { k: 'Notoʻgʻri javoblar (%)', v: report.summary.wrongPct },
    { k: 'Javobsiz (%)', v: report.summary.unansweredPct },
  ]);

  const lb = wb.addWorksheet('Reyting');
  lb.columns = [
    { header: 'Oʻrin', key: 'rank', width: 8 },
    { header: 'Ishtirokchi', key: 'nickname', width: 24 },
    { header: 'Ball', key: 'score', width: 10 },
    { header: 'Toʻgʻri', key: 'correct', width: 10 },
    { header: 'Notoʻgʻri', key: 'wrong', width: 10 },
    { header: 'Javobsiz', key: 'unanswered', width: 10 },
    { header: 'Aniqlik (%)', key: 'accuracy', width: 12 },
    { header: 'Oʻrtacha vaqt (s)', key: 'avg', width: 16 },
  ];
  styleHeader(lb);
  report.players.forEach((p) => lb.addRow({ ...p, avg: Number(secs(p.avgResponseMs)) }));

  const qs = wb.addWorksheet('Savollar');
  qs.columns = [
    { header: '#', key: 'n', width: 5 },
    { header: 'Savol', key: 'text', width: 50 },
    { header: 'Toʻgʻri javob', key: 'answer', width: 28 },
    { header: 'A', key: 'a', width: 6 }, { header: 'B', key: 'b', width: 6 },
    { header: 'C', key: 'c', width: 6 }, { header: 'D', key: 'd', width: 6 },
    { header: 'Toʻgʻri', key: 'correct', width: 9 },
    { header: 'Notoʻgʻri', key: 'wrong', width: 10 },
    { header: 'Javobsiz', key: 'unanswered', width: 10 },
    { header: 'Aniqlik (%)', key: 'accuracy', width: 12 },
    { header: 'Oʻrtacha vaqt (s)', key: 'avg', width: 16 },
  ];
  styleHeader(qs);
  report.questions.forEach((q) =>
    qs.addRow({
      n: q.index + 1,
      text: q.text,
      answer: `${LETTERS[q.correctIndex]}) ${q.options[q.correctIndex]}`,
      a: q.distribution[0], b: q.distribution[1], c: q.distribution[2], d: q.distribution[3],
      correct: q.correct, wrong: q.wrong, unanswered: q.unanswered, accuracy: q.accuracy,
      avg: Number(secs(q.avgResponseMs)),
    }),
  );

  // Answer matrix: one row per player, one column per question.
  const mx = wb.addWorksheet('Javoblar');
  mx.columns = [
    { header: 'Ishtirokchi', key: 'nickname', width: 24 },
    ...report.questions.map((q) => ({ header: `S${q.index + 1}`, key: `q${q.index}`, width: 7 })),
  ];
  styleHeader(mx);
  report.players.forEach((p) => {
    const row = { nickname: p.nickname };
    p.answers.forEach((a) => { row[`q${a.q}`] = `${LETTERS[a.selected]}${a.correct ? ' ✓' : ' ✗'}`; });
    const r = mx.addRow(row);
    p.answers.forEach((a) => {
      r.getCell(`q${a.q}`).font = { color: { argb: a.correct ? 'FF16A34A' : 'FFDC2626' }, bold: true };
    });
  });

  return wb.xlsx.writeBuffer();
}

export function reportToPdf(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: report.session.title, Author: 'QuizPro' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.registerFont('Regular', path.join(fontsDir, 'DejaVuSans.ttf'));
    doc.registerFont('Bold', path.join(fontsDir, 'DejaVuSans-Bold.ttf'));
    const W = doc.page.width - 80;

    doc.font('Bold').fontSize(20).fillColor('#1d4ed8').text('QuizPro — natijalar hisoboti');
    doc.moveDown(0.3).font('Bold').fontSize(14).fillColor('#111827').text(report.session.title);
    doc.font('Regular').fontSize(10).fillColor('#4b5563')
      .text(`PIN: ${report.session.pin}   ·   Rejim: ${MODE_LABEL[report.session.mode]}   ·   Sana: ${fmtDate(report.session.startedAt)}`);
    doc.moveDown();

    // Summary boxes
    const boxes = [
      ['Ishtirokchilar', report.summary.players],
      ['Savollar', report.summary.questions],
      ['Oʻrtacha natija', `${report.summary.averageAccuracy}%`],
      ['Javobsiz', `${report.summary.unansweredPct}%`],
    ];
    const bw = (W - 30) / 4;
    const by = doc.y;
    boxes.forEach(([label, value], i) => {
      const x = 40 + i * (bw + 10);
      doc.roundedRect(x, by, bw, 50, 6).fill('#eff6ff');
      doc.fillColor('#6b7280').font('Regular').fontSize(9).text(label, x + 10, by + 8, { width: bw - 20 });
      doc.fillColor('#1d4ed8').font('Bold').fontSize(16).text(String(value), x + 10, by + 24, { width: bw - 20 });
    });
    doc.y = by + 66;
    doc.x = 40;

    const table = (title, cols, rows) => {
      doc.font('Bold').fontSize(13).fillColor('#111827').text(title, 40);
      doc.moveDown(0.4);
      const drawHeader = () => {
        const y = doc.y;
        doc.rect(40, y, W, 18).fill('#2563eb');
        let x = 40;
        cols.forEach((c) => {
          doc.fillColor('#ffffff').font('Bold').fontSize(9).text(c.label, x + 4, y + 5, { width: c.w * W - 8, lineBreak: false, ellipsis: true });
          x += c.w * W;
        });
        doc.y = y + 18;
      };
      drawHeader();
      rows.forEach((r, ri) => {
        doc.font('Regular').fontSize(9);
        const h = Math.max(16, ...cols.map((c, ci) => doc.heightOfString(String(r[ci]), { width: c.w * W - 8 }) + 6));
        if (doc.y + h > doc.page.height - 50) { doc.addPage(); drawHeader(); }
        const y = doc.y;
        if (ri % 2) doc.rect(40, y, W, h).fill('#f3f4f6');
        let x = 40;
        cols.forEach((c, ci) => {
          doc.fillColor(c.color?.(r) || '#111827').font('Regular').fontSize(9).text(String(r[ci]), x + 4, y + 3, { width: c.w * W - 8 });
          x += c.w * W;
        });
        doc.y = y + h;
      });
      doc.moveDown();
    };

    table(
      'Reyting',
      [
        { label: 'Oʻrin', w: 0.08 }, { label: 'Ishtirokchi', w: 0.32 }, { label: 'Ball', w: 0.12 },
        { label: 'Toʻgʻri', w: 0.12 }, { label: 'Notoʻgʻri', w: 0.12 }, { label: 'Aniqlik', w: 0.12 }, { label: 'Vaqt (s)', w: 0.12 },
      ],
      report.players.map((p) => [p.rank, p.nickname, p.score, p.correct, p.wrong, `${p.accuracy}%`, secs(p.avgResponseMs)]),
    );

    table(
      'Savollar boʻyicha tahlil',
      [
        { label: '#', w: 0.05 }, { label: 'Savol', w: 0.4 }, { label: 'Toʻgʻri javob', w: 0.25 },
        { label: 'Toʻgʻri', w: 0.1 }, { label: 'Xato', w: 0.08 },
        { label: 'Aniqlik', w: 0.12, color: (r) => (parseInt(r[5]) < 50 ? '#dc2626' : '#16a34a') },
      ],
      report.questions.map((q) => [q.index + 1, q.text, `${LETTERS[q.correctIndex]}) ${q.options[q.correctIndex]}`, q.correct, q.wrong, `${q.accuracy}%`]),
    );

    doc.page.margins.bottom = 0; // allow footer inside the bottom margin without a page break
    doc.font('Regular').fontSize(8).fillColor('#9ca3af').text(`Yaratildi: ${fmtDate(new Date())} · QuizPro`, 40, doc.page.height - 40, { lineBreak: false });
    doc.end();
  });
}
