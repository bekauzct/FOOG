'use client';
import { useTransition } from 'react';
import { useRouter } from '@/i18n/navigation';
import { loadSampleAction } from '@/actions/farm';

export function SampleButton({ label }: { label: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <button
      className="btn btn-g btn-sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await loadSampleAction();
          router.refresh();
        })
      }
    >
      {label}
    </button>
  );
}
