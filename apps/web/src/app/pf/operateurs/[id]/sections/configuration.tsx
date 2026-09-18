'use client';

// Section Configuration : identité légale (nom, pays, devise). Le code est
// immuable, le statut se gère depuis la liste.
import { useState } from 'react';

import { useSession } from '../../../../../components/auth/AuthGate';
import { Button, Card, Input, Select } from '../../../../../components/ui';
import { ApiError } from '../../../../../lib/api';
import { updateTenantConfigApi } from '../../../../../lib/platform-operators';
import { COUNTRY_OPTIONS, CURRENCY_OPTIONS, type TenantRow } from '../../shared';

interface ConfigurationSectionProps {
  tenant: TenantRow | null;
}

export function ConfigurationSection({ tenant }: ConfigurationSectionProps) {
  const { isDemo } = useSession();
  const [name, setName] = useState(tenant?.name ?? '');
  const [country, setCountry] = useState(tenant?.country ?? 'SN');
  const [currency, setCurrency] = useState(tenant?.currency ?? 'XOF');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!tenant) return null;

  const save = async () => {
    setBusy(true);
    setSent(false);
    setError(null);
    try {
      if (!isDemo) {
        await updateTenantConfigApi(tenant.id, { name: name.trim(), country, currency });
      }
      setSent(true);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Enregistrement de la configuration impossible.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Configuration" subtitle="identité légale de l'opérateur">
      <div className="grid gap-4 md:grid-cols-2">
        <Input
          label="Code"
          value={tenant.code}
          disabled
          hint="Immuable — le code identifie l'opérateur sur la plateforme."
        />
        <Input label="Nom légal" value={name} onChange={e => setName(e.target.value)} />
        <Select
          label="Pays"
          value={country}
          onChange={e => setCountry(e.target.value)}
          options={COUNTRY_OPTIONS}
        />
        <Select
          label="Devise fonctionnelle"
          value={currency}
          onChange={e => setCurrency(e.target.value)}
          options={CURRENCY_OPTIONS}
        />
      </div>
      {error ? (
        <p
          role="alert"
          className="border-danger/20 bg-danger-bg text-danger mt-4 rounded-xl border px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}
      <div className="mt-4 flex items-center gap-3">
        <Button
          variant="primary"
          isLoading={busy}
          disabled={busy || !name.trim()}
          onClick={() => void save()}
        >
          Enregistrer la configuration
        </Button>
        {sent ? <p className="text-sm text-emerald-600">✓ Configuration enregistrée</p> : null}
      </div>
    </Card>
  );
}
