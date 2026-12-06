// Choʻpon AI MCP server (Streamable HTTP, JSON javob rejimi, holatsiz).
// Spetsifikatsiya: https://modelcontextprotocol.io — JSON-RPC 2.0.
import { z } from 'zod';
import { db } from './db';
import * as farm from './farm';
import { CATEGORIES, SHEEP_STATUSES, fmt, fmtDate, parsePeriod, type Category } from './calc';

type Ctx = { user: { id: string; name: string | null; phone: string }; farm: { id: string; name: string; region: string } };

const CAT_UZ: Record<Category, string> = {
  BUY: 'Qoʻy sotib olish', FEED: 'Yem-xashak', MED: 'Dori va qoʻshimcha', VET: 'Veterinar', TRANSPORT: 'Transport', OTHER: 'Boshqa',
};

interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, boolean>;
  run: (ctx: Ctx, args: Record<string, unknown>) => Promise<unknown>;
}

const periodProp = { type: 'string', description: 'Davr: "all" (standart), "YYYY" (yil) yoki "YYYY-MM" (oy)' };

export const TOOLS: Tool[] = [
  {
    name: 'get_farm_summary',
    title: 'Ferma xulosasi',
    description:
      'Fermaning xarajatlar xulosasi: jami, toifalar boʻyicha, 1 qoʻyga, boqish xarajati %, har bir qoʻy boʻyicha jami. Summalar butun soʻmda.',
    inputSchema: { type: 'object', properties: { period: periodProp }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async run(ctx, a) {
      const period = parsePeriod(typeof a.period === 'string' ? a.period : null);
      const { sheep, totals } = await farm.farmSummary(ctx.farm.id, period);
      return {
        farm: { name: ctx.farm.name, region: ctx.farm.region, owner: ctx.user.name },
        period: a.period ?? 'all',
        currency: 'UZS',
        total: totals.total,
        totalFormatted: `${fmt(totals.total)} soʻm`,
        byCategory: Object.fromEntries(CATEGORIES.filter((c) => totals.sums[c] > 0).map((c) => [c, { label: CAT_UZ[c], amount: totals.sums[c] }])),
        activeSheep: totals.activeCount,
        perSheep: totals.perSheep,
        sharedPerSheep: totals.sharedPerSheep,
        feedingPctOfBuy: totals.feedingPct,
        sheep: sheep.map((s) => ({ id: s.id, name: s.name, status: s.status, ...totals.perSheepCost[s.id] })),
      };
    },
  },
  {
    name: 'list_sheep',
    title: 'Qoʻylar roʻyxati',
    description: 'Fermadagi qoʻylar: nomi, birka ID, yoshi, sotib olish narxi, holati (ACTIVE, SOLD, DEAD, LOST).',
    inputSchema: { type: 'object', properties: { status: { type: 'string', enum: [...SHEEP_STATUSES] } }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async run(ctx, a) {
      const status = typeof a.status === 'string' && (SHEEP_STATUSES as readonly string[]).includes(a.status) ? (a.status as (typeof SHEEP_STATUSES)[number]) : undefined;
      const rows = await db.sheep.findMany({ where: { farmId: ctx.farm.id, ...(status && { status }) }, orderBy: { createdAt: 'asc' } });
      return rows.map((s) => ({
        id: s.id, name: s.name, tagId: s.tagId, ageLabel: s.ageLabel, purchasePrice: s.purchasePrice,
        purchasedAt: s.purchasedAt ? fmtDate(s.purchasedAt) : null, status: s.status, note: s.note,
      }));
    },
  },
  {
    name: 'add_sheep',
    title: 'Qoʻy qoʻshish',
    description: 'Yangi qoʻy qoʻshadi. Sotib olish narxi "Qoʻy sotib olish" (BUY) toifasiga hisoblanadi.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Qoʻy nomi, masalan Zita' },
        purchasePrice: { type: 'integer', minimum: 0, description: 'Sotib olish narxi, soʻm' },
        ageLabel: { type: 'string', description: 'Yoshi, masalan "6 oylik"' },
        tagId: { type: 'string', description: 'Quloq birkasi ID' },
        purchasedAt: { type: 'string', description: 'Sotib olingan sana, YYYY-MM-DD' },
      },
      required: ['name'],
      additionalProperties: false,
    },
    async run(ctx, a) {
      const p = farm.sheepInput.parse(a);
      const s = await farm.addSheep(ctx.farm.id, p);
      return { ok: true, id: s.id, name: s.name };
    },
  },
  {
    name: 'update_sheep',
    title: 'Qoʻyni yangilash',
    description: 'Qoʻy maʼlumotini oʻzgartiradi (masalan, holatini SOLD qilish).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        status: { type: 'string', enum: [...SHEEP_STATUSES] },
        purchasePrice: { type: 'integer', minimum: 0 },
        ageLabel: { type: 'string' },
        tagId: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    async run(ctx, a) {
      const { id, ...rest } = a;
      const p = farm.sheepInput.partial().parse(rest);
      const s = await farm.updateSheep(ctx.farm.id, String(id), p);
      if (!s) throw new Error('Qoʻy topilmadi');
      return { ok: true, id: s.id, status: s.status };
    },
  },
  {
    name: 'delete_sheep',
    title: 'Qoʻyni oʻchirish',
    description: 'Qoʻyni va unga bogʻlangan xarajatlarni butunlay oʻchiradi. Sotilgan boʻlsa update_sheep bilan SOLD qiling.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
    annotations: { destructiveHint: true },
    async run(ctx, a) {
      if (!(await farm.deleteSheep(ctx.farm.id, String(a.id)))) throw new Error('Qoʻy topilmadi');
      return { ok: true };
    },
  },
  {
    name: 'list_expenses',
    title: 'Xarajatlar roʻyxati',
    description: 'Xarajatlar (qoʻy sotib olishdan tashqari) roʻyxati, yangi birinchi. Toifa va davr boʻyicha filtr.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: CATEGORIES.filter((c) => c !== 'BUY') },
        period: periodProp,
        limit: { type: 'integer', minimum: 1, maximum: 500, default: 100 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(ctx, a) {
      const period = parsePeriod(typeof a.period === 'string' ? a.period : null);
      const { periodExpenses, sheep } = await farm.farmSummary(ctx.farm.id, period);
      const limit = Math.min(500, Math.max(1, Number(a.limit) || 100));
      return periodExpenses
        .filter((e) => !a.category || e.category === a.category)
        .slice(0, limit)
        .map((e) => ({
          id: e.id, date: fmtDate(e.date), category: e.category, categoryLabel: CAT_UZ[e.category as Category], name: e.name,
          quantity: e.quantity, unit: e.unit, amount: e.amount,
          sheep: e.sheepId ? sheep.find((s) => s.id === e.sheepId)?.name ?? null : 'butun suruv',
        }));
    },
  },
  {
    name: 'add_expense',
    title: 'Xarajat qoʻshish',
    description:
      'Yangi xarajat qoʻshadi. Toifalar: FEED (yem-xashak), MED (dori va qoʻshimcha), VET (veterinar), TRANSPORT, OTHER. sheepId berilmasa xarajat butun suruvga teng boʻlinadi.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: CATEGORIES.filter((c) => c !== 'BUY') },
        name: { type: 'string', description: 'Masalan, Arpa' },
        amount: { type: 'integer', minimum: 1, description: 'Summa, soʻm' },
        quantity: { type: 'number', description: 'Miqdor, masalan 15' },
        unit: { type: 'string', description: 'Birlik: kg, bogʻ, dona, l' },
        date: { type: 'string', description: 'YYYY-MM-DD, standart — bugun' },
        sheepId: { type: 'string', description: 'Faqat bitta qoʻyga tegishli boʻlsa' },
        note: { type: 'string' },
      },
      required: ['category', 'name', 'amount'],
      additionalProperties: false,
    },
    async run(ctx, a) {
      const p = farm.expenseInput.parse(a);
      const e = await farm.addExpense(ctx.farm.id, p);
      return { ok: true, id: e.id, amount: e.amount, amountFormatted: `${fmt(e.amount)} soʻm` };
    },
  },
  {
    name: 'delete_expense',
    title: 'Xarajatni oʻchirish',
    description: 'Xarajatni ID boʻyicha oʻchiradi.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
    annotations: { destructiveHint: true },
    async run(ctx, a) {
      if (!(await farm.deleteExpense(ctx.farm.id, String(a.id)))) throw new Error('Xarajat topilmadi');
      return { ok: true };
    },
  },
];

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

