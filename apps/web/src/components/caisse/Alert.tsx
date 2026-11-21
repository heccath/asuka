'use client';

import type { ReactNode } from 'react';

/** Message d'état — `error` annoncé en alerte, sinon en statut. */
export function Alert({
  kind,
  children,
}: {
  kind: 'error' | 'success' | 'warning';
  children: ReactNode;
}) {
  const tone =
    kind === 'error'
      ? 'bg-danger-bg text-danger'
      : kind === 'success'
        ? 'bg-success-bg text-success'
        : 'bg-warning-bg text-warning';
  return (
    <p
      role={kind === 'error' ? 'alert' : 'status'}
      className={`${tone} rounded-xl px-3 py-2 text-sm font-medium`}
    >
      {children}
    </p>
  );
}
