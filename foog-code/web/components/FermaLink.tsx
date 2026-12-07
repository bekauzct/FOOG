'use client';
// «Ferma» – Cho‘pon AI (alohida ilova, nginx: /ai_invest), shuning uchun oddiy <a>.
import { Icon } from './ui';

export const FERMA_URL = '/ai_invest';
const STYLE = { background: '#16A34A', color: '#FFFFFF', fontWeight: 700, boxShadow: 'none' } as const;

export default function FermaLink() {
  return (
    <>
      <a href={FERMA_URL} className="btn btn-sm hide-mobile" style={STYLE}><Icon n="agriculture" size={18} />Ferma</a>
      <span className="only-mobile"><a href={FERMA_URL} className="icon-btn" style={STYLE} aria-label="Ferma" title="Ferma"><Icon n="agriculture" size={22} /></a></span>
    </>
  );
}