type RpcReq = { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: Record<string, unknown> };

export async function handleRpc(msg: RpcReq, ctx: Ctx): Promise<object | null> {
  const isNotification = msg.id === undefined || msg.id === null;
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id: msg.id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });

  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(-32600, 'Invalid Request');
  if (isNotification) return null; // notifications/initialized va boshqalar — javob kerak emas

  switch (msg.method) {
    case 'initialize': {
      const req = String(msg.params?.protocolVersion ?? '');
      return ok({
        protocolVersion: PROTOCOL_VERSIONS.includes(req) ? req : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'chopon-ai', title: 'Choʻpon AI', version: '1.0.0' },
        instructions:
          `Siz "${ctx.farm.name}" fermasi (egasi: ${ctx.user.name ?? ctx.user.phone}) maʼlumotlari bilan ishlaysiz. ` +
          'Summalar butun soʻmda; foydalanuvchiga "18 390 000 soʻm" koʻrinishida ayting. Oʻzbek tilida, sodda va hurmat bilan ("Siz") gapiring. ' +
          'Oʻchirishdan oldin foydalanuvchidan tasdiq soʻrang.',
      });
    }
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({
        tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, ...(annotations && { annotations }) })),
      });
    case 'tools/call': {
      const name = String(msg.params?.name ?? '');
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return fail(-32602, `Unknown tool: ${name}`);
      try {
        const out = await tool.run(ctx, (msg.params?.arguments as Record<string, unknown>) ?? {});
        return ok({ content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] });
      } catch (e) {
        const text = e instanceof z.ZodError ? 'Notoʻgʻri parametrlar: ' + e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : e instanceof Error ? e.message : 'Xatolik';
        return ok({ content: [{ type: 'text', text }], isError: true });
      }
    }
    case 'resources/list':
      return ok({ resources: [] });
    case 'prompts/list':
      return ok({ prompts: [] });
    default:
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}
