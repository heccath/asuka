'use client';

import { useEffect, useState } from 'react';

import { API_URL } from '../../lib/api';

type ApiState = 'checking' | 'online' | 'offline';

/** Pastille d'état de l'API dans le header — ping /health au montage (SP2-T3). */
export function ApiStatus() {
  const [state, setState] = useState<ApiState>('checking');

  useEffect(() => {
    let cancelled = false;
    async function check() {
      try {
        const res = await fetch(`${API_URL}/health`, {
          signal: AbortSignal.timeout(4000),
        });
        if (!cancelled) setState(res.ok ? 'online' : 'offline');
      } catch {
        if (!cancelled) setState('offline');
      }
    }
    void check();
    return () => {
      cancelled = true;
    };
  }, []);

  const label =
    state === 'checking' ? 'API …' : state === 'online' ? 'API connectée' : 'API hors ligne';
  const dot =
    state === 'checking' ? 'bg-slate-300' : state === 'online' ? 'bg-success' : 'bg-danger';

  return (
    <span
      title={`${API_URL}/health`}
      className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600"
    >
      <span aria-hidden className={`size-2 rounded-full ${dot}`} />
      {label}
    </span>
  );
}
