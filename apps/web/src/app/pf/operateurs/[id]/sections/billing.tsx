'use client';

// Section Facturation : factures émises pour cet opérateur.
import { useEffect, useState } from 'react';

import { useSession } from '../../../../../components/auth/AuthGate';
import { Badge, Card } from '../../../../../components/ui';
import { ApiError } from '../../../../../lib/api';
import {
  fetchPlatformBilling,
  type ApiPlatformInvoice,
} from '../../../../../lib/platform-operators';

interface BillingSectionProps {
  tenantCode?: string;
}

export function BillingSection({ tenantCode }: BillingSectionProps) {
  const { isDemo } = useSession();
  const [invoices, setInvoices] = useState<ApiPlatformInvoice[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;
    async function load(): Promise<void> {
      try {
        const billing = await fetchPlatformBilling();
        if (cancelled) return;
        setInvoices(billing.invoices.filter(i => i.tenant_code === tenantCode));
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof ApiError ? err.message : 'Chargement de la facturation impossible.'
        );
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [tenantCode, isDemo]);

  return (
    <Card title="Facturation" subtitle="factures émises pour cet opérateur">
      {error ? (
        <p
          role="alert"
          className="border-danger/20 bg-danger-bg text-danger mb-4 rounded-xl border px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}
      {isDemo ? (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-hairline text-muted border-b text-xs tracking-wide uppercase">
              <th className="py-2 pr-3 font-medium">Période</th>
              <th className="py-2 pr-3 font-medium">Montant</th>
              <th className="py-2 font-medium">Statut</th>
            </tr>
          </thead>
          <tbody>
            {[
              ['août 2026', '850 000 FCFA', 'payee'],
              ['juillet 2026', '850 000 FCFA', 'payee'],
              ['juin 2026', '780 000 FCFA', 'payee'],
            ].map(([period, amount, status]) => (
              <tr key={period} className="border-b border-slate-50">
                <td className="text-muted py-2 pr-3">{period}</td>
                <td className="text-ink py-2 pr-3">{amount}</td>
                <td className="py-2">
                  <Badge tone={status === 'payee' ? 'success' : 'warning'}>{status}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : invoices.length === 0 ? (
        <p className="text-muted px-2.5 py-3 text-sm">Aucune facture émise pour le moment.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-hairline text-muted border-b text-xs tracking-wide uppercase">
              <th className="py-2 pr-3 font-medium">Période</th>
              <th className="py-2 pr-3 font-medium">Montant</th>
              <th className="py-2 font-medium">Statut</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map(inv => (
              <tr key={inv.id} className="border-b border-slate-50">
                <td className="text-muted py-2 pr-3">{inv.period}</td>
                <td className="text-ink py-2 pr-3">{inv.amount.toLocaleString('fr-FR')} FCFA</td>
                <td className="py-2">
                  <Badge tone={inv.status === 'payee' ? 'success' : 'warning'}>{inv.status}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
