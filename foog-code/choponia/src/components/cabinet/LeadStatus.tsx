'use client';
import { useTransition } from 'react';
import { setLeadStatusAction } from '@/actions/farm';

export function LeadStatus({ id, status, labels }: { id: string; status: string; labels: Record<string, string> }) {
  const [pending, start] = useTransition();
  return (
    <select
      className="input-sm"
      style={{ minHeight: 44, width: 'auto' }}
      defaultValue={status}
      disabled={pending}
      aria-label="Status"
      onChange={(e) => {
        const v = e.target.value;
        start(async () => {
          await setLeadStatusAction(id, v);
        });
      }}
    >
      {Object.entries(labels).map(([k, v]) => (
        <option key={k} value={k}>{v}</option>
      ))}
    </select>
  );
}
