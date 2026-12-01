'use client';
// «O'z kalitingiz»: o'qituvchi o'zining OpenAI yoki Claude (Anthropic) kalitini kiritadi – AI savollar uning hisobidan tuziladi.
// Kalit serverda shifrlangan holda saqlanadi va brauzerga qaytarilmaydi (faqat oxirgi 4 belgisi ko'rinadi).
import { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, KeyRound, Trash2 } from 'lucide-react';
import { Button, Card, Field, Input, Select } from './ui';
import { api } from '@/lib/api';

const PROVIDERS = {
  openai: { label: 'OpenAI (ChatGPT)', placeholder: 'sk-...', url: 'https://platform.openai.com/api-keys' },
  anthropic: { label: 'Anthropic (Claude)', placeholder: 'sk-ant-...', url: 'https://console.anthropic.com/settings/keys' },
};
const MODEL_LABELS = {
  'gpt-4o-mini': 'gpt-4o-mini – eng arzon', 'gpt-4o': 'gpt-4o', 'gpt-4.1-mini': 'gpt-4.1-mini', 'gpt-4.1': 'gpt-4.1',
  'claude-opus-5-5': 'Claude Opus 5.5 – eng aqlli', 'claude-sonnet-5-5': 'Claude Sonnet 5.5 – tezroq, arzonroq', 'claude-haiku-5-5': 'Claude Haiku 5.5 – eng arzon',
};

export default function AiKeyCard() {
  const [info, setInfo] = useState(null);
  const [provider, setProvider] = useState('openai');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = (d) => { setInfo(d); if (d.provider) { setProvider(d.provider); setModel(d.model); } };
  useEffect(() => { api('/auth/ai-key').then(load).catch(() => {}); }, []);
  if (!info) return null;
  const models = info.models[provider] || [];
  const curModel = models.includes(model) ? model : models[0];
  const sameProvider = info.provider === provider;

  const save = async (e) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const d = await api('/auth/ai-key', { method: 'PUT', body: { provider, apiKey: apiKey.trim() || undefined, model: curModel } });
      load(d); setApiKey('');
      setMsg({ ok: true, text: apiKey ? 'Kalit tekshirildi va saqlandi' : 'Model saqlandi' });
    } catch (err) { setMsg({ ok: false, text: err.message }); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!confirm('Kalit o‘chirilsinmi?')) return;
    setBusy(true); setMsg(null);
    try { load(await api('/auth/ai-key', { method: 'DELETE' })); setInfo((i) => ({ ...i })); setMsg({ ok: true, text: 'Kalit o‘chirildi' }); } catch (err) { setMsg({ ok: false, text: err.message }); } finally { setBusy(false); }
  };

  return (
    <Card className="p-6">
      <div className="mb-1 flex items-center gap-3"><KeyRound className="h-6 w-6 text-violet-600" /><h3 className="text-lg font-bold">AI kaliti (o‘z kalitingiz)</h3></div>
      <p className="mb-4 text-sm text-slate-500">
        AI bilan savol yaratish sizning OpenAI yoki Claude hisobingizdan ishlaydi – xarajat to‘g‘ridan-to‘g‘ri sizning hisobingizdan yechiladi, limit yo‘q.
        Kalit serverda shifrlangan saqlanadi va hech kimga ko‘rsatilmaydi.
        {!info.provider && (info.platformAvailable ? ' Kalit kiritmasangiz, platformaning umumiy (cheklangan) AI’si ishlatiladi.' : ' Kalitsiz AI bilan yaratish ishlamaydi (qo‘lda yaratish va shablonlar ishlaydi).')}
      </p>
      {info.provider && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800">
          <span className="flex items-center gap-2"><CheckCircle2 className="h-5 w-5" /> {PROVIDERS[info.provider].label} · kalit …{info.hint} · {MODEL_LABELS[info.model] || info.model}</span>
          <Button size="sm" variant="outline" onClick={remove} disabled={busy}><Trash2 className="h-4 w-4" /> O‘chirish</Button>
        </div>
      )}
      <form onSubmit={save} className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Provayder">
            <Select value={provider} onChange={(e) => { setProvider(e.target.value); setModel(''); }} options={Object.entries(PROVIDERS).map(([v, p]) => ({ value: v, label: p.label }))} />
          </Field>
          <Field label="Model" hint="Narxi modelga bog‘liq – tanlov sizda">
            <Select value={curModel} onChange={(e) => setModel(e.target.value)} options={models.map((m) => ({ value: m, label: MODEL_LABELS[m] || m }))} />
          </Field>
        </div>
        <Field label={sameProvider ? 'Yangi API kalit (o‘zgartirmasangiz – bo‘sh qoldiring)' : 'API kalit'} hint={<span>Kalitni bu yerdan olasiz: <a href={PROVIDERS[provider].url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:underline">{PROVIDERS[provider].url.replace('https://', '')} <ExternalLink className="h-3 w-3" /></a></span>}>
          <Input type="password" autoComplete="off" spellCheck={false} value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={PROVIDERS[provider].placeholder} />
        </Field>
        {msg && <div className={msg.ok ? 'text-sm font-medium text-green-700' : 'text-sm font-medium text-red-600'}>{msg.text}</div>}
        <div><Button type="submit" loading={busy} disabled={busy || (!apiKey.trim() && !sameProvider)}>{apiKey.trim() ? 'Tekshirish va saqlash' : 'Modelni saqlash'}</Button></div>
      </form>
    </Card>
  );
}
