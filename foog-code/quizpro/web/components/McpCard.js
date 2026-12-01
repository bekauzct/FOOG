'use client';
// MCP ulagich: Claude / ChatGPT kabi AI ilovalariga QuizPro’ni ulash (OAuth bilan) va ulangan ilovalar ro'yxati.
import { useEffect, useState } from 'react';
import { Check, Copy, Plug, Unplug } from 'lucide-react';
import { Button, Card } from './ui';
import { api } from '@/lib/api';

const p2 = (n) => String(n).padStart(2, '0');
const fmt = (v) => { if (!v) return '—'; const d = new Date(v); return `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };

export default function McpCard() {
  const [d, setD] = useState(null);
  const [copied, setCopied] = useState(false);
  const load = () => api('/oauth/grants').then(setD).catch(() => {});
  useEffect(() => { load(); }, []);
  if (!d) return null;
  const copy = async () => { try { await navigator.clipboard.writeText(d.mcpUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* brauzer ruxsat bermadi */ } };
  const revoke = async (g) => { if (!confirm(`${g.client_name} ning ruxsati bekor qilinsinmi?`)) return; await api(`/oauth/grants/${g.id}`, { method: 'DELETE' }); load(); };

  return (
    <Card className="p-6">
      <div className="mb-1 flex items-center gap-3"><Plug className="h-6 w-6 text-violet-600" /><h3 className="text-lg font-bold">MCP ulagich (Claude, ChatGPT)</h3></div>
      <p className="mb-4 text-sm text-slate-500">
        O‘z AI ilovangizda chatda yozing: <i>«7-sinf uchun fotosintez bo‘yicha 10 ta savol tuz va QuizPro’ga saqla»</i> – savollarni sizning AI’ingiz o‘z obunangiz hisobidan tuzadi, QuizPro saqlaydi va o‘yin ochadi.
      </p>
      <div className="flex gap-2">
        <code className="flex-1 truncate rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">{d.mcpUrl}</code>
        <Button variant="outline" onClick={copy}>{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? 'Nusxalandi' : 'Nusxalash'}</Button>
      </div>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-slate-600">
        <li><b>Claude</b>: Sozlamalar → Connectors → «Add custom connector» → shu manzilni qo‘ying.</li>
        <li><b>ChatGPT</b>: Sozlamalar → Apps &amp; Connectors → (Developer mode) → «Create» → shu manzil, autentifikatsiya: OAuth.</li>
        <li>«Connect» bosilganda QuizPro sahifasi ochiladi – hisobingiz bilan kirib «Ruxsat berish»ni bosing.</li>
      </ol>
      <div className="mt-5">
        <div className="mb-2 text-sm font-semibold text-slate-700">Ulangan ilovalar</div>
        {!d.grants.length ? <p className="text-sm text-slate-500">Hozircha hech qanday ilova ulanmagan.</p> : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {d.grants.map((g) => (
              <li key={g.id} className="flex items-center justify-between gap-3 p-3">
                <div className="min-w-0"><div className="truncate font-semibold">{g.client_name}</div><div className="text-xs text-slate-500">Ulangan: {fmt(g.created_at)} · Oxirgi foydalanish: {fmt(g.last_used_at)}</div></div>
                <Button size="sm" variant="outline" onClick={() => revoke(g)}><Unplug className="h-4 w-4" /> Uzish</Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
