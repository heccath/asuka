'use client';

// Section Intégrations : connecteurs mobile money / SMS / email.
import { useState } from 'react';

import { useSession } from '../../../../../components/auth/AuthGate';
import { Button, Card, DataTable, Input, Select } from '../../../../../components/ui';
import { DEMO_INTEGRATIONS, INTEGRATION_COLUMNS } from '../../shared';

export function IntegrationsSection() {
  const { isDemo } = useSession();
  const [open, setOpen] = useState(false);

  return (
    <div className="space-y-4">
      <Card
        title="Intégrations"
        subtitle="connecteurs mobile money, SMS et email — sandbox d'abord, secrets chiffrés (AES-256-GCM)"
      >
        <div className="flex items-start justify-between gap-4">
          <p className="text-muted text-sm">
            Mise en production uniquement après validation des tests sandbox (US-P-08,
            integrations.md §7).
          </p>
          {isDemo ? (
            <Button variant="secondary" onClick={() => setOpen(v => !v)}>
              {open ? 'Fermer' : '+ Configurer'}
            </Button>
          ) : null}
        </div>
        {isDemo && open ? (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Select
              label="Fournisseur"
              value="WAVE"
              onChange={() => undefined}
              options={[
                { value: 'WAVE', label: 'Wave Mobile Money' },
                { value: 'ORANGE_MONEY', label: 'Orange Money' },
                { value: 'MTN_MOMO', label: 'MTN MoMo' },
                { value: 'SMS_GW', label: 'Passerelle SMS' },
                { value: 'EMAIL_SMTP', label: 'SMTP transactionnel' },
              ]}
            />
            <Input
              label="Numéro marchand"
              placeholder="SN-WAVE-XXX"
              value=""
              onChange={() => undefined}
            />
            <p className="text-muted text-xs md:col-span-2">
              Les clés API saisies sont chiffrées en base et jamais exposées par l&apos;API. La
              configuration directe en production est refusée : d&apos;abord tester en sandbox, puis
              activer.
            </p>
          </div>
        ) : null}
      </Card>
      {isDemo ? (
        <Card>
          <DataTable columns={INTEGRATION_COLUMNS} data={DEMO_INTEGRATIONS} rowKey={r => r.id} />
        </Card>
      ) : (
        <Card>
          <p className="text-muted px-2.5 py-3 text-sm">
            La gestion des connecteurs se fait dans le back-office de chaque opérateur (Paramètres →
            Intégrations) : la console plateforme n&apos;expose pas les configurations
            individuelles.
          </p>
        </Card>
      )}
    </div>
  );
}
